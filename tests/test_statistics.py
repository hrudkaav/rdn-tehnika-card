"""Real HA Recorder/SQLite and its WebSocket handler, with mocked market HTTP."""

import asyncio
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
from functools import partial
import json
from pathlib import Path
from unittest.mock import AsyncMock, Mock, patch

import aiohttp
import pytest
import pytest_asyncio

from homeassistant.auth import auth_manager_from_config
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.config_entries import ConfigEntries
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.core import HomeAssistant
from homeassistant.loader import async_setup as async_setup_loader
from homeassistant.helpers.recorder import async_initialize_recorder
from homeassistant.setup import async_setup_component
from homeassistant.components.recorder import get_instance
from homeassistant.components.recorder.models import StatisticMeanType
from homeassistant.components.recorder.statistics import get_metadata, statistics_during_period
from homeassistant.components.recorder.websocket_api import ws_handle_get_statistics_during_period

from custom_components.rdn_tehnika import api
from custom_components.rdn_tehnika import statistics as prices

UTC = timezone.utc


def model(day, price=3.78):
    start, end = api.day_bounds(day)
    count = int((end-start).total_seconds()/3600)
    return api.normalize_day([{
        "trade_day": day.isoformat(), "trade_zone": api.TRADE_ZONE,
        "data": [{"period": i+1, "price": price*1000} for i in range(count)],
    }], day)


@pytest.mark.parametrize("day,count", [(date(2026, 1, 1), 24), (date(2026, 3, 29), 23), (date(2026, 10, 25), 25)])
def test_utc_hours_dst_and_native_units(day, count):
    data = model(day)
    data["prices"][0]["price"] = 0
    data["prices"][1]["price"] = -1.25
    rows = prices.hourly_statistics(data)
    assert len(rows) == count
    assert rows[0]["mean"] == rows[0]["min"] == rows[0]["max"] == 0
    assert rows[1]["mean"] == -1.25
    assert rows[-1]["mean"] == 3.78  # Never divide by 1000 twice.
    assert all(r["start"].tzinfo is UTC and not r["start"].minute for r in rows)
    assert all(b["start"]-a["start"] == timedelta(hours=1) for a, b in zip(rows, rows[1:]))
    if count == 25:
        repeated = [r for r in rows if r["start"].astimezone(api.KYIV).hour == 3]
        assert len(repeated) == 2 and repeated[0]["start"] != repeated[1]["start"]


def test_complete_quarters_only_no_zero_fill_or_duplicate_prices():
    day = date(2026, 12, 15)
    data = model(day)
    start = datetime.fromisoformat(data["prices"][0]["start"])
    quarters = [{"start": (start+timedelta(minutes=15*i)).isoformat(),
                 "end": (start+timedelta(minutes=15*(i+1))).isoformat(), "price": value}
                for i, value in enumerate([-2, 0, 4, 6])]
    data["prices"] = quarters + data["prices"][1:]
    assert prices.hourly_statistics(data)[0]["mean"] == 2
    incomplete = deepcopy(data)
    del incomplete["prices"][1]
    assert len(prices.hourly_statistics(incomplete)) == 23
    duplicate = deepcopy(data)
    duplicate["prices"].append(duplicate["prices"][0])
    assert len(prices.hourly_statistics(duplicate)) == 23
    missing_hour = model(day)
    missing_hour["prices"].pop(2)
    assert len(prices.hourly_statistics(missing_hour)) == 23


@pytest.mark.parametrize("case", ["error", "not_published", "naive", "nan", "boolean", "null", "wrong_day", "cross_hour", "shifted", "bad_date"])
def test_invalid_models_are_never_written(case):
    data = model(date(2026, 12, 15))
    row = data["prices"][0]
    if case in {"error", "not_published"}: data["status"] = case
    elif case == "naive": row["start"] = "2026-12-15T00:00:00"
    elif case == "nan": row["price"] = float("nan")
    elif case == "boolean": row["price"] = True
    elif case == "null": row["price"] = None
    elif case == "wrong_day": data["date"] = "2026-12-14"
    elif case == "cross_hour":
        row["start"] = "2026-12-15T00:15:00+02:00"
        row["end"] = "2026-12-15T01:15:00+02:00"
    elif case == "shifted": row["start"] = "2026-12-15T00:00:01+02:00"
    elif case == "bad_date": data["date"] = "20261215"
    assert prices.hourly_statistics(data) == []


