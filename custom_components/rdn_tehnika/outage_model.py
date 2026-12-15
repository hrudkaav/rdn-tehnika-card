"""Conservative, timezone-aware outage adapters; no network or card dependency."""
from collections.abc import Mapping
from datetime import date, datetime, time, timedelta, timezone
import re
from zoneinfo import ZoneInfo

KYIV = ZoneInfo("Europe/Kyiv")
UTC = timezone.utc
ADAPTERS = {
    "alerts_energy_outages": {"required": {"today"}, "optional": {"tomorrow", "data_status", "schedule_change"}},
    "svitlo_live": {"required": {"electricity"}, "optional": {"emergency"}},
    "yasno_outages": {"required": {"planned_calendar", "status_today"}, "optional": {"probable_calendar", "status_tomorrow", "updated"}},
    "dtek_monitor": {"required": {"planned_calendar", "status_today"}, "optional": {"possible_calendar", "status_tomorrow", "last_known_calendar", "outage_status", "notice", "group", "updated"}},
}


class InvalidSchedule(ValueError):
    """An upstream format cannot establish trustworthy coverage."""


class CalendarReadError(ValueError):
    """A calendar request failed, distinct from an empty response."""


def bounds(day: date):
    return (datetime.combine(day, time(), KYIV).astimezone(UTC),
            datetime.combine(day + timedelta(days=1), time(), KYIV).astimezone(UTC))


def stamp(value):
    if not isinstance(value, str):
        raise InvalidSchedule("invalid_time")
    try:
        result = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as err:
        raise InvalidSchedule("invalid_time") from err
    if result.tzinfo is None or result.utcoffset() is None:
        raise InvalidSchedule("naive_time")
    return result.astimezone(UTC)


def attrs(state):
    if state is None:
        return {}
    return state.get("attributes", {}) if isinstance(state, Mapping) else state.attributes


def state_value(state):
    return state.get("state") if isinstance(state, Mapping) else getattr(state, "state", None)


def day_model(day, status="no_data", reason="loading", **values):
    return {"date": day.isoformat(), "status": status, "quality": None,
            "intervals": [], "unknown_intervals": [], "reference_intervals": [],
            "reason": reason, "source_updated": None, "cached": False, **values}


def segment(start, end, **values):
    return {"start": start.astimezone(KYIV).isoformat(),
            "end": end.astimezone(KYIV).isoformat(), **values}


def merge_segments(parts):
    result = []
    for part in sorted(parts, key=lambda p: stamp(p["start"])):
        if stamp(part["start"]) >= stamp(part["end"]):
            continue
        extra = {k: v for k, v in part.items() if k not in {"start", "end"}}
        if result and result[-1]["end"] == part["start"] and all(result[-1].get(k) == v for k, v in extra.items()):
            result[-1]["end"] = part["end"]
        else:
            result.append(dict(part))
    return result


def prioritized(parts, day):
    """Clip real instants and remove possible coverage under planned coverage."""
    low, high = bounds(day)
    spans = []
    for part in parts:
        a, b = stamp(part["start"]), stamp(part["end"])
        if a >= b or part.get("kind") not in {"planned", "possible"}:
            raise InvalidSchedule("invalid_interval")
        a, b = max(a, low), min(b, high)
        if a < b:
            spans.append((a, b, part["kind"]))
    edges = sorted({x for a, b, _ in spans for x in (a, b)})
    result = []
    for a, b in zip(edges, edges[1:]):
        kinds = {kind for start, end, kind in spans if start <= a and b <= end}
        if kinds:
            result.append(segment(a, b, kind="planned" if "planned" in kinds else "possible"))
    return merge_segments(result)


def uncovered(day, intervals, reason="source_unknown"):
    low, high = bounds(day)
    spans = [(stamp(p["start"]), stamp(p["end"])) for p in intervals]
    edges = sorted({low, high, *(x for pair in spans for x in pair)})
    return merge_segments([segment(a, b, reason=reason) for a, b in zip(edges, edges[1:])
                           if not any(start <= a and b <= end for start, end in spans)])


def local_candidates(day, minute):
    naive = datetime.combine(day, time()) + timedelta(minutes=minute)
    values = set()
    for fold in (0, 1):
        candidate = naive.replace(tzinfo=KYIV, fold=fold).astimezone(UTC)
        if candidate.astimezone(KYIV).replace(tzinfo=None) == naive:
            values.add(candidate)
    return values


def minute_value(value, is_end=False):
    if not isinstance(value, str) or not re.fullmatch(r"\d{2}:\d{2}", value):
        raise InvalidSchedule("invalid_period")
    h, m = map(int, value.split(":"))
    if h == 24 and m == 0 and is_end:
        return 1440
    if h > 23 or m > 59:
        raise InvalidSchedule("invalid_period")
    return h * 60 + m


