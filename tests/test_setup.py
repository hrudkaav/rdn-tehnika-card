"""Real HA flows, singleton sensors, resource migration and bundled HTTP delivery."""
import importlib
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch
import pytest
import aiohttp
import pytest_asyncio
from aiohttp.test_utils import TestClient, TestServer
from homeassistant.auth import auth_manager_from_config
from homeassistant.bootstrap import async_load_base_functionality
from homeassistant.config_entries import ConfigEntries
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.loader import async_setup as async_setup_loader
from homeassistant.setup import async_setup_component
from homeassistant.components.lovelace.const import LOVELACE_DATA
from homeassistant.components.lovelace.resources import ResourceYAMLCollection

@pytest_asyncio.fixture
async def ha(tmp_path):
    (tmp_path/'custom_components').symlink_to(Path(__file__).parents[1]/'custom_components',target_is_directory=True)
    hass=HomeAssistant(str(tmp_path))
    hass.config_entries=ConfigEntries(hass,{})
    async_setup_loader(hass)
    assert await async_load_base_functionality(hass)
    hass.auth=await auth_manager_from_config(hass,[],[])
    try:
        async with aiohttp.ClientSession() as session:
            with patch('custom_components.rdn_tehnika.async_get_clientsession', return_value=session), \
                 patch('custom_components.rdn_tehnika.config_flow.async_get_clientsession', return_value=session), \
                 patch('custom_components.rdn_tehnika.sensor.async_get_clientsession', return_value=session):
                yield hass
    finally:await hass.async_stop()

def fake_day(day,api):
    a,b=api.day_bounds(day);count=int((b-a).total_seconds()/3600)
    return api.normalize_day([{'trade_day':day.isoformat(),'trade_zone':api.TRADE_ZONE,'data':[{'period':i+1,'price':3780} for i in range(count)]}],day)

@pytest.mark.asyncio
async def test_confirm_creates_one_sensor_reuses_fetch_and_unloads_reloads(ha):
    api=importlib.import_module('custom_components.rdn_tehnika.api')
    async def successful(session,key,day):
        assert key is None
        return fake_day(day,api)
    with patch.object(api,'fetch_day',side_effect=successful) as fetch:
        form=await ha.config_entries.flow.async_init('rdn_tehnika',context={'source':'user'})
        assert form['type']==FlowResultType.FORM and form['step_id']=='user'
        assert fetch.call_count==0
        refused=await ha.config_entries.flow.async_configure(form['flow_id'],{'confirm':False})
        assert refused['errors']['confirm']=='confirmation_required' and not ha.config_entries.async_entries('rdn_tehnika')
        result=await ha.config_entries.flow.async_configure(form['flow_id'],{'confirm':True})
        assert result['type']==FlowResultType.CREATE_ENTRY
        await ha.async_block_till_done()
        state=ha.states.get('sensor.rdn_prices')
        assert state is not None and state.state=='3.78'
        assert state.attributes['integration']=='rdn_tehnika'
        assert state.attributes['source_method']=='public_xls'
        assert fetch.call_count==2  # confirmation results reused by the sensor
        assert len(ha.config_entries.async_entries('rdn_tehnika'))==1
        again=await ha.config_entries.flow.async_init('rdn_tehnika',context={'source':'user'})
        assert again['type']==FlowResultType.ABORT and again['reason'] in {'already_configured','single_instance_allowed'}
        assert fetch.call_count==2
        entry=result['result']
        # A leftover legacy YAML declaration cannot create a second sensor.
        sensor=importlib.import_module('custom_components.rdn_tehnika.sensor')
        from unittest.mock import Mock
        add=Mock();await sensor.async_setup_platform(ha,{'name':'duplicate'},add)
        add.assert_not_called()
        assert await ha.config_entries.async_unload(entry.entry_id)
        assert ha.states.get('sensor.rdn_prices').state == 'unavailable'
        assert await ha.config_entries.async_setup(entry.entry_id)
        await ha.async_block_till_done()
        assert ha.states.get('sensor.rdn_prices') is not None
        assert len([s for s in ha.states.async_all('sensor') if s.attributes.get('integration')=='rdn_tehnika' and not s.attributes.get('source_kind')])==1
        resources=ha.data[LOVELACE_DATA].resources.async_items()
        assert len([r for r in resources if r['url'].startswith('/rdn_tehnika/')])==1