@pytest_asyncio.fixture
async def recorded_ha(tmp_path):
    (tmp_path/"custom_components").symlink_to(Path(__file__).parents[1]/"custom_components", target_is_directory=True)
    hass = HomeAssistant(str(tmp_path))
    hass.config_entries = ConfigEntries(hass, {})
    async_setup_loader(hass)
    assert await async_load_base_functionality(hass)
    hass.auth = await auth_manager_from_config(hass, [], [])
    async_initialize_recorder(hass)
    await hass.config.async_set_time_zone("America/New_York")  # Market days stay Kyiv.
    assert await async_setup_component(hass, "recorder", {"recorder": {
        "db_url": f"sqlite:///{tmp_path/'test.db'}", "auto_purge": False,
        "auto_repack": False, "commit_interval": 0,
    }})
    await hass.async_start()
    try:
        yield hass
    finally:
        await hass.async_stop()


async def read(hass, first, last):
    return (await get_instance(hass).async_add_executor_job(
        statistics_during_period, hass, api.day_bounds(first)[0], api.day_bounds(last)[1],
        {prices.STATISTIC_ID}, "hour", None, {"mean", "min", "max", "sum"},
    )).get(prices.STATISTIC_ID, [])


@pytest.mark.asyncio
async def test_real_recorder_metadata_websocket_and_idempotent_corrections(recorded_ha):
    hass = recorded_ha
    worker = prices.PriceStatistics(hass, None)
    day = date(2026, 12, 14)
    data = model(day)
    data["prices"][0]["price"] = 0
    data["prices"][1]["price"] = -0.5
    await worker._write_day(data)
    await worker._write_day(data)
    rows = await read(hass, day, day)
    assert len(rows) == 24 and rows[0]["mean"] == 0 and rows[1]["mean"] == -0.5
    assert all(row.get("sum") is None for row in rows)
    data["prices"][0]["price"] = 5.12345
    await worker._write_day(data)
    rows = await read(hass, day, day)
    assert len(rows) == 24 and rows[0]["mean"] == rows[0]["min"] == rows[0]["max"] == 5.12345
    metadata = await get_instance(hass).async_add_executor_job(
        partial(get_metadata, hass, statistic_ids={prices.STATISTIC_ID})
    )
    meta = metadata[prices.STATISTIC_ID][1]
    assert meta["source"] == "rdn_tehnika" and meta["name"] == "РДН · ціна"
    assert meta["unit_of_measurement"] == "грн/кВт·год" and meta["unit_class"] is None
    assert meta["mean_type"] == StatisticMeanType.ARITHMETIC and not meta["has_sum"]
    connection = Mock()
    await ws_handle_get_statistics_during_period(hass, connection, {
        "id": 8, "type": "recorder/statistics_during_period",
        "start_time": api.day_bounds(day)[0].isoformat(),
        "end_time": api.day_bounds(day)[1].isoformat(),
        "statistic_ids": [prices.STATISTIC_ID], "period": "hour", "types": {"mean"},
    })
    connection.send_error.assert_not_called()
    response = json.loads(connection.send_message.call_args.args[0])
    assert response["success"]
    values = response["result"][prices.STATISTIC_ID]
    assert len(values) == 24 and values[0]["mean"] == 5.12345
    assert values[0]["start"] == int(api.day_bounds(day)[0].timestamp()*1000)


@pytest.mark.asyncio
@pytest.mark.parametrize("day,count", [(date(2026, 3, 29), 23), (date(2026, 10, 25), 25)])
async def test_dst_rows_survive_database_roundtrip(recorded_ha, day, count):
    worker = prices.PriceStatistics(recorded_ha, None)
    await worker._write_day(model(day))
    rows = await read(recorded_ha, day, day)
    assert len(rows) == count
    assert len({row["start"] for row in rows}) == count


