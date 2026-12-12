"""Admin-only profile operations; read models use ordinary HA entity updates."""
import voluptuous as vol
from homeassistant.core import SupportsResponse, callback
from homeassistant.helpers.service import async_register_admin_service
from .const import DOMAIN

BASE = {vol.Required("source_id"): str, vol.Required("expected_revision"): vol.All(int, vol.Range(min=0))}
UPSERT = vol.Schema({**BASE, vol.Required("schema_version"): int, vol.Required("label"): str,
                    vol.Required("adapter"): str, vol.Required("timezone"): str,
                    vol.Required("anchor_entity"): str, vol.Required("entities"): dict})
DELETE = vol.Schema(BASE)


@callback
def async_setup_services(hass):
    async def upsert(call):
        result = await hass.data[DOMAIN]["outages"].async_upsert(call.data)
        return result if call.return_response else None

    async def delete(call):
        result = await hass.data[DOMAIN]["outages"].async_delete(call.data)
        return result if call.return_response else None

    for name, handler, schema in (("upsert_outage_source", upsert, UPSERT), ("delete_outage_source", delete, DELETE)):
        async_register_admin_service(hass, DOMAIN, name, handler, schema=schema,
                                     supports_response=SupportsResponse.OPTIONAL)
