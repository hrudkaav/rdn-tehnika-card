"""РДН · ТЕХНіКА: UI setup, compatible YAML sensors and a bundled card."""
from homeassistant.const import Platform
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from .api import PriceFeed
from .const import DOMAIN
from .frontend import async_register_card, async_remove_card_resource


async def async_setup(hass, config):
    """Also register the card for existing YAML installations."""
    hass.data.setdefault(DOMAIN, {})
    await async_register_card(hass)
    return True


async def async_setup_entry(hass, entry):
    """Reuse the onboarding fetch, so confirmation does not double site requests."""
    state = hass.data.setdefault(DOMAIN, {})
    entry.runtime_data = state.pop("pending_feed", None) or PriceFeed(async_get_clientsession(hass))
    await async_register_card(hass)
    await hass.config_entries.async_forward_entry_setups(entry, [Platform.SENSOR])
    return True


async def async_unload_entry(hass, entry):
    """Unload sensor/platform cleanly and leave dashboard definitions intact."""
    unloaded = await hass.config_entries.async_unload_platforms(entry, [Platform.SENSOR])
    if unloaded:
        await async_remove_card_resource(hass)
    return unloaded
