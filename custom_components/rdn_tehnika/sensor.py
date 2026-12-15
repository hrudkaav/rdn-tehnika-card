"""YAML sensor platform. Poll the clock each minute, API at most every 30 min."""

from datetime import datetime, timedelta, timezone

import voluptuous as vol

from homeassistant.components.sensor import PLATFORM_SCHEMA, SensorEntity
from homeassistant.const import CONF_API_KEY, CONF_NAME
from homeassistant.core import callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import PriceFeed
from .const import DOMAIN, SENSOR_UNIQUE_ID
from .statistics import async_get_price_statistics

SCAN_INTERVAL = timedelta(minutes=1)
PLATFORM_SCHEMA = PLATFORM_SCHEMA.extend({
    vol.Optional(CONF_API_KEY): cv.string,
    vol.Optional(CONF_NAME, default="rdn_prices"): cv.string,
})


async def async_setup_platform(hass, config, async_add_entities, discovery_info=None):
    """Default to public XLS; keep any legacy API key in server memory only."""
    if hass.config_entries.async_entries(DOMAIN):
        return  # An existing UI setup owns the shared sensor; do not duplicate YAML.
    hass.data.setdefault(DOMAIN, {})["yaml_active"] = True
    feed = PriceFeed(async_get_clientsession(hass), config.get(CONF_API_KEY))
    async_add_entities([RdnPricesSensor(feed, config[CONF_NAME])], True)
    _add_outage_entities(hass, async_add_entities)


async def async_setup_entry(hass, entry, async_add_entities):
    """Use the same sensor contract for UI configuration."""
    entity = RdnPricesSensor(entry.runtime_data, "rdn_prices")
    entity._attr_unique_id = SENSOR_UNIQUE_ID
    async_add_entities([entity], True)
    _add_outage_entities(hass, async_add_entities)


def _add_outage_entities(hass, async_add_entities):
    registry = hass.data[DOMAIN]["outages"]
    if registry.active:
        return
    # An eager platform may publish entities inside async_add_entities. Set the
    # registry ready first; its non-polling sensor must never be stuck at startup.
    registry.async_attach(async_add_entities, OutageProfileSensor)
    async_add_entities([OutageRegistrySensor(registry), *[OutageProfileSensor(registry, sid) for sid in registry.profiles]])


class OutageRegistrySensor(SensorEntity):
    """Capability advertisement; no external requests and no price-sensor marker."""

    _attr_should_poll = False
    _attr_name = "rdn_outage_registry"
    _attr_unique_id = "rdn_tehnika_outage_registry"
    _attr_icon = "mdi:link-variant"

    def __init__(self, registry):
        self.registry = registry

    @property
    def available(self):
        return self.registry.active

    @property
    def native_value(self):
        return "ready"

    @property
    def extra_state_attributes(self):
        return {"integration": DOMAIN, "source_kind": "tehnika_outage_registry", "protocol_versions": [1]}

    async def async_added_to_hass(self):
        self.registry.listeners.add(self._changed)
        self.async_on_remove(lambda: self.registry.listeners.discard(self._changed))

    @callback
    def _changed(self):
        self.async_write_ha_state()


class OutageProfileSensor(SensorEntity):
    """Stable shared source identity, bindings and two unrecorded daily models."""

    _attr_should_poll = False
    _attr_icon = "mdi:transmission-tower-off"
    _unrecorded_attributes = frozenset({"today", "tomorrow"})

    def __init__(self, registry, source_id):
        self.registry = registry
        self.source_id = source_id
        self._attr_unique_id = "rdn_tehnika_outage_" + source_id
        self._attr_name = "rdn_outage_" + source_id.replace("-", "")[:12]

    @property
    def available(self):
        return self.registry.active and self.source_id in self.registry.profiles

    @property
    def native_value(self):
        return "configured" if self.source_id in self.registry.profiles else "unavailable"

    @property
    def extra_state_attributes(self):
        return self.registry.profile_attributes(self.source_id) if self.source_id in self.registry.profiles else {}

    async def async_added_to_hass(self):
        self.registry.listeners.add(self._changed)
        self.async_on_remove(lambda: self.registry.listeners.discard(self._changed))

    @callback
    def _changed(self):
        if self.source_id not in self.registry.profiles:
            entities = er.async_get(self.hass)
            if entities.async_get(self.entity_id):
                entities.async_remove(self.entity_id)
            else:
                self.hass.async_create_task(self.async_remove())
        else:
            self.async_write_ha_state()


class RdnPricesSensor(SensorEntity):
    """Current market price and two full delivery days for the card."""

    _attr_icon = "mdi:chart-bar"
    _attr_native_unit_of_measurement = "грн/кВт·год"
    _attr_available = True  # Preserve per-day diagnostics even if today's state is unknown.
    _unrecorded_attributes = frozenset({"today", "tomorrow"})

    def __init__(self, feed: PriceFeed, name: str) -> None:
        self._feed = feed
        self._attr_name = name
        self._statistics = None

    async def async_added_to_hass(self):
        self._statistics = async_get_price_statistics(self.hass, async_get_clientsession(self.hass))
        self._statistics.async_attach(self)
        self._statistics.async_update_day(self._feed.attributes(datetime.now(timezone.utc))["today"])

    async def async_will_remove_from_hass(self):
        if self._statistics is not None:
            await self._statistics.async_release(self)
            self._statistics = None

    @property
    def native_value(self):
        return self._feed.current_price(datetime.now(timezone.utc))

    @property
    def extra_state_attributes(self):
        return self._feed.attributes(datetime.now(timezone.utc))

    async def async_update(self) -> None:
        now = datetime.now(timezone.utc)
        await self._feed.refresh(now)
        if self._statistics is not None:
            self._statistics.async_update_day(self._feed.attributes(now)["today"])
