"""Hourly market-price history, independent of sensor state history.

The Recorder database is the backfill checkpoint. A queued write is only
considered successful after a commit barrier and a readback of its values.
"""

import asyncio
from copy import deepcopy
from datetime import date, datetime, timedelta, timezone
import logging
import math
from typing import Any

from homeassistant.const import EVENT_HOMEASSISTANT_STOP
from homeassistant.core import callback
from homeassistant.helpers.start import async_at_started
from homeassistant.helpers.recorder import get_instance
from homeassistant.util import dt as dt_util

from .api import KYIV, day_bounds, fetch_export_day
from .const import DOMAIN

_LOGGER = logging.getLogger(__name__)
UTC = timezone.utc
STATISTIC_ID = "rdn_tehnika:price_uah_kwh"
ARCHIVE_START = date(2026, 1, 1)
REQUEST_INTERVAL = 3  # One archive request at a time, at most one every 3 seconds.
RETRY_INTERVAL = 30 * 60
MAX_CONSECUTIVE_FAILURES = 3
READBACK_RETRIES = 5
READBACK_INTERVAL = 0.2

STATISTIC_METADATA = {
    "statistic_id": STATISTIC_ID,
    "source": DOMAIN,
    "name": "РДН · ціна",
    "unit_of_measurement": "грн/кВт·год",
    "unit_class": None,
    "has_sum": False,
}


@callback
def _enqueue_statistics(hass, rows):
    # Optional Recorder dependencies must not prevent loading the price sensor
    # when Recorder is disabled (and e.g. SQLAlchemy isn't installed).
    from homeassistant.components.recorder.models import StatisticMeanType
    from homeassistant.components.recorder.statistics import async_add_external_statistics

    metadata = {**STATISTIC_METADATA, "mean_type": StatisticMeanType.ARITHMETIC}
    async_add_external_statistics(hass, metadata, rows)


def hourly_statistics(model: Any) -> list[dict[str, Any]]:
    """Accept complete hours only; prices are already UAH/kWh, including <= 0.

    Input can contain hourly prices or four consecutive 15-minute prices. Gaps,
    overlaps and duplicate periods never manufacture an hourly price. All
    grouping is in UTC, including the two distinct autumn wall-clock hours.
    """
    if not isinstance(model, dict) or model.get("status") != "ok":
        return []
    try:
        day = date.fromisoformat(model["date"])
        if day.isoformat() != model["date"] or not isinstance(model["prices"], list):
            return []
        lower, upper = day_bounds(day)
        hours: dict[datetime, list[tuple[datetime, datetime, float]]] = {}
        for row in model["prices"]:
            start, end = (datetime.fromisoformat(row[key]) for key in ("start", "end"))
            if start.utcoffset() is None or end.utcoffset() is None:
                return []
            start, end = start.astimezone(UTC), end.astimezone(UTC)
            value = row["price"]
            if (type(value) not in (int, float) or not math.isfinite(value)
                    or not lower <= start < end <= upper
                    or start.second or start.microsecond or end.second or end.microsecond
                    or start.minute % 15 or end.minute % 15
                    or (end - start).total_seconds() not in (900, 3600)):
                return []
            hour = start.replace(minute=0)
            if end > hour + timedelta(hours=1):
                return []
            hours.setdefault(hour, []).append((start, end, float(value)))
    except (KeyError, TypeError, ValueError, OverflowError):
        return []

    result = []
    for hour, intervals in sorted(hours.items()):
        cursor = hour
        ordered = sorted(intervals)
        for start, end, _ in ordered:
            if start != cursor:
                break
            cursor = end
        else:
            if cursor == hour + timedelta(hours=1) and len(ordered) in (1, 4):
                # Four equal quarters: arithmetic and duration-weighted means agree.
                value = math.fsum(row[2] / len(ordered) for row in ordered)
                result.append({"start": hour, "mean": value, "min": value, "max": value})
    return result


def _row_values(rows: list[dict[str, Any]]) -> dict[float, dict[str, Any]]:
    """Recorder returns UNIX seconds; missing/nonfinite means aren't coverage."""
    return {row["start"]: row for row in rows
            if type(row.get("start")) in (int, float)
            and type(row.get("mean")) in (int, float) and math.isfinite(row["mean"])}


