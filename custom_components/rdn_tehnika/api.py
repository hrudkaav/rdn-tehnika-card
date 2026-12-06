"""OREЕ API v2 transport and strict normalization, independent of HA/frontend.

Source specification: https://www.oree.com.ua/index.php/web/11713
Use damtrading because it explicitly accepts a delivery-date parameter.
"""

import asyncio
from datetime import date, datetime, time, timedelta, timezone
import math
from typing import Any
from zoneinfo import ZoneInfo

import aiohttp

KYIV = ZoneInfo("Europe/Kyiv")
UTC = timezone.utc
TRADE_ZONE = "10Y1001C--000182"
ENDPOINT = "https://api.oree.com.ua/v2/damtrading"


class PriceDataError(ValueError):
    """Invalid data; messages contain only safe diagnostic codes."""


def day_bounds(day: date) -> tuple[datetime, datetime]:
    """UTC boundaries; subtracting local datetimes would lose DST transitions."""
    start = datetime.combine(day, time.min, KYIV).astimezone(UTC)
    end = datetime.combine(day + timedelta(days=1), time.min, KYIV).astimezone(UTC)
    return start, end


def normalize_day(payload: Any, day: date) -> dict[str, Any]:
    """Map sequential market periods to elapsed hours, never wall-clock indices."""
    result = {"date": day.isoformat(), "status": "not_published", "prices": []}
    if not isinstance(payload, list):
        raise PriceDataError("invalid_payload")
    if not payload:  # Only a successful empty response means unpublished.
        return result
    if any(not isinstance(item, dict) for item in payload):
        raise PriceDataError("invalid_payload")
    matches = [item for item in payload if item.get("trade_zone") == TRADE_ZONE
               and item.get("trade_day") == day.isoformat()]
    if len(matches) != 1:
        raise PriceDataError("wrong_date_or_zone")
    data = matches[0].get("data")
    start, end = day_bounds(day)
    count = int((end - start).total_seconds() / 3600)
    if not isinstance(data, list) or len(data) != count:
        raise PriceDataError("incomplete_day")
    periods: dict[int, float] = {}
    for row in data:
        if not isinstance(row, dict):
            raise PriceDataError("invalid_row")
        period, price = row.get("period"), row.get("price")
        if type(period) is not int or not 1 <= period <= count or period in periods:
            raise PriceDataError("invalid_period")
        if type(price) not in (int, float):
            raise PriceDataError("invalid_price")
        try:
            converted = price / 1000
        except OverflowError as err:
            raise PriceDataError("invalid_price") from err
        if not math.isfinite(converted):
            raise PriceDataError("invalid_price")
        periods[period] = converted
    result["status"] = "ok"
    result["prices"] = [
        {"start": (start + timedelta(hours=i)).astimezone(KYIV).isoformat(),
         "end": (start + timedelta(hours=i + 1)).astimezone(KYIV).isoformat(),
         "price": periods[i + 1]}
        for i in range(count)
    ]
    return result


async def fetch_day(session: aiohttp.ClientSession, api_key: str, day: date) -> dict[str, Any]:
    """No redirects or raw exceptions: credentials never leave the fixed host."""
    error = None
    try:
        async with session.get(
            ENDPOINT, params={"date": day.strftime("%d.%m.%Y")},
            headers={"X-API-KEY": api_key, "Accept": "application/json"},
            timeout=aiohttp.ClientTimeout(total=20), allow_redirects=False,
        ) as response:
            if response.status != 200:
                error = ("authentication" if response.status in (401, 403)
                         else "rate_limited" if response.status == 429
                         else "http_error")
            else:
                payload = await response.json()
                return normalize_day(payload, day)
    except PriceDataError as err:
        error = str(err)
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, UnicodeError):
        error = "fetch_error"
    return {"date": day.isoformat(), "status": "error", "prices": [], "error": error}


class PriceFeed:
    """Cache dated results for 30 minutes; refresh on Kyiv date rollover."""

    def __init__(self, session: aiohttp.ClientSession, api_key: str) -> None:
        self._session = session
        self._api_key = api_key
        self._days: dict[str, dict[str, Any]] = {}
        self._next_fetch: datetime | None = None
        self._local_day: date | None = None
        self._lock = asyncio.Lock()

    async def refresh(self, now: datetime) -> None:
        now = now.astimezone(UTC)
        day = now.astimezone(KYIV).date()
        async with self._lock:
            if day == self._local_day and self._next_fetch and now < self._next_fetch:
                return
            self._local_day = day
            self._next_fetch = now + timedelta(minutes=30)
            results = {}
            for delivery_day in (day, day + timedelta(days=1)):
                result = await fetch_day(self._session, self._api_key, delivery_day)
                result["checked_at"] = datetime.now(UTC).isoformat()
                results[delivery_day.isoformat()] = result
            self._days = results  # Failed downloads never leave an old 'ok' result.

    def day(self, day: date) -> dict[str, Any]:
        return self._days.get(day.isoformat(), {
            "date": day.isoformat(), "status": "error", "prices": [],
            "error": "not_loaded",
        })

    def attributes(self, now: datetime) -> dict[str, Any]:
        day = now.astimezone(KYIV).date()
        return {"today": self.day(day), "tomorrow": self.day(day + timedelta(days=1)),
                "timezone": "Europe/Kyiv", "source": "АТ «Оператор ринку»",
                "source_url": "https://www.oree.com.ua/", "trade_zone": TRADE_ZONE}

    def current_price(self, now: datetime) -> float | None:
        now = now.astimezone(UTC)
        result = self.day(now.astimezone(KYIV).date())
        if result["status"] == "ok":
            for row in result["prices"]:
                if datetime.fromisoformat(row["start"]) <= now < datetime.fromisoformat(row["end"]):
                    return row["price"]
        return None