def wall_periods(day, planned, possible):
    periods = []
    for items, kind in [(possible, "possible"), (planned, "planned")]:
        if not isinstance(items, list) or len(items) > 500:
            raise InvalidSchedule("invalid_periods")
        for item in items:
            if not isinstance(item, Mapping):
                raise InvalidSchedule("invalid_period")
            a, b = minute_value(item.get("start")), minute_value(item.get("end"), True)
            if a >= b:
                raise InvalidSchedule("invalid_period")
            if not local_candidates(day, a) or not local_candidates(day, b):
                raise InvalidSchedule("dst_nonexistent_boundary")
            periods.append((a, b, kind))
    low, high = bounds(day)
    current = low
    parts, unknown = [], []
    while current < high:
        local = current.astimezone(KYIV)
        minute = local.hour * 60 + local.minute
        if periods and len(local_candidates(day, minute)) > 1:
            unknown.append(segment(current, current + timedelta(minutes=1), reason="dst_ambiguous"))
        else:
            kinds = {kind for a, b, kind in periods if a <= minute < b}
            if kinds:
                parts.append(segment(current, current + timedelta(minutes=1), kind="planned" if "planned" in kinds else "possible"))
        current += timedelta(minutes=1)
    return merge_segments(parts), merge_segments(unknown)


