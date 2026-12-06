"""Run against real HA 2026.12.0; external HTTP is mocked, not live-tested."""

from datetime import datetime, timedelta, timezone
import importlib
from pathlib import Path
from unittest.mock import patch

import pytest
import aiohttp

from homeassistant.auth import auth_manager_from_config
from homeassistant.config_entries import ConfigEntries
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.core import HomeAssistant
from homeassistant.loader import async_setup as async_setup_loader
from homeassistant.setup import async_setup_component


@pytest.mark.asyncio
@pytest.mark.parametrize("with_key", [False, True])
async def test_yaml_sensor_loads_and_keeps_days_independent(tmp_path, with_key):
    root = Path(__file__).parents[1]
    (tmp_path / "custom_components").symlink_to(root / "custom_components", target_is_directory=True)
    hass = HomeAssistant(str(tmp_path))
    hass.config_entries = ConfigEntries(hass, {})
    async_setup_loader(hass)
    assert await async_load_base_functionality(hass)
    hass.auth = await auth_manager_from_config(hass, [], [])
    await hass.config.async_set_time_zone("America/New_York")
    sensor = importlib.import_module("custom_components.rdn_tehnika.sensor")
    api = importlib.import_module("custom_components.rdn_tehnika.api")
    today = datetime.now(timezone.utc).astimezone(api.KYIV).date()

    async def fake_fetch(session, key, day):
        assert key == ("TEST_ONLY_KEY" if with_key else None)
        if day == today:
            return {"date": day.isoformat(), "status": "error", "prices": [], "error": "fetch_error"}
        start, end = api.day_bounds(day)
        count = int((end - start).total_seconds() / 3600)
        return api.normalize_day([{"trade_zone": api.TRADE_ZONE, "trade_day": day.isoformat(),
                                  "data": [{"period": i + 1, "price": 3780} for i in range(count)]}], day)

    try:
        async with aiohttp.ClientSession() as session:
            with patch.object(api, "fetch_day", side_effect=fake_fetch) as fetch, \
                 patch.object(sensor, "async_get_clientsession", return_value=session):
                assert await async_setup_component(hass, "sensor", {"sensor": [{
                    "platform": "rdn_tehnika", "name": "rdn_prices",
                    **({"api_key": "TEST_ONLY_KEY"} if with_key else {}),
                }]})
                await hass.async_block_till_done()
                state = hass.states.get("sensor.rdn_prices")
                assert state is not None
                assert state.state == "unknown"
                assert state.attributes["today"]["status"] == "error"
                assert state.attributes["tomorrow"]["status"] == "ok"
                assert state.attributes["tomorrow"]["date"] == (today + timedelta(days=1)).isoformat()
                assert state.attributes["timezone"] == "Europe/Kyiv"
                assert state.attributes["source_method"] == ("api" if with_key else "public_xls")
                assert "TEST_ONLY_KEY" not in str(state.attributes)
                assert not hass.services.has_service("rdn_tehnika", "set_price")
                assert fetch.call_count == 2
                # Verify the numeric entity properties using the real HA base class.
                feed = api.PriceFeed(None, "TEST_ONLY_KEY")
                start, end = api.day_bounds(today)
                count = int((end - start).total_seconds() / 3600)
                feed._days[today.isoformat()] = api.normalize_day([{
                    "trade_zone": api.TRADE_ZONE, "trade_day": today.isoformat(),
                    "data": [{"period": i + 1, "price": 3780} for i in range(count)],
                }], today)
                entity = sensor.RdnPricesSensor(feed, "test_price")
                assert entity.native_value == 3.78
                assert entity.native_unit_of_measurement == "грн/кВт·год"
                assert entity.available
                assert {"today", "tomorrow"}.issubset(entity._unrecorded_attributes)
                real_entity = hass.data["sensor"].get_entity("sensor.rdn_prices")
                real_entity._feed._days[today.isoformat()] = feed.day(today)
                await real_entity.async_update_ha_state()
                assert hass.states.get("sensor.rdn_prices").state == "3.78"
    finally:
        await hass.async_stop()
