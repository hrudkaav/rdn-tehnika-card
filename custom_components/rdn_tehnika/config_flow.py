"""A single confirmation creates a shared price sensor; no YAML or API key."""
from datetime import datetime, timezone
import voluptuous as vol
from homeassistant import config_entries
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from .api import PriceFeed
from .const import DOMAIN, TITLE, UNIQUE_ID


class RdnConfigFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle the official-website source, shared by all RDN cards."""
    VERSION = 1

    async def async_step_user(self, user_input=None):
        await self.async_set_unique_id(UNIQUE_ID)
        self._abort_if_unique_id_configured()
        if self.hass.data.get(DOMAIN, {}).get("yaml_active"):
            return self.async_abort(reason="already_configured_yaml")
        errors = {}
        if user_input is not None:
            if user_input.get("confirm") is not True:
                errors["confirm"] = "confirmation_required"
            else:
                feed = PriceFeed(async_get_clientsession(self.hass))
                now = datetime.now(timezone.utc)
                await feed.refresh(now)
                attrs = feed.attributes(now)
                if attrs["today"]["status"] == "ok" or attrs["tomorrow"]["status"] == "ok":
                    # Check again after the await, including legacy YAML startup.
                    self._abort_if_unique_id_configured()
                    if self.hass.data.get(DOMAIN, {}).get("yaml_active"):
                        return self.async_abort(reason="already_configured_yaml")
                    self.hass.data.setdefault(DOMAIN, {})["pending_feed"] = feed
                    return self.async_create_entry(title=TITLE, data={"source": "public_xls"})
                errors["base"] = "cannot_connect"
        return self.async_show_form(
            step_id="user", data_schema=vol.Schema({vol.Required("confirm", default=False): bool}), errors=errors,
        )
