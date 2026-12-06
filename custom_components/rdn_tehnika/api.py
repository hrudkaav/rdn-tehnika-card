"""Public XLS and optional OREE API v2 transport with shared normalization.

Public export: https://www.oree.com.ua/index.php/pricectr
Optional legacy API specification: https://www.oree.com.ua/index.php/web/11713
"""

import asyncio
from datetime import date, datetime, time, timedelta, timezone
import math
import io
import re
from decimal import Decimal, InvalidOperation
from typing import Any
from zoneinfo import ZoneInfo

import aiohttp

KYIV = ZoneInfo("Europe/Kyiv")
UTC = timezone.utc
TRADE_ZONE = "10Y1001C--000182"
ENDPOINT = "https://api.oree.com.ua/v2/damtrading"
EXPORT_ROOT = "https://www.oree.com.ua/index.php/PXS/downloadxlsx"
MAX_EXPORT_BYTES = 2 * 1024 * 1024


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


async def fetch_api_day(session: aiohttp.ClientSession, api_key: str, day: date) -> dict[str, Any]:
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


def parse_export_price(value: Any) -> float:
    """Parse OREE's spaced/comma-decimal UAH/MWh without changing missing to zero."""
    if type(value) in (int, float):
        try:
            result = float(value)
        except (ValueError, OverflowError) as err:
            raise PriceDataError("invalid_price") from err
    elif isinstance(value, str):
        text = value.strip().replace("\u00a0", " ").replace("\u202f", " ")
        if not re.fullmatch(r"-?(?:[0-9]+|[0-9]{1,3}(?: [0-9]{3})+)(?:,[0-9]+|\.[0-9]+)?", text):
            raise PriceDataError("invalid_price")
        try:
            result = float(Decimal(text.replace(" ", "").replace(",", ".")))
        except (InvalidOperation, OverflowError) as err:
            raise PriceDataError("invalid_price") from err
    else:
        raise PriceDataError("invalid_price")
    if not math.isfinite(result):
        raise PriceDataError("invalid_price")
    return result


def normalize_export_rows(rows: list[list[Any]], day: date) -> dict[str, Any]:
    """The export labels 01:00..25:00 are ordinal delivery periods, not clock time."""
    if not rows or len(rows[0]) < 2:
        raise PriceDataError("invalid_header")
    header = [re.sub(r"\s+", " ", str(value).strip()).casefold() for value in rows[0][:2]]
    if header != ["година", "ціна, грн/мвт.год"]:
        raise PriceDataError("invalid_header")
    data = [row for row in rows[1:] if any(value not in ("", None) for value in row)]
    if not data:
        # A recognized header-only workbook is the site's unpublished response.
        return normalize_day([], day)
    start, end = day_bounds(day)
    count = int((end-start).total_seconds() / 3600)
    if len(data) != count:
        raise PriceDataError("incomplete_day")
    periods = []
    for i, row in enumerate(data, 1):
        if len(row) < 2 or row[0] != f"{i:02d}:00":
            raise PriceDataError("invalid_period")
        periods.append({"period": i, "price": parse_export_price(row[1])})
    return normalize_day([{"trade_day": day.isoformat(), "trade_zone": TRADE_ZONE, "data": periods}], day)


def parse_export(content: bytes, day: date) -> dict[str, Any]:
    """Read a small fixed-host XLS export. No macros/formulas are executed."""
    if len(content) > MAX_EXPORT_BYTES:
        raise PriceDataError("response_too_large")
    if not content.startswith(bytes.fromhex("d0cf11e0a1b11ae1")):
        raise PriceDataError("invalid_workbook")
    import xlrd
    book = None
    try:
        # OREE's generated files have a known OLE allocation overlap. Ignore only
        # this reader check, then validate headers, period order and every price.
        book = xlrd.open_workbook(file_contents=content, logfile=io.StringIO(),
                                  ignore_workbook_corruption=True, on_demand=True)
        if book.nsheets != 1:
            raise PriceDataError("invalid_workbook")
        sheet = book.sheet_by_index(0)
        if sheet.nrows > 30 or not 2 <= sheet.ncols <= 16:
            raise PriceDataError("invalid_workbook")
        return normalize_export_rows([sheet.row_values(i) for i in range(sheet.nrows)], day)
    except PriceDataError:
        raise
    except Exception as err:
        raise PriceDataError("invalid_workbook") from err
    finally:
        if book is not None:
            book.release_resources()


async def fetch_export_day(session: aiohttp.ClientSession, day: date) -> dict[str, Any]:
    """Fetch the same public export as the site's download button, without keys."""
    error = "fetch_error"
    try:
        async with session.get(
            f"{EXPORT_ROOT}/{day.strftime('%d.%m.%Y')}/DAM/2",
            headers={"Accept": "application/vnd.ms-excel, application/octet-stream"},
            timeout=aiohttp.ClientTimeout(total=20), allow_redirects=False,
        ) as response:
            if response.status != 200:
                error = "rate_limited" if response.status == 429 else "http_error"
            elif response.content_length is not None and response.content_length > MAX_EXPORT_BYTES:
                error = "response_too_large"
            else:
                content = bytearray()
                async for chunk in response.content.iter_chunked(65536):
                    content.extend(chunk)
                    if len(content) > MAX_EXPORT_BYTES:
                        raise PriceDataError("response_too_large")
                result = await asyncio.to_thread(parse_export, bytes(content), day)
                if result["status"] == "not_published" and day <= datetime.now(KYIV).date():
                    raise PriceDataError("missing_prices")
                return result
    except PriceDataError as err:
        error = str(err)
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError, UnicodeError):
        error = "fetch_error"
    return {"date": day.isoformat(), "status": "error", "prices": [], "error": error}


async def fetch_day(session: aiohttp.ClientSession, api_key: str | None, day: date) -> dict[str, Any]:
    """No key uses public XLS; existing keyed YAML configurations keep API mode."""
    if api_key:
        return await fetch_api_day(session, api_key, day)
    return await fetch_export_day(session, day)


class PriceFeed:
    """Cache dated results for 30 minutes; refresh on Kyiv date rollover."""

    def __init__(self, session: aiohttp.ClientSession, api_key: str | None = None) -> None:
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
                "source_url": "https://www.oree.com.ua/index.php/pricectr", "trade_zone": TRADE_ZONE,
                "source_method": "api" if self._api_key else "public_xls",
                "integration": "rdn_tehnika"}

    def current_price(self, now: datetime) -> float | None:
        now = now.astimezone(UTC)
        result = self.day(now.astimezone(KYIV).date())
        if result["status"] == "ok":
            for row in result["prices"]:
                if datetime.fromisoformat(row["start"]) <= now < datetime.fromisoformat(row["end"]):
                    return row["price"]
        return None
