"""YAML sensor platform. Poll the clock each minute, API at most every 30 min."""

from datetime import datetime, timedelta, timezone

import voluptuous as vol

from homeassistant.components.sensor import PLATFORM_SCHEMA, SensorEntity
from homeassistant.const import CONF_API_KEY, CONF_NAME
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from .api import PriceFeed
from .const import DOMAIN, SENSOR_UNIQUE_ID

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


async def async_setup_entry(hass, entry, async_add_entities):
    """Use the same sensor contract for UI configuration."""
    entity = RdnPricesSensor(entry.runtime_data, "rdn_prices")
    entity._attr_unique_id = SENSOR_UNIQUE_ID
    async_add_entities([entity], True)


class RdnPricesSensor(SensorEntity):
    """Current market price and two full delivery days for the card."""

    _attr_icon = "mdi:chart-bar"
    _attr_native_unit_of_measurement = "грн/кВт·год"
    _attr_available = True  # Preserve per-day diagnostics even if today's state is unknown.
    _unrecorded_attributes = frozenset({"today", "tomorrow"})

    def __init__(self, feed: PriceFeed, name: str) -> None:
        self._feed = feed
        self._attr_name = name

    @property
    def native_value(self):
        return self._feed.current_price(datetime.now(timezone.utc))

    @property
    def extra_state_attributes(self):
        return self._feed.attributes(datetime.now(timezone.utc))

    async def async_update(self) -> None:
        await self._feed.refresh(datetime.now(timezone.utc))