class PriceStatistics:
    """One cancellable background importer shared by UI and legacy YAML sensors."""

    def __init__(self, hass, session):
        self.hass = hass
        self.session = session
        self._owners = set()
        self._task = None
        self._startup_unsub = None
        self._stop_unsub = None
        self._wake = asyncio.Event()
        self._pending_day = None
        self._last_current = None  # In-memory optimization only, never a durable cursor.
        self._failures = {}
        self._missing_recorder_warned = False
        self._next_archive_request = 0.0

    @callback
    def async_attach(self, owner):
        if owner in self._owners:
            return
        self._owners.add(owner)
        if len(self._owners) == 1:
            self._stop_unsub = self.hass.bus.async_listen_once(
                EVENT_HOMEASSISTANT_STOP, self._shutdown
            )
            self._startup_unsub = async_at_started(self.hass, self._started)

    async def async_release(self, owner):
        self._owners.discard(owner)
        if not self._owners:
            await self.async_stop()

    @callback
    def _started(self, _hass):
        if self._owners and self._task is None:
            self._task = self.hass.async_create_background_task(
                self._run(), "rdn_tehnika price history", eager_start=False
            )

    async def _shutdown(self, _event):
        # A one-shot listener removes itself before invoking this coroutine.
        self._stop_unsub = None
        await self.async_stop()

    async def async_stop(self):
        for key in ("_startup_unsub", "_stop_unsub"):
            if unsubscribe := getattr(self, key):
                unsubscribe()
                setattr(self, key, None)
        if task := self._task:
            self._task = None
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
        self._last_current = None

    @callback
    def async_update_day(self, model):
        """Wake the importer after a live fetch, without delaying sensor updates."""
        if (isinstance(model, dict) and model.get("status") == "ok"
                and model.get("date") == dt_util.utcnow().astimezone(KYIV).date().isoformat()):
            rows = hourly_statistics(model)
            signature = (model["date"], tuple((r["start"], r["mean"]) for r in rows))
            if not rows or signature == self._last_current:
                return
            self._pending_day = deepcopy(model)
            self._wake.set()

    async def _run(self):
        while True:
            self._wake.clear()
            try:
                await self.async_sync()
            except Exception as err:
                # Do not log upstream payloads, URLs with credentials or API keys.
                _LOGGER.warning("Price history could not be synchronized (%s); will retry", type(err).__name__)
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=RETRY_INTERVAL)
            except TimeoutError:
                pass

    async def _read(self, start, end, types):
        from homeassistant.components.recorder.statistics import statistics_during_period

        return (await get_instance(self.hass).async_add_executor_job(
            statistics_during_period, self.hass, start, end,
            {STATISTIC_ID}, "hour", None, types,
        )).get(STATISTIC_ID, [])

    async def _write_day(self, model):
        """Return confirmed hours; tomorrow is deliberately left in attributes."""
        if not (rows := hourly_statistics(model)):
            return []
        day = date.fromisoformat(model["date"])
        if not ARCHIVE_START <= day <= dt_util.utcnow().astimezone(KYIV).date():
            return []
        # Callback API: enqueue, do not await async_add_external_statistics itself.
        _enqueue_statistics(self.hass, rows)
        for attempt in range(READBACK_RETRIES):
            await get_instance(self.hass).async_block_till_done()
            actual = _row_values(await self._read(*day_bounds(day), {"mean", "min", "max"}))
            if all(
                type(actual.get(row["start"].timestamp(), {}).get(key)) in (int, float)
                and math.isclose(actual[row["start"].timestamp()][key], row[key],
                                 rel_tol=1e-12, abs_tol=1e-12)
                for row in rows for key in ("mean", "min", "max")
            ):
                return rows
            # The Recorder queue can already be empty while the import's own
            # transaction is still committing. A barrier alone isn't a receipt.
            if attempt + 1 < READBACK_RETRIES:
                await asyncio.sleep(READBACK_INTERVAL)
        raise RuntimeError("price_statistics_not_committed")

    async def _flush_current(self):
        if (model := self._pending_day) is None:
            return
        self._pending_day = None
        rows = hourly_statistics(model)
        signature = (model["date"], tuple((r["start"], r["mean"]) for r in rows))
        if not rows or signature == self._last_current:
            return
        try:
            if await self._write_day(model):
                self._last_current = signature
        except Exception:
            if self._pending_day is None:
                self._pending_day = model
            raise

    async def async_sync(self):
        """Import live data first, then missing archive days, newest first."""
        if "recorder" not in self.hass.config.components:
            if not self._missing_recorder_warned:
                _LOGGER.warning("Recorder is unavailable; RDN prices still work, but price history is paused")
                self._missing_recorder_warned = True
            return
        self._missing_recorder_warned = False
        await get_instance(self.hass).async_block_till_done()
        await self._flush_current()
        today = dt_util.utcnow().astimezone(KYIV).date()
        if today < ARCHIVE_START:
            return
        existing = _row_values(await self._read(
            day_bounds(ARCHIVE_START)[0], day_bounds(today)[1], {"mean"}
        ))
        missing = []
        day = today
        while day >= ARCHIVE_START:
            start, end = day_bounds(day)
            expected = [start + timedelta(hours=i) for i in range(int((end-start).total_seconds()/3600))]
            if any(hour.timestamp() not in existing for hour in expected):
                missing.append(day)
            day -= timedelta(days=1)
        if missing:
            _LOGGER.info("Price archive: %s incomplete days from %s; filling in the background", len(missing), ARCHIVE_START)
        consecutive_failures = 0
        imported = 0
        for day in missing:
            await self._flush_current()
            now = dt_util.utcnow()
            attempts, retry_at = self._failures.get(day, (0, now))
            if retry_at > now:
                continue
            delay = self._next_archive_request - self.hass.loop.time()
            if delay > 0:
                await asyncio.sleep(delay)
            # Public fixed-host archive works even for legacy keyed sensors.
            model = await fetch_export_day(self.session, day)
            self._next_archive_request = self.hass.loop.time() + REQUEST_INTERVAL
            rows = await self._write_day(model) if model.get("date") == day.isoformat() else []
            lower, upper = day_bounds(day)
            expected_hours = int((upper-lower).total_seconds()/3600)
            if len(rows) == expected_hours:
                self._failures.pop(day, None)
                consecutive_failures = 0
                imported += 1
            else:
                attempts += 1
                self._failures[day] = (attempts, now + timedelta(hours=min(24, 2 ** min(attempts-1, 5))))
                consecutive_failures += 1
                _LOGGER.warning("Price archive: %s is unavailable/incomplete; will retry", day)
                if consecutive_failures >= MAX_CONSECUTIVE_FAILURES:
                    break
        await self._flush_current()
        if imported:
            _LOGGER.info("Price archive: committed %s days in this pass", imported)


@callback
def async_get_price_statistics(hass, session):
    """Reuse one worker; no database writes or network requests during setup."""
    state = hass.data.setdefault(DOMAIN, {})
    if "price_statistics" not in state:
        state["price_statistics"] = PriceStatistics(hass, session)
    return state["price_statistics"]
