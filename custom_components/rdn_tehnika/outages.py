"""Durable shared outage profiles, optimistic revisions and calendar normalization."""
import asyncio
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from uuid import UUID

from homeassistant.core import callback
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.event import async_track_state_change_event, async_track_time_interval
from homeassistant.helpers.storage import Store

from .const import DOMAIN
from .outage_model import ADAPTERS, KYIV, attrs, bounds, day_model, normalize_day

ROLE_DOMAINS = {"planned_calendar": "calendar", "possible_calendar": "calendar",
                "probable_calendar": "calendar", "last_known_calendar": "calendar",
                "schedule_change": "event", "emergency": "binary_sensor"}
MAX_PROFILES = 32


def problem(key, detail):
    return ServiceValidationError(detail, translation_domain=DOMAIN,
                                  translation_key=key, translation_placeholders={"detail": detail})


class OutageRegistry:
    """One integration-local registry; profile configuration is separate from history."""

    def __init__(self, hass):
        self.hass = hass
        self.store = Store(hass, 1, "rdn_tehnika.outage_sources")
        self.profiles = {}
        self.models = {}
        self.listeners = set()
        self._lock = asyncio.Lock()
        self._task = None
        self._dirty = False
        self._watch = None
        self._timer = None
        self._add = None
        self._factory = None
        self.active = False
        self._last_refresh = None

    async def async_load(self):
        saved = await self.store.async_load()
        if saved is None:
            return
        # Do not silently replace an unrecognized store and lose user bindings.
        if not isinstance(saved, dict) or not isinstance(saved.get("profiles"), list) or len(saved["profiles"]) > MAX_PROFILES:
            raise ValueError("Invalid outage profile store")
        for item in saved["profiles"]:
            profile = self.validate(item, check_entities=False)
            revision = item.get("revision")
            if type(revision) is not int or revision < 1 or profile["source_id"] in self.profiles:
                raise ValueError("Invalid outage profile revision")
            self.profiles[profile["source_id"]] = {**profile, "revision": revision}

    def validate(self, value, check_entities=True):
        try:
            source_id = str(UUID(value["source_id"]))
            if source_id != value["source_id"] or type(value.get("schema_version")) is not int or value["schema_version"] != 1 or value.get("timezone") != "Europe/Kyiv":
                raise ValueError("Unsupported profile schema or timezone")
            adapter = value["adapter"]
            definition = ADAPTERS[adapter]
            label = value["label"]
            anchor = value["anchor_entity"]
            if not isinstance(label, str) or not 1 <= len(label.strip()) <= 120:
                raise ValueError("Profile label is required (up to 120 characters)")
            if not isinstance(value["entities"], dict):
                raise ValueError("Entity roles must be an object")
            roles = {k: v for k, v in value["entities"].items() if v is not None and v != ""}
            if not definition["required"] <= roles.keys() or not roles.keys() <= definition["required"] | definition["optional"]:
                raise ValueError("Missing or unsupported entity roles")
            if adapter == "alerts_energy_outages" and anchor != roles["today"] or adapter == "svitlo_live" and anchor != roles["electricity"] or adapter == "dtek_monitor" and anchor != roles["planned_calendar"]:
                raise ValueError("Anchor does not match the primary role")
            expected_anchor_domain = "calendar" if adapter == "dtek_monitor" else "sensor"
            self._entity_id(anchor, expected_anchor_domain)
            for role, entity_id in roles.items():
                self._entity_id(entity_id, ROLE_DOMAINS.get(role, "sensor"))
            if check_entities:
                registry = er.async_get(self.hass)
                entries = {eid: registry.async_get(eid) for eid in {anchor, *roles.values()}}
                if any(item is None or item.platform != adapter for item in entries.values()):
                    raise ValueError("Entities must belong to the selected outage integration")
                primary = entries[anchor]
                for eid, entry in entries.items():
                    if eid == anchor:
                        continue
                    if primary.device_id and entry.device_id == primary.device_id:
                        continue
                    left, right = attrs(self.hass.states.get(anchor)), attrs(self.hass.states.get(eid))
                    same_queue = left.get("queue") is not None and str(left["queue"]) == str(right.get("queue"))
                    if primary.device_id and entry.device_id or not same_queue:
                        raise ValueError("Roles must belong to the same place/device")
                for key in ("queue", "operator", "area", "region", "address_id", "provider_id"):
                    values = {str(attrs(self.hass.states.get(eid))[key]) for eid in entries if attrs(self.hass.states.get(eid)).get(key) is not None}
                    if len(values) > 1:
                        raise ValueError("Entities refer to different places/queues")
            return {"schema_version": 1, "source_id": source_id, "label": label.strip(),
                    "adapter": adapter, "timezone": "Europe/Kyiv", "anchor_entity": anchor, "entities": roles}
        except (KeyError, TypeError, ValueError, AttributeError) as err:
            raise problem("invalid", str(err)) from err

    @staticmethod
    def _entity_id(value, domain):
        import re
        if not isinstance(value, str) or len(value) > 255 or not re.fullmatch(domain + r"\.[a-z0-9_]+", value):
            raise ValueError("Invalid entity role/domain")

    def _notify(self):
        for callback in tuple(self.listeners):
            callback()

    def profile_attributes(self, source_id):
        profile = self.profiles[source_id]
        today = datetime.now(timezone.utc).astimezone(KYIV).date()
        model = self.models.get(source_id, {})
        result = {"integration": DOMAIN, "source_kind": "tehnika_outage_source", **deepcopy(profile)}
        for index, key in enumerate(("today", "tomorrow")):
            day = today + timedelta(days=index)
            cached = model.get(key)
            result[key] = deepcopy(cached) if cached and cached.get("date") == day.isoformat() else day_model(day)
        result["broken_roles"] = model.get("broken_roles", [])
        return result

    def async_attach(self, add_entities, factory):
        self._add, self._factory = add_entities, factory
        self.active = True
        self._rebuild_watch()
        self._timer = async_track_time_interval(self.hass, self._tick, timedelta(minutes=1))
        self._notify()
        self.async_request_refresh()

    @callback
    def _tick(self, _now):
        now = datetime.now(timezone.utc)
        if self._last_refresh is None or now - self._last_refresh >= timedelta(minutes=15) or now.astimezone(KYIV).date() != self._last_refresh.astimezone(KYIV).date():
            self.async_request_refresh()

    def _rebuild_watch(self):
        if self._watch:
            self._watch()
        ids = {eid for p in self.profiles.values() for eid in {p["anchor_entity"], *p["entities"].values()}}
        self._watch = async_track_state_change_event(self.hass, ids, self._source_changed) if ids and self.active else None

    @callback
    def _source_changed(self, _event):
        self.async_request_refresh()

    def async_request_refresh(self):
        if not self.active:
            return
        self._dirty = True
        if self._task is None or self._task.done():
            self._task = self.hass.async_create_task(self._run_refresh(), "RDN outage profiles")

    async def _run_refresh(self):
        # Coalesce bursts, including status + update sensors of the same device.
        await asyncio.sleep(0.1)
        while self.active and self._dirty:
            self._dirty = False
            await self.async_refresh()

    async def _calendar(self, entity_id, day):
        low, high = bounds(day)
        try:
            async with asyncio.timeout(20):
                response = await self.hass.services.async_call("calendar", "get_events",
                    {"start_date_time": low.isoformat(), "end_date_time": high.isoformat()},
                    target={"entity_id": entity_id}, blocking=True, return_response=True)
            events = response[entity_id]["events"]
            if not isinstance(events, list):
                raise ValueError("calendar_read")
            return events
        except Exception:
            # No response body, provider notice or stack trace enters entity attributes.
            from .outage_model import CalendarReadError
            return CalendarReadError("calendar_read")

    async def async_refresh(self, now=None):
        now = now or datetime.now(timezone.utc)
        today = now.astimezone(KYIV).date()
        calendar_cache = {}
        for source_id, profile in list(self.profiles.items()):
            revision = profile["revision"]
            roles = profile["entities"]
            relevant = {profile["anchor_entity"], *roles.values()}
            states = {eid: self.hass.states.get(eid) for eid in relevant}
            registry = er.async_get(self.hass)
            broken = [role for role, eid in roles.items() if states[eid] is None and registry.async_get(eid) is None]
            models = {"broken_roles": broken}
            for index, key in enumerate(("today", "tomorrow")):
                day = today + timedelta(days=index)
                events = {}
                for role, eid in roles.items():
                    if eid.startswith("calendar."):
                        cache_key = (eid, day)
                        if cache_key not in calendar_cache:
                            calendar_cache[cache_key] = await self._calendar(eid, day)
                        events[eid] = calendar_cache[cache_key]
                model = await self.hass.async_add_executor_job(normalize_day, profile, states, day, now, events)
                # Missing optional tomorrow roles must not invalidate today's data.
                required = ADAPTERS[profile["adapter"]]["required"]
                needed = required if index == 0 else (required - {"today", "status_today"}) | ({"tomorrow"} if "tomorrow" in roles else set()) | ({"status_tomorrow"} if "status_tomorrow" in roles else set())
                if set(broken) & needed:
                    model = day_model(day, "error", "missing_entity")
                models[key] = model
            if self.profiles.get(source_id, {}).get("revision") == revision:
                self.models[source_id] = models
                self._notify()
        self._last_refresh = now

    async def async_upsert(self, data):
        if not self.active:
            raise problem("invalid", "Set up the RDN integration or YAML sensor first")
        expected = data.get("expected_revision")
        if type(expected) is not int or expected < 0:
            raise problem("invalid", "Invalid expected_revision")
        profile = self.validate(data)
        source_id = profile["source_id"]
        async with self._lock:
            current = self.profiles.get(source_id)
            if (current or {}).get("revision", 0) != expected:
                raise problem("conflict", "The source was changed on another device; reload it")
            if current is None and len(self.profiles) >= MAX_PROFILES:
                raise problem("invalid", "Too many outage sources")
            profile["revision"] = expected + 1
            updated = {**self.profiles, source_id: profile}
            await self.store.async_save({"profiles": list(updated.values())})
            self.profiles = updated
            self.models.pop(source_id, None)
            if current is None:
                self._add([self._factory(self, source_id)])
            self._rebuild_watch()
            self._notify()
            self.async_request_refresh()
            return {"source_id": source_id, "revision": profile["revision"]}

    async def async_delete(self, data):
        source_id = data["source_id"]
        async with self._lock:
            current = self.profiles.get(source_id)
            if current is None or type(data.get("expected_revision")) is not int or current["revision"] != data["expected_revision"]:
                raise problem("conflict", "Source not found or revision changed")
            updated = {sid: p for sid, p in self.profiles.items() if sid != source_id}
            await self.store.async_save({"profiles": list(updated.values())})
            self.profiles = updated
            self.models.pop(source_id, None)
            self._rebuild_watch()
            self._notify()
            return {"source_id": source_id, "revision": current["revision"], "deleted": True}

    async def async_stop(self):
        self.active = False
        self._notify()
        for callback in (self._watch, self._timer):
            if callback:
                callback()
        self._watch = self._timer = None
        if self._task and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
        self._task = None
