"""Actual HA services, registry storage, entity updates and permission boundaries."""
import asyncio
from datetime import datetime, timezone
from unittest.mock import patch
from uuid import uuid4

import pytest
from homeassistant.core import Context, callback
from homeassistant.exceptions import Unauthorized, ServiceValidationError
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.setup import async_setup_component
from custom_components.rdn_tehnika.const import DOMAIN
from custom_components.rdn_tehnika.outages import OutageRegistry
from tests.test_setup import ha, fake_day


async def setup(hass):
    from custom_components.rdn_tehnika import api
    async def fetch(session,key,day):return fake_day(day,api)
    with patch.object(api,'fetch_day',side_effect=fetch):
        assert await async_setup_component(hass,'sensor',{'sensor':[{'platform':DOMAIN,'name':'rdn_prices'}]})
        await hass.async_block_till_done()
    return hass.data[DOMAIN]['outages']


def source(hass, suffix='a'):
    registry=er.async_get(hass)
    # A single device-like identity; all roles deliberately share the primary entity.
    entry=registry.async_get_or_create('sensor','alerts_energy_outages','schedule_'+suffix,suggested_object_id='schedule_'+suffix)
    today=datetime.now(timezone.utc).astimezone(__import__('zoneinfo').ZoneInfo('Europe/Kyiv')).date().isoformat()
    hass.states.async_set(entry.entity_id,'on',{'date':today,'queue':'4.1','schedule_status':'published','planned_periods':[],'possible_periods':[]})
    return {'source_id':str(uuid4()),'expected_revision':0,'schema_version':1,'label':'Елеватор '+suffix,
            'adapter':'alerts_energy_outages','timezone':'Europe/Kyiv','anchor_entity':entry.entity_id,'entities':{'today':entry.entity_id}}


async def call(hass,data,user=None,service='upsert_outage_source'):
    return await hass.services.async_call(DOMAIN,service,data,blocking=True,return_response=True,context=Context(user_id=user.id if user else None))


@pytest.mark.asyncio
async def test_durable_create_update_conflict_delete_and_capabilities(ha):
    registry=await setup(ha);payload=source(ha)
    result=await call(ha,payload)
    assert result['revision']==1
    await ha.async_block_till_done()
    profile=next(s for s in ha.states.async_all() if s.attributes.get('source_id')==payload['source_id'])
    assert profile.attributes['today']['status']=='no_outages'
    assert {'today','tomorrow'}<=ha.data['sensor'].get_entity(profile.entity_id)._unrecorded_attributes
    assert ha.states.get('sensor.rdn_outage_registry').attributes['protocol_versions']==[1]
    with pytest.raises(ServiceValidationError):await call(ha,payload)
    updated={**payload,'expected_revision':1,'label':'Нова назва'}
    assert (await call(ha,updated))['revision']==2
    loaded=OutageRegistry(ha);await loaded.async_load()
    assert loaded.profiles[payload['source_id']]['label']=='Нова назва'
    assert loaded.profiles[payload['source_id']]['revision']==2
    with pytest.raises(ServiceValidationError):await call(ha,{'source_id':payload['source_id'],'expected_revision':1},service='delete_outage_source')
    await call(ha,{'source_id':payload['source_id'],'expected_revision':2},service='delete_outage_source')
    await ha.async_block_till_done()
    assert not registry.profiles and ha.states.get(profile.entity_id) is None
    assert ha.states.get(payload['anchor_entity']) is not None


@pytest.mark.asyncio
async def test_nonadmin_cannot_write_and_failed_save_preserves_previous_profile(ha):
    registry=await setup(ha);payload=source(ha)
    await ha.auth.async_create_user('Owner')
    user=await ha.auth.async_create_user('Viewer',group_ids=['system-users'])
    with pytest.raises(Unauthorized):await call(ha,payload,user)
    assert not registry.profiles
    await call(ha,payload)
    with patch.object(registry.store,'async_save',side_effect=OSError('disk full')):
        with pytest.raises(OSError):await call(ha,{**payload,'expected_revision':1,'label':'Lost'})
    assert registry.profiles[payload['source_id']]['revision']==1
    assert registry.profiles[payload['source_id']]['label']==payload['label']


@pytest.mark.asyncio
async def test_concurrent_edits_one_wins_and_state_change_recomputes_without_card(ha):
    registry=await setup(ha);payload=source(ha);await call(ha,payload)
    results=await asyncio.gather(call(ha,{**payload,'expected_revision':1,'label':'First'}),call(ha,{**payload,'expected_revision':1,'label':'Second'}),return_exceptions=True)
    assert sum(isinstance(r,dict) for r in results)==1
    await ha.async_block_till_done()
    state=ha.states.get(payload['anchor_entity']);attributes=dict(state.attributes)
    attributes['planned_periods']=[{'start':'14:30','end':'16:00'}]
    ha.states.async_set(state.entity_id,'on',attributes)
    await ha.async_block_till_done()
    assert registry.models[payload['source_id']]['today']['intervals'][0]['start'].endswith('14:30:00+02:00')
    assert registry.profiles[payload['source_id']]['revision']==2


