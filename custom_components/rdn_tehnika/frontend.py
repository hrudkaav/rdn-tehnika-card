"""Serve the bundled card and manage only this project's Lovelace resource."""
from pathlib import Path
from urllib.parse import urlsplit

from homeassistant.components import persistent_notification
from homeassistant.components.http import StaticPathConfig
from homeassistant.components.lovelace.const import LOVELACE_DATA
from homeassistant.components.lovelace.resources import ResourceStorageCollection

from .const import CARD_PATH, CARD_URL, DOMAIN

OWN_PATHS = frozenset({
    CARD_PATH,
    "/local/rdn-tehnika-card.js",
    "/hacsfiles/rdn-tehnika-card/rdn-tehnika-card.js",
    "/local/community/rdn-tehnika-card/rdn-tehnika-card.js",
})


def is_own_resource(url: str) -> bool:
    """Never rewrite external URLs or another project's resources."""
    try:
        parts = urlsplit(url)
    except ValueError:
        return False
    return not parts.scheme and not parts.netloc and parts.path in OWN_PATHS


async def async_register_card(hass) -> None:
    """Idempotent after setup/reload; preserve dashboard/card configurations."""
    state = hass.data.setdefault(DOMAIN, {})
    if not state.get("static_registered"):
        await hass.http.async_register_static_paths([
            StaticPathConfig(CARD_PATH, str(Path(__file__).parent / "www" / "rdn-tehnika-card.js"), False),
        ])
        state["static_registered"] = True
    if "resource_lock" not in state:
        import asyncio
        state["resource_lock"] = asyncio.Lock()
    async with state["resource_lock"]:
        lovelace = hass.data.get(LOVELACE_DATA)
        resources = lovelace.resources if lovelace else None
        if not isinstance(resources, ResourceStorageCollection):
            # Advanced YAML resources are owned by the user; never edit their files.
            persistent_notification.async_create(
                hass,
                f"Сенсор РДН підключено. Ресурси панелі керуються через YAML. "
                f"Додайте ресурс `{CARD_URL}` із типом `module` у свій список ресурсів. "
                "Саму картку видаляти не потрібно.",
                title="РДН · ТЕХНіКА — ресурс картки",
                notification_id=f"{DOMAIN}_resource",
            )
            return
        await resources.async_get_info()  # Public method also loads stored items.
        matches = [item for item in resources.async_items() if is_own_resource(item["url"])]
        if matches:
            first, *duplicates = matches
            if first["url"] != CARD_URL or first["type"] != "module":
                await resources.async_update_item(first["id"], {"url": CARD_URL, "res_type": "module"})
            for item in duplicates:
                await resources.async_delete_item(item["id"])
        else:
            await resources.async_create_item({"url": CARD_URL, "res_type": "module"})
        persistent_notification.async_dismiss(hass, f"{DOMAIN}_resource")
        state["resource_registered"] = True


async def async_remove_card_resource(hass) -> None:
    """Remove only the managed resource when the last UI entry is unloaded."""
    state = hass.data.get(DOMAIN, {})
    if state.get("yaml_active"):
        return
    lovelace = hass.data.get(LOVELACE_DATA)
    resources = lovelace.resources if lovelace else None
    if isinstance(resources, ResourceStorageCollection):
        await resources.async_get_info()
        for item in list(resources.async_items()):
            if is_own_resource(item["url"]) and urlsplit(item["url"]).path == CARD_PATH:
                await resources.async_delete_item(item["id"])
    state.pop("resource_registered", None)
