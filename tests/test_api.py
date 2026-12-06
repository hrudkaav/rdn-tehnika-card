"""Synthetic fixtures follow OREE v2 spec, not downloaded market prices."""

import asyncio
from datetime import date, datetime, timedelta, timezone
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import aiohttp

API_PATH = Path(__file__).parents[1] / "custom_components/rdn_tehnika/api.py"
spec = importlib.util.spec_from_file_location("rdn_api", API_PATH)
api = importlib.util.module_from_spec(spec)
spec.loader.exec_module(api)


def payload(day, count=None):
    start, end = api.day_bounds(day)
    count = count if count is not None else int((end - start).total_seconds() / 3600)
    return [{"trade_day": day.isoformat(), "trade_zone": api.TRADE_ZONE,
             "data": [{"period": i + 1, "price": 3780 + i} for i in range(count)]}]


class NormalizeTests(unittest.TestCase):
    def test_conversion_and_full_days(self):
        for day, count in [(date(2026, 12, 6), 24), (date(2026, 3, 29), 23),
                           (date(2026, 10, 25), 25)]:
            with self.subTest(day=day):
                result = api.normalize_day(payload(day), day)
                self.assertEqual(result["status"], "ok")
                self.assertEqual(len(result["prices"]), count)
                self.assertEqual(result["prices"][0]["price"], 3.78)
                self.assertEqual(result["prices"][0]["start"][:10], day.isoformat())
                self.assertEqual(result["prices"][-1]["end"][:10], (day + timedelta(days=1)).isoformat())
                for row in result["prices"]:
                    self.assertEqual(datetime.fromisoformat(row["end"]) - datetime.fromisoformat(row["start"]), timedelta(hours=1))

    def test_fall_repeated_hour_has_distinct_offsets(self):
        day = date(2026, 10, 25)
        rows = api.normalize_day(payload(day), day)["prices"]
        starts = [row["start"] for row in rows if "T03:00:00" in row["start"]]
        self.assertEqual(starts, ["2026-10-25T03:00:00+03:00", "2026-10-25T03:00:00+02:00"])

    def test_spring_skips_nonexistent_hour(self):
        day = date(2026, 3, 29)
        rows = api.normalize_day(payload(day), day)["prices"]
        self.assertFalse(any("T03:00:00" in r["start"] for r in rows))

    def test_real_zero_negative_and_shuffled_periods(self):
        day = date(2026, 12, 6)
        data = payload(day)
        data[0]["data"][0]["price"] = 0
        data[0]["data"][1]["price"] = -1250.75
        data[0]["data"].reverse()
        rows = api.normalize_day(data, day)["prices"]
        self.assertEqual([r["price"] for r in rows[:2]], [0, -1.25075])

    def test_empty_is_unpublished(self):
        self.assertEqual(api.normalize_day([], date(2026, 12, 6))["status"], "not_published")

    def test_missing_bad_prices_and_periods_fail_closed(self):
        day = date(2026, 12, 6)
        for value in (None, True, "3780", float("nan"), float("inf"), {}, 10 ** 1000):
            data = payload(day)
            data[0]["data"][0]["price"] = value
            with self.subTest(value=str(value)[:20]), self.assertRaises(api.PriceDataError):
                api.normalize_day(data, day)
        for value in (None, 0, 25, True, 1.0, "1", 2):
            data = payload(day)
            data[0]["data"][0]["period"] = value
            with self.subTest(period=value), self.assertRaises(api.PriceDataError):
                api.normalize_day(data, day)
        data = payload(day)
        del data[0]["data"][0]["price"]
        with self.assertRaises(api.PriceDataError):
            api.normalize_day(data, day)

    def test_malformed_incomplete_wrong_date_zone_and_duplicate_days(self):
        day = date(2026, 12, 6)
        bad_date = payload(day)
        bad_date[0]["trade_day"] = "2026-12-05"
        bad_zone = payload(day)
        bad_zone[0]["trade_zone"] = "OTHER"
        empty_day = payload(day, 0)
        for data in ({}, None, [None], payload(day, 23), bad_date, bad_zone,
                     empty_day, payload(day) * 2):
            with self.subTest(data=str(data)[:80]), self.assertRaises(api.PriceDataError):
                api.normalize_day(data, day)
        for day in (date(2026, 3, 29), date(2026, 10, 25)):
            with self.assertRaises(api.PriceDataError):
                api.normalize_day(payload(day, 24), day)