@pytest.mark.asyncio
async def test_invalid_role_and_other_integration_are_rejected_unavailable_is_preserved(ha):
    registry=await setup(ha);payload=source(ha)
    with pytest.raises(ServiceValidationError):await call(ha,{**payload,'adapter':'template'})
    with pytest.raises(ServiceValidationError):await call(ha,{**payload,'entities':{'today':'sensor.missing'},'anchor_entity':'sensor.missing'})
    with pytest.raises(ServiceValidationError):await call(ha,{**payload,'entities':{'today':payload['anchor_entity'],'planned_calendar':'calendar.other'}})
    ha.states.async_set(payload['anchor_entity'],'unavailable')
    await call(ha,payload);await ha.async_block_till_done()
    assert registry.models[payload['source_id']]['today']['reason']=='unavailable'


@pytest.mark.asyncio
async def test_actual_calendar_service_and_independent_day_errors(ha):
    registry=await setup(ha)
    entities=er.async_get(ha)
    cal=entities.async_get_or_create('calendar','dtek_monitor','cal',suggested_object_id='cal')
    stat=entities.async_get_or_create('sensor','dtek_monitor','status',suggested_object_id='status')
    ha.states.async_set(cal.entity_id,'off',{'queue':'2.2'})
    ha.states.async_set(stat.entity_id,'current',{'queue':'2.2'})
    calls=[]
    async def events(call):
        calls.append(dict(call.data))
        if len(calls)%2==0:raise ValueError('upstream failed')
        a=call.data['start_date_time'];b=call.data['end_date_time']
        return {cal.entity_id:{'events':[{'start':a,'end':b}]}}
    from homeassistant.core import SupportsResponse
    ha.services.async_register('calendar','get_events',events,supports_response=SupportsResponse.ONLY)
    payload={'source_id':str(uuid4()),'expected_revision':0,'schema_version':1,'label':'DTEK','adapter':'dtek_monitor','timezone':'Europe/Kyiv','anchor_entity':cal.entity_id,'entities':{'planned_calendar':cal.entity_id,'status_today':stat.entity_id}}
    await call(ha,payload);await ha.async_block_till_done()
    model=registry.models[payload['source_id']]
    assert model['today']['status']=='ok' and model['today']['intervals']
    assert model['tomorrow']['reason']=='calendar_read'
    assert calls[0]['entity_id']==cal.entity_id


@pytest.mark.asyncio
async def test_two_places_rebinding_and_reload_keep_stable_profile_ids(ha):
    registry=await setup(ha);a=source(ha,'a');b=source(ha,'b')
    await call(ha,a);await call(ha,b);await ha.async_block_till_done()
    replacement=source(ha,'replacement')
    await call(ha,{**replacement,'source_id':a['source_id'],'expected_revision':1})
    await ha.async_block_till_done()
    assert registry.profiles[a['source_id']]['anchor_entity']==replacement['anchor_entity']
    assert registry.profiles[b['source_id']]['anchor_entity']==b['anchor_entity']
    restored=OutageRegistry(ha);await restored.async_load()
    assert set(restored.profiles)=={a['source_id'],b['source_id']}
    assert restored.profiles[a['source_id']]['revision']==2


@pytest.mark.asyncio
async def test_data_updates_during_fetch_cannot_resurrect_deleted_or_old_binding(ha):
    registry=await setup(ha);payload=source(ha);await call(ha,payload);await ha.async_block_till_done()
    original=ha.async_add_executor_job;started=asyncio.Event();release=asyncio.Event()
    async def delayed(*args):
        if getattr(args[0],'__name__','')=='normalize_day':
            started.set();await release.wait()
        return await original(*args)
    with patch.object(ha,'async_add_executor_job',side_effect=delayed):
        task=asyncio.create_task(registry.async_refresh())
        await started.wait()
        await call(ha,{'source_id':payload['source_id'],'expected_revision':1},service='delete_outage_source')
        release.set();await task
    assert payload['source_id'] not in registry.models


@pytest.mark.asyncio
async def test_registry_is_ready_before_an_eager_entity_publish(ha):
    from custom_components.rdn_tehnika.sensor import _add_outage_entities, OutageRegistrySensor
    registry=OutageRegistry(ha);ha.data[DOMAIN]={'outages':registry}
    observed=[]
    def add(entities):
        observed.extend((entity.available,entity.native_value) for entity in entities if isinstance(entity,OutageRegistrySensor))
    try:
        _add_outage_entities(ha,add)
        assert observed==[(True,'ready')]
        assert registry.active
    finally:await registry.async_stop()


@pytest.mark.asyncio
async def test_nonpolling_registry_and_profile_follow_stop_start_without_rebinding(ha):
    from custom_components.rdn_tehnika.sensor import OutageProfileSensor
    registry=await setup(ha);payload=source(ha);await call(ha,payload)
    await ha.async_block_till_done()
    sensor=ha.data['sensor'].get_entity('sensor.rdn_outage_registry')
    assert sensor.should_poll is False
    profile=next(s for s in ha.states.async_all() if s.attributes.get('source_id')==payload['source_id'])
    await registry.async_stop()
    assert ha.states.get(sensor.entity_id).state=='unavailable'
    assert ha.states.get(profile.entity_id).state=='unavailable'
    registry.async_attach(registry._add,OutageProfileSensor)
    assert ha.states.get(sensor.entity_id).state=='ready'
    await ha.async_block_till_done()
    restored=ha.states.get(profile.entity_id)
    assert restored.state=='configured' and restored.attributes['source_id']==payload['source_id']
    assert restored.attributes['revision']==1 and restored.attributes['today']['status']=='no_outages'