def calendar_parts(events, day, kind, adapter):
    if isinstance(events, Exception):
        raise CalendarReadError("calendar_read")
    if not isinstance(events, list) or len(events) > 2000:
        raise CalendarReadError("calendar_read")
    result = []
    for event in events:
        if not isinstance(event, Mapping):
            raise InvalidSchedule("invalid_calendar_event")
        a, b = event.get("start"), event.get("end")
        if isinstance(a, Mapping):
            a = a.get("dateTime") or a.get("date")
        if isinstance(b, Mapping):
            b = b.get("dateTime") or b.get("date")
        all_day = isinstance(a, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", a)
        if all_day:
            if adapter == "yasno_outages":
                continue  # Yasno uses date-only service/status events.
            try:
                a = datetime.combine(date.fromisoformat(a), time(), KYIV).isoformat()
                b = datetime.combine(date.fromisoformat(b), time(), KYIV).isoformat()
            except (TypeError, ValueError) as err:
                raise InvalidSchedule("invalid_calendar_event") from err
        result.append({"start": a, "end": b, "kind": kind})
    return prioritized(result, day)


def _alerts(profile, states, day, now):
    roles = profile["entities"]
    candidates = [states.get(roles.get(key)) for key in ("today", "tomorrow")]
    queues = {str(attrs(s)["queue"]) for s in candidates if attrs(s).get("queue") is not None}
    if len(queues) > 1:
        return day_model(day, "error", "queue_mismatch")
    matching = [s for s in candidates if attrs(s).get("date") == day.isoformat()]
    state = matching[0] if matching else candidates[0]
    if state is None or state_value(state) in {"unavailable", "unknown"}:
        return day_model(day, reason="unavailable")
    a = attrs(state)
    if a.get("date") != day.isoformat():
        return day_model(day, reason="stale")
    status = a.get("schedule_status")
    data = attrs(states.get(roles.get("data_status")))
    prefix = "today" if day == now.astimezone(KYIV).date() else "tomorrow"
    emergency = status == "emergency" or data.get(prefix + "_schedule_status") == "emergency" or data.get(prefix + "_source_status") == "EmergencyShutdowns"
    if emergency:
        references = []
        raw = attrs(states.get(roles.get("schedule_change"))).get("changes", {}).get(day.isoformat(), {})
        planned = raw.get("planned", a.get("planned_periods", a.get("periods", [])))
        try:
            references, _ = wall_periods(day, planned, [])
        except InvalidSchedule:
            pass
        return day_model(day, "emergency", "emergency", reference_intervals=references)
    if status == "unpublished":
        return day_model(day, "not_published", "unpublished")
    if status != "published":
        return day_model(day, "error" if status == "connection_error" else "no_data", status or "missing_status")
    planned = a.get("planned_periods", a.get("periods"))
    possible = a.get("possible_periods", [] if not a.get("possible_hours") else None)
    intervals, unknown = wall_periods(day, planned, possible)
    return day_model(day, "ok" if intervals or unknown else "no_outages", None,
                     quality="partial" if unknown else "confirmed", intervals=intervals,
                     unknown_intervals=unknown, cached=a.get("data_is_cached") is True)


def _svitlo(profile, states, day, now):
    roles = profile["entities"]
    state = states.get(roles["electricity"])
    if state is None or state_value(state) in {"unavailable", "unknown"}:
        return day_model(day, reason="unavailable")
    a = attrs(state)
    source_time = a.get("updated")
    try:
        source_day = stamp(source_time).astimezone(KYIV).date()
    except InvalidSchedule:
        return day_model(day, reason="unverifiable_date")
    if source_day != now.astimezone(KYIV).date():
        return day_model(day, reason="stale", source_updated=source_time)
    index = (day - source_day).days
    if index not in (0, 1):
        return day_model(day, reason="stale")
    grid = a.get("tomorrow_48half" if index else "today_48half")
    # Svitlo.live omits tomorrow or supplies [] until it is published. This is
    # a normal independent day status, not a corrupt 48-cell schedule.
    if grid is None or isinstance(grid, list) and not grid:
        return day_model(day, "not_published" if index else "no_data",
                         "unpublished" if index else "source_unknown", source_updated=source_time)
    if not isinstance(grid, list) or len(grid) != 48 or any(v not in {"on", "off", "unknown"} for v in grid):
        return day_model(day, reason="invalid")
    low, high = bounds(day)
    if high - low != timedelta(days=1):
        return day_model(day, reason="dst_unverified_grid", unknown_intervals=[segment(low, high, reason="dst_ambiguous")])
    emergency = state_value(states.get(roles.get("emergency"))) == "on"
    parts, unknown = [], []
    for i, value in enumerate(grid):
        start = low + timedelta(minutes=i * 30)
        if value == "off":
            parts.append(segment(start, start + timedelta(minutes=30), kind="planned"))
        elif value == "unknown":
            unknown.append(segment(start, start + timedelta(minutes=30), reason="source_unknown"))
    parts, unknown = merge_segments(parts), merge_segments(unknown)
    if emergency:
        return day_model(day, "emergency", "emergency", reference_intervals=parts, source_updated=source_time)
    if all(v == "unknown" for v in grid):
        return day_model(day, "not_published" if index else "no_data", "source_unknown", unknown_intervals=unknown)
    return day_model(day, "ok" if parts or unknown else "no_outages", None,
                     quality="partial" if unknown else "confirmed", intervals=parts,
                     unknown_intervals=unknown, source_updated=source_time)


def _calendars(profile, states, day, now, events):
    roles, adapter = profile["entities"], profile["adapter"]
    index = 0 if day == now.astimezone(KYIV).date() else 1
    state = states.get(roles.get("status_tomorrow" if index else "status_today"))
    status = state_value(state)
    if status in {"unknown", "unavailable"}:
        return day_model(day, reason="unavailable")
    get = lambda role, kind: calendar_parts(events.get(roles[role], CalendarReadError()), day, kind, adapter) if roles.get(role) else []
    notice = state_value(states.get(roles.get("notice")))
    emergency = status == "emergency_shutdowns" or state_value(states.get(roles.get("outage_status"))) == "emergency" or notice in {"emergency", "mixed"}
    if emergency:
        role = "last_known_calendar" if adapter == "dtek_monitor" else "planned_calendar"
        try:
            reference = get(role, "planned")
        except (CalendarReadError, InvalidSchedule):
            reference = []
        return day_model(day, "emergency", "operator_notice" if notice in {"emergency", "mixed"} else "address_emergency", reference_intervals=reference)
    if status == "no_outages":
        return day_model(day, "no_outages", None, quality="confirmed")
    if status in {"error", "unsupported"}:
        return day_model(day, "error", status)
    if status in {"missing", "unpublished"}:
        return day_model(day, "not_published", status)
    if status == "empty":
        return day_model(day, reason="empty")
    if status == "waiting_for_schedule":
        possible = get("probable_calendar", "possible")
        if not possible:
            return day_model(day, "not_published", "waiting_for_schedule")
        return day_model(day, "ok", None, quality="probable_only", intervals=possible,
                         unknown_intervals=uncovered(day, possible))
    if status not in {"schedule_applies", "current", "partial", "forecast", None}:
        return day_model(day, reason="missing_status")
    planned = get("planned_calendar", "planned")
    possible = get("probable_calendar" if adapter == "yasno_outages" else "possible_calendar", "possible")
    intervals = prioritized(planned + possible, day)
    if status is None and not intervals:
        return day_model(day, reason="missing_status")
    quality = "partial" if status == "partial" else "forecast" if status in {"forecast", None} else "confirmed"
    return day_model(day, "no_outages" if not intervals and quality == "confirmed" else "ok", None,
                     quality=quality, intervals=intervals,
                     unknown_intervals=uncovered(day, intervals) if quality != "confirmed" else [])


def normalize_day(profile, states, day, now, events=None):
    """Return JSON-safe independent daily diagnostics; errors never mean no outages."""
    try:
        if profile["adapter"] == "alerts_energy_outages":
            result = _alerts(profile, states, day, now)
        elif profile["adapter"] == "svitlo_live":
            result = _svitlo(profile, states, day, now)
        else:
            result = _calendars(profile, states, day, now, events or {})
        updated = state_value(states.get(profile["entities"].get("updated")))
        if updated:
            try:
                result["source_updated"] = stamp(updated).isoformat()
            except InvalidSchedule:
                pass
        return result
    except CalendarReadError:
        return day_model(day, "error", "calendar_read")
    except (InvalidSchedule, TypeError, KeyError, AttributeError, ValueError) as err:
        return day_model(day, "error", str(err) if isinstance(err, InvalidSchedule) else "invalid")