@pytest.mark.asyncio
async def test_backfill_resumes_from_database_and_retries_gaps(recorded_ha):
    hass = recorded_ha
    first = date(2026, 12, 12)
    today = date(2026, 12, 15)
    now = datetime(2026, 12, 15, 10, tzinfo=UTC)
    middle = today-timedelta(days=1)
    calls = []
    fail = True

    async def fetch(session, day):
        calls.append(day)
        if fail and day == middle:
            return {"date": day.isoformat(), "status": "error", "prices": [], "error": "fetch_error"}
        return model(day, 4.2)

    with patch.object(prices, "ARCHIVE_START", first), patch.object(prices, "REQUEST_INTERVAL", 0), \
         patch.object(prices.dt_util, "utcnow", return_value=now), \
         patch.object(prices, "fetch_export_day", side_effect=fetch):
        worker = prices.PriceStatistics(hass, None)
        worker.async_update_day(model(today, 7.5))
        await worker.async_sync()
        assert calls == [middle, today-timedelta(days=2), first]
        assert len(await read(hass, first, today)) == 72  # Missing day wasn't replaced by zeros.
        assert (await read(hass, today, today))[0]["mean"] == 7.5
        calls.clear()
        await worker.async_sync()
        assert calls == []  # Failed date is on cooldown; completed days are not downloaded.
        fail = False
        restarted = prices.PriceStatistics(hass, None)  # No in-memory cursor from the old worker.
        await restarted.async_sync()
        assert calls == [middle]
        assert len(await read(hass, first, today)) == 96
        calls.clear()
        await restarted.async_sync()
        assert calls == []


@pytest.mark.asyncio
async def test_failed_commit_is_not_checkpointed_and_pending_live_day_replays(recorded_ha):
    hass = recorded_ha
    today = date(2026, 12, 15)
    now = datetime(2026, 12, 15, 10, tzinfo=UTC)
    worker = prices.PriceStatistics(hass, None)
    with patch.object(prices.dt_util, "utcnow", return_value=now):
        worker.async_update_day(model(today))
        with patch.object(prices, "_enqueue_statistics"):
            with pytest.raises(RuntimeError, match="not_committed"):
                await worker._flush_current()
        assert worker._last_current is None and worker._pending_day is not None
        assert not await read(hass, today, today)
        await worker._flush_current()
        assert len(await read(hass, today, today)) == 24 and worker._pending_day is None
        worker._wake.clear()
        worker.async_update_day(model(today))
        assert not worker._wake.is_set()  # Minute clock polls don't re-query the annual archive.
        worker.async_update_day(model(today, 5))
        await worker._flush_current()
        assert len(await read(hass, today, today)) == 24
        assert (await read(hass, today, today))[0]["mean"] == 5


@pytest.mark.asyncio
async def test_delayed_import_is_confirmed_by_readback(recorded_ha):
    hass = recorded_ha
    day = date(2026, 12, 14)
    worker = prices.PriceStatistics(hass, None)
    enqueue = prices._enqueue_statistics

    def delayed(hass, rows):
        # The callback returning doesn't imply that its transaction committed.
        hass.loop.call_later(0.05, enqueue, hass, rows)

    with patch.object(prices, "_enqueue_statistics", side_effect=delayed), \
         patch.object(worker, "_read", wraps=worker._read) as reads:
        assert len(await worker._write_day(model(day))) == 24
        assert reads.await_count >= 2
    assert len(await read(hass, day, day)) == 24


@pytest.mark.asyncio
async def test_repeated_missing_dates_do_not_block_older_archive_forever(recorded_ha):
    hass = recorded_ha
    today = date(2026, 12, 15)
    now = datetime(2026, 12, 15, 10, tzinfo=UTC)
    first = today-timedelta(days=3)
    calls = []

    async def fetch(session, day):
        calls.append(day)
        return model(day) if day == first else {"date": day.isoformat(), "status": "error", "prices": []}

    with patch.object(prices, "ARCHIVE_START", first), patch.object(prices, "REQUEST_INTERVAL", 0), \
         patch.object(prices.dt_util, "utcnow", return_value=now), \
         patch.object(prices, "fetch_export_day", side_effect=fetch):
        worker = prices.PriceStatistics(hass, None)
        await worker.async_sync()
        assert len(calls) == 3
        calls.clear()
        await worker.async_sync()
        assert calls == [first]  # The three failed dates cool down independently.
        assert len(await read(hass, first, first)) == 24