class Response:
    def __init__(self, status=200, data=None, error=None):
        self.status, self.data, self.error = status, data, error

    async def __aenter__(self):
        if self.error:
            raise self.error
        return self

    async def __aexit__(self, *args):
        pass

    async def json(self):
        if isinstance(self.data, Exception):
            raise self.data
        return self.data


class Session:
    def __init__(self, response):
        self.response, self.calls = response, []

    def get(self, *args, **kwargs):
        self.calls.append((args, kwargs))
        return self.response


class FetchTests(unittest.IsolatedAsyncioTestCase):
    async def test_success_and_header_only_key(self):
        day = date(2026, 12, 6)
        session = Session(Response(data=payload(day)))
        result = await api.fetch_day(session, "TEST_ONLY_KEY", day)
        self.assertEqual(result["status"], "ok")
        args, kwargs = session.calls[0]
        self.assertEqual(args[0], "https://api.oree.com.ua/v2/damtrading")
        self.assertEqual(kwargs["params"], {"date": "06.12.2026"})
        self.assertEqual(kwargs["headers"]["X-API-KEY"], "TEST_ONLY_KEY")
        self.assertFalse(kwargs["allow_redirects"])
        self.assertNotIn("TEST_ONLY_KEY", json.dumps(result))

    async def test_errors_are_not_unpublished_or_leaked(self):
        for response in [Response(status=403), Response(status=429), Response(status=500),
                         Response(status=302), Response(status=204),
                         Response(error=asyncio.TimeoutError("SECRET")),
                         Response(error=aiohttp.ClientError("SECRET")),
                         Response(data=ValueError("SECRET")), Response(data={})]:
            with self.subTest(response=response.status):
                result = await api.fetch_day(Session(response), "SECRET", date(2026, 12, 6))
                self.assertEqual(result["status"], "error")
                self.assertEqual(result["prices"], [])
                self.assertNotIn("SECRET", json.dumps(result))
        result = await api.fetch_day(Session(Response(data=[])), "SECRET", date(2026, 12, 6))
        self.assertEqual(result["status"], "not_published")


class FeedTests(unittest.IsolatedAsyncioTestCase):
    async def test_rate_cache_and_error_replaces_success(self):
        now = datetime(2026, 12, 6, 10, tzinfo=timezone.utc)
        async def successful(session, key, day):
            return api.normalize_day(payload(day), day)
        feed = api.PriceFeed(None, "SECRET")
        with patch.object(api, "fetch_day", side_effect=successful) as fetch:
            await asyncio.gather(feed.refresh(now), feed.refresh(now))
            await feed.refresh(now + timedelta(minutes=29))
            self.assertEqual(fetch.call_count, 2)
            self.assertIsNotNone(feed.current_price(now))
        async def failed(session, key, day):
            return {"date": day.isoformat(), "status": "error", "prices": [], "error": "fetch_error"}
        with patch.object(api, "fetch_day", side_effect=failed):
            await feed.refresh(now + timedelta(minutes=30))
        self.assertIsNone(feed.current_price(now + timedelta(minutes=30)))
        self.assertEqual(feed.attributes(now)["today"]["status"], "error")
        self.assertNotIn("SECRET", json.dumps(feed.attributes(now)))

    async def test_kyiv_midnight_rollover_not_utc_midnight(self):
        now = datetime(2026, 12, 6, 21, 50, tzinfo=timezone.utc)
        async def successful(session, key, day):
            return api.normalize_day(payload(day), day)
        feed = api.PriceFeed(None, "SECRET")
        with patch.object(api, "fetch_day", side_effect=successful) as fetch:
            await feed.refresh(now)
            # Before a refresh, tomorrow's dated snapshot is used as today's.
            midnight = now + timedelta(minutes=10)
            self.assertEqual(feed.attributes(midnight)["today"]["date"], "2026-12-07")
            self.assertEqual(feed.attributes(midnight)["tomorrow"]["date"], "2026-12-08")
            self.assertEqual(feed.attributes(midnight)["tomorrow"]["status"], "error")
            await feed.refresh(midnight)
            self.assertEqual(fetch.call_count, 4)

    async def test_fall_current_price_uses_absolute_time(self):
        day = date(2026, 10, 25)
        feed = api.PriceFeed(None, "SECRET")
        feed._days[day.isoformat()] = api.normalize_day(payload(day), day)
        a = datetime.fromisoformat("2026-10-25T03:30:00+03:00")
        b = datetime.fromisoformat("2026-10-25T03:30:00+02:00")
        self.assertEqual(feed.current_price(a), 3.783)
        self.assertEqual(feed.current_price(b), 3.784)


if __name__ == "__main__":
    unittest.main()