@pytest.mark.asyncio
async def test_source_failure_does_not_create_entry_and_retry_works(ha):
    api=importlib.import_module('custom_components.rdn_tehnika.api')
    async def fail(session,key,day):return {'date':day.isoformat(),'status':'error','prices':[],'error':'fetch_error'}
    async def success(session,key,day):return fake_day(day,api)
    form=await ha.config_entries.flow.async_init('rdn_tehnika',context={'source':'user'})
    with patch.object(api,'fetch_day',side_effect=fail):
        result=await ha.config_entries.flow.async_configure(form['flow_id'],{'confirm':True})
        assert result['errors']['base']=='cannot_connect'
        assert not ha.config_entries.async_entries('rdn_tehnika')
        assert 'pending_feed' not in ha.data.get('rdn_tehnika',{})
    with patch.object(api,'fetch_day',side_effect=success):
        result=await ha.config_entries.flow.async_configure(form['flow_id'],{'confirm':True})
        assert result['type']==FlowResultType.CREATE_ENTRY
        await ha.async_block_till_done()
        assert ha.states.get('sensor.rdn_prices').state=='3.78'

@pytest.mark.asyncio
async def test_existing_yaml_aborts_new_flow_without_duplicate(ha):
    api=importlib.import_module('custom_components.rdn_tehnika.api')
    async def successful(session,key,day):return fake_day(day,api)
    with patch.object(api,'fetch_day',side_effect=successful) as fetch:
        assert await async_setup_component(ha,'sensor',{'sensor':[{'platform':'rdn_tehnika','name':'rdn_prices'}]})
        await ha.async_block_till_done()
        assert ha.states.get('sensor.rdn_prices') is not None
        result=await ha.config_entries.flow.async_init('rdn_tehnika',context={'source':'user'})
        assert result['type']==FlowResultType.ABORT and result['reason']=='already_configured_yaml'
        assert not ha.config_entries.async_entries('rdn_tehnika') and fetch.call_count==2

@pytest.mark.asyncio
async def test_card_resource_migration_is_idempotent_and_keeps_other_resources(ha):
    assert await async_setup_component(ha,'rdn_tehnika',{})
    frontend=importlib.import_module('custom_components.rdn_tehnika.frontend')
    const=importlib.import_module('custom_components.rdn_tehnika.const')
    resources=ha.data[LOVELACE_DATA].resources
    for existing in list(resources.async_items()):
        await resources.async_delete_item(existing['id'])
    old=await resources.async_create_item({'url':'/hacsfiles/rdn-tehnika-card/rdn-tehnika-card.js?old=1','res_type':'module'})
    other=await resources.async_create_item({'url':'/local/other-card.js','res_type':'module'})
    external=await resources.async_create_item({'url':'https://example.com/local/rdn-tehnika-card.js','res_type':'module'})
    malformed=await resources.async_create_item({'url':'https://[','res_type':'module'})
    before_foreign=[dict(other),dict(external),dict(malformed)]
    await frontend.async_register_card(ha);await frontend.async_register_card(ha)
    items=resources.async_items()
    assert len([r for r in items if r['url']==const.CARD_URL])==1
    assert all(r in items for r in before_foreign)
    assert old not in items
    assert any(r['id']==old['id'] and r['url']==const.CARD_URL for r in items)
    await frontend.async_remove_card_resource(ha)
    assert resources.async_items()==before_foreign

@pytest.mark.asyncio
async def test_bundled_card_served_without_copying_to_www(ha):
    assert await async_setup_component(ha,'rdn_tehnika',{})
    client=TestClient(TestServer(ha.http.app));await client.start_server()
    try:
        response=await client.get('/rdn_tehnika/rdn-tehnika-card.js')
        assert response.status==200
        data=await response.read()
        assert data==(Path(__file__).parents[1]/'rdn-tehnika-card.js').read_bytes()
        assert not Path(ha.config.path('www','rdn-tehnika-card.js')).exists()
    finally:await client.close()

@pytest.mark.asyncio
async def test_yaml_resource_mode_not_modified_and_instructions_are_shown(ha):
    assert await async_setup_component(ha,'rdn_tehnika',{})
    frontend=importlib.import_module('custom_components.rdn_tehnika.frontend')
    original=[{'url':'/local/other-card.js','type':'module'}]
    resources=ResourceYAMLCollection(original.copy());ha.data[LOVELACE_DATA].resources=resources
    await frontend.async_register_card(ha)
    assert resources.async_items()==original
    from homeassistant.components import persistent_notification
    assert 'rdn_tehnika_resource' in ha.data[persistent_notification.DOMAIN]