@pytest.mark.asyncio
async def test_tomorrow_errors_and_partial_hours_are_not_manufactured(recorded_ha):
    hass = recorded_ha
    today = date(2026, 12, 15)
    now = datetime(2026, 12, 15, 10, tzinfo=UTC)
    worker = prices.PriceStatistics(hass, None)
    with patch.object(prices.dt_util, "utcnow", return_value=now):
        assert not await worker._write_day(model(today+timedelta(days=1)))
        worker.async_update_day(model(today+timedelta(days=1)))
        assert worker._pending_day is None
        bad = model(today)
        bad["status"] = "error"
        assert not await worker._write_day(bad)
        partial_day = model(today)
        partial_day["prices"].pop(3)
        assert len(await worker._write_day(partial_day)) == 23
    assert len(await read(hass, today, today)) == 23
    assert not await read(hass, today+timedelta(days=1), today+timedelta(days=1))


@pytest.mark.asyncio
async def test_no_recorder_does_not_fetch_or_prevent_live_prices():
    hass = Mock()
    hass.config.components = {"sensor", "rdn_tehnika"}
    worker = prices.PriceStatistics(hass, None)
    with patch.object(prices, "fetch_export_day", new_callable=AsyncMock) as fetch:
        await worker.async_sync()
        fetch.assert_not_called()


@pytest.mark.asyncio
async def test_lifecycle_shares_worker_cancels_on_last_owner_and_can_restart(recorded_ha):
    hass = recorded_ha
    worker = prices.PriceStatistics(hass, None)
    entered = asyncio.Event()

    async def blocked():
        entered.set()
        await asyncio.Event().wait()

    with patch.object(worker, "async_sync", side_effect=blocked):
        first, second = object(), object()
        worker.async_attach(first)
        worker.async_attach(second)
        await entered.wait()
        task = worker._task
        await worker.async_release(first)
        assert worker._task is task and not task.done()
        await worker.async_release(second)
        assert task.cancelled() and worker._task is None
        entered.clear()
        worker.async_attach(first)
        await entered.wait()
        assert worker._task is not task
        await worker.async_release(first)


@pytest.mark.asyncio
@pytest.mark.parametrize("setup_kind", ["yaml", "ui"])
async def test_sensor_starts_price_history_without_changing_attributes(recorded_ha, setup_kind):
    hass = recorded_ha
    today = datetime.now(UTC).astimezone(api.KYIV).date()
    sensor = __import__("custom_components.rdn_tehnika.sensor", fromlist=["sensor"])
    committed = asyncio.Event()

    async def live_fetch(session, key, day):
        return model(day, 3.78)

    original = prices.PriceStatistics.async_sync

    async def sync(worker):
        await original(worker)
        committed.set()

    with patch.object(prices, "ARCHIVE_START", today), patch.object(api, "fetch_day", side_effect=live_fetch), \
         patch.object(prices.PriceStatistics, "async_sync", sync), \
         patch.object(prices, "fetch_export_day", new_callable=AsyncMock) as archive_fetch:
        async with aiohttp.ClientSession() as session:
            with patch.object(sensor, "async_get_clientsession", return_value=session), \
                 patch("custom_components.rdn_tehnika.async_get_clientsession", return_value=session), \
                 patch("custom_components.rdn_tehnika.config_flow.async_get_clientsession", return_value=session):
                if setup_kind == "yaml":
                    assert await async_setup_component(hass, "sensor", {"sensor": [{"platform": "rdn_tehnika", "name": "rdn_prices"}]})
                else:
                    form = await hass.config_entries.flow.async_init("rdn_tehnika", context={"source": "user"})
                    result = await hass.config_entries.flow.async_configure(form["flow_id"], {"confirm": True})
                    assert result["type"] == FlowResultType.CREATE_ENTRY
                await asyncio.wait_for(committed.wait(), timeout=20)
                state = hass.states.get("sensor.rdn_prices")
                assert state.state == "3.78" and state.attributes["today"]["status"] == "ok"
                assert state.attributes["tomorrow"]["status"] == "ok"
                assert state.attributes["timezone"] == "Europe/Kyiv"
                entity = hass.data["sensor"].get_entity("sensor.rdn_prices")
                assert {"today", "tomorrow"}.issubset(entity._unrecorded_attributes)
                assert entity.state_class is None
                assert len(await read(hass, today, today)) in {23, 24, 25}
                assert not await read(hass, today+timedelta(days=1), today+timedelta(days=1))
                archive_fetch.assert_not_called()  # Startup reused the fetched today, no extra XLS request.
                worker = hass.data["rdn_tehnika"]["price_statistics"]
                assert len(worker._owners) == 1
                if setup_kind == "ui":
                    assert await hass.config_entries.async_unload(result["result"].entry_id)
                    assert not worker._owners and worker._task is None
