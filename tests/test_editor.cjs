const {JSDOM}=require('jsdom');
const fs=require('node:fs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
function setup(){
 const dom=new JSDOM('<!doctype html><html><body></body></html>',{url:'https://ha.example.test',runScripts:'outside-only'});
 const w=dom.window;w.ResizeObserver=class{observe(){}disconnect(){}};
 w.eval(fs.readFileSync('rdn-tehnika-card.js','utf8'));
 return {w,dom,Card:w.customElements.get('rdn-tehnika-card')};
}
function change(w,editor,key,value){
 const input=editor.shadowRoot.querySelector(`[data-key="${key}"]`);
 if(input.type==='checkbox')input.checked=value;else input.value=value;
 input.dispatchEvent(new w.Event('change'));
}
test('picker uses a valid demo and independent IDs; editor starts with theme',()=>{
 const {w,dom,Card}=setup();
 const config=Card.getStubConfig();assert.equal(config.demo,true);assert.notEqual(config.card_id,Card.getStubConfig().card_id);
 const card=new Card();card.setConfig(config);assert.equal(card.config.theme,'auto');
 assert.equal(w.customCards[0].preview,true);
 const editor=Card.getConfigElement();editor.setConfig(config);
 assert.equal(editor.shadowRoot.querySelector('[data-key]').dataset.key,'theme');dom.window.close();
});
test('editor emits complete configurations, migrates old card, preserves unknown options',()=>{
 const {w,dom,Card}=setup();const editor=Card.getConfigElement();
 editor.setConfig({type:'custom:rdn-tehnika-card',demo:true,custom_option:'keep'});
 let last;editor.addEventListener('config-changed',e=>{last=e.detail.config;assert.equal(e.bubbles,true);assert.equal(e.composed,true);});
 change(w,editor,'theme','dark');assert.equal(last.theme,'dark');assert.equal(last.custom_option,'keep');assert.ok(last.card_id);
 change(w,editor,'demo',false);assert.equal(last.demo,false);assert.equal(last.entity,'auto');
 assert.equal(editor.shadowRoot.querySelector('[data-key=entity]').disabled,false);dom.window.close();
});
test('layout and visibility affect both days; legacy title stays safe and invisible',()=>{
 const {dom,Card}=setup();const card=new Card();
 card.setConfig({...Card.getStubConfig(),layout:'compact',theme:'light',title:'<img src=x>',chart_height:125,show_stats:false,show_hours:false,show_details:false});
 const root=card.shadowRoot;assert.equal(root.querySelector('ha-card').dataset.layout,'compact');
 assert.equal(root.querySelector('ha-card').dataset.theme,'light');
 assert.equal(root.querySelector('ha-card').style.getPropertyValue('--rdn-chart-height'),'125px');
 assert.equal(root.querySelector('.title'),null);assert.equal(root.querySelector('ha-card').getAttribute('aria-label'),'<img src=x>');assert.equal(root.querySelector('img[src=x]'),null);
 for(const q of ['.range','.axis'])for(const el of root.querySelectorAll(q))assert.equal(el.hidden,true);
 assert.equal(root.querySelector('.details'),null);
 assert.equal(card.getCardSize(),3);dom.window.close();
});
test('quick menu persists only this card, resets, and yields to HA config changes',()=>{
 const {w,dom,Card}=setup();const config={...Card.getStubConfig(),type:'custom:rdn-tehnika-card'};
 const card=new Card();card.setConfig(config);card.toggleSettings();
 change(w,card.shadowRoot.querySelector('rdn-tehnika-card-editor'),'theme','dark');assert.equal(card.config.theme,'dark');
 const reloaded=new Card();reloaded.setConfig(config);assert.equal(reloaded.config.theme,'dark');
 const other=new Card();other.setConfig({...config,card_id:'other'});assert.equal(other.config.theme,'auto');
 reloaded.setConfig({...config,title:'Changed'});assert.equal(reloaded.config.theme,'auto');
 card.shadowRoot.querySelector('.settings>button').click();assert.equal(card.config.theme,'auto');
 reloaded.setConfig(config);assert.equal(reloaded.config.theme,'auto');dom.window.close();
});
test('legacy quick menu and blocked storage still work without false saved claims',()=>{
 const {w,dom,Card}=setup();const card=new Card();card.setConfig({demo:true});card.toggleSettings();
 change(w,card.shadowRoot.querySelector('rdn-tehnika-card-editor'),'layout','compact');
 assert.match(card.shadowRoot.querySelector('.settings-note').textContent,/Попередній перегляд/);
 card.setConfig({...Card.getStubConfig()});
 Object.defineProperty(w,'localStorage',{get(){throw Error('blocked')}});
 card.toggleSettings();change(w,card.shadowRoot.querySelector('rdn-tehnika-card-editor'),'theme','light');
 assert.equal(card.config.theme,'light');assert.match(card.shadowRoot.querySelector('.settings-note').textContent,/Попередній перегляд/);dom.window.close();
});
const priceState=(value='3.78')=>({state:value,attributes:{integration:'rdn_tehnika',today:{date:'2026-12-06',status:'ok',prices:[]}}});
test('new cards bind automatically to a renamed RDN sensor and ignore unrelated sensors',()=>{
 const {w,dom,Card}=setup();const hass={states:{'sensor.renamed_rdn':priceState(),'sensor.rdn_prices':{state:'5',attributes:{}}}};
 const config=Card.getStubConfig(hass);assert.equal(config.demo,false);assert.equal(config.entity,'auto');
 const card=new Card();card.setConfig(config);card.hass=hass;assert.equal(card.state,hass.states['sensor.renamed_rdn']);
 card.hass={states:{'sensor.renamed_again':priceState('7')}};assert.equal(card.state.state,'7');
 card.hass={states:{'sensor.rdn_prices':{state:'5',attributes:{}}}};assert.equal(card.state,undefined);
 assert.equal(card.shadowRoot.querySelector('.source-onboarding').hidden,false);dom.window.close();
});
test('source editor emits a saved live/automatic configuration without touching other options',()=>{
 const {w,dom,Card}=setup();const editor=Card.getConfigElement();editor.setConfig({demo:true,title:'Keep',theme:'dark'});
 editor.hass={states:{'sensor.price':priceState()}};
 let emitted;editor.addEventListener('config-changed',e=>emitted=e.detail.config);
 const source=editor.shadowRoot.querySelector('rdn-tehnika-source');source.shadowRoot.querySelector('button').click();
 assert.equal(emitted.demo,false);assert.equal(emitted.entity,'sensor.price');assert.equal(emitted.title,'Keep');assert.equal(emitted.theme,'dark');dom.window.close();
});
test('quick source selection survives reload for this card and never leaks to another card',()=>{
 const {dom,Card}=setup();const config=Card.getStubConfig();const hass={states:{'sensor.live':priceState()}};
 const card=new Card();card.setConfig(config);card.hass=hass;card.toggleSettings();
 const source=card.shadowRoot.querySelector('.settings rdn-tehnika-source');source.shadowRoot.querySelector('button').click();
 assert.equal(card.config.demo,false);assert.equal(card.config.entity,'sensor.live');
 const reload=new Card();reload.setConfig(config);reload.hass=hass;assert.equal(reload.config.demo,false);assert.equal(reload.state,hass.states['sensor.live']);
 const other=new Card();other.setConfig({...config,card_id:'other'});assert.equal(other.config.demo,true);dom.window.close();
});
test('backend installation detection explains the HACS type change; non-admin cannot start setup',async()=>{
 const {w,dom}=setup();const Control=w.customElements.get('rdn-tehnika-source');const source=new Control();source.setConfig({entity:'auto'});
 let calls=0;source.hass={states:{},user:{is_admin:true},callApi:async(method,path)=>{calls++;assert.equal(method,'GET');assert.equal(path,'config/config_entries/flow_handlers');return ['other'];}};
 await new Promise(r=>setTimeout(r,0));
 assert.match(source.shadowRoot.querySelector('.message').textContent,/Інтеграція/);
 assert.ok(!source.shadowRoot.querySelector('a[href*="dashboard/add"]'));
 source.hass={states:{},user:{is_admin:false}};
 assert.match(source.shadowRoot.querySelector('.message').textContent,/адміністратора/);
 assert.ok(!source.shadowRoot.querySelector('a[href*="dashboard/add"]'));assert.equal(calls,1);dom.window.close();
});
test('installed backend opens the standard local HA flow; multiple sensors require a choice',async()=>{
 const {w,dom,Card}=setup();const source=new (w.customElements.get('rdn-tehnika-source'))();source.setConfig({entity:'auto'});
 source.hass={states:{},callApi:async()=>['rdn_tehnika']};await new Promise(r=>setTimeout(r,0));
 assert.equal(source.shadowRoot.querySelector('a').getAttribute('href'),'/config/integrations/dashboard/add?domain=rdn_tehnika');
 const hass={states:{'sensor.one':priceState(),'sensor.two':priceState()}};
 const card=new Card();card.setConfig({entity:'auto'});card.hass=hass;assert.equal(card.state,undefined);
 source.hass=hass;assert.ok(source.shadowRoot.querySelector('select'));
 let picked;source.addEventListener('use-source',e=>picked=e.detail.entity);
 const select=source.shadowRoot.querySelector('select');select.value='sensor.two';select.dispatchEvent(new w.Event('change'));assert.equal(picked,'sensor.two');dom.window.close();
});
test('a missing old explicit entity offers the existing renamed sensor instead of creating another',()=>{
 const {w,dom}=setup();const source=new (w.customElements.get('rdn-tehnika-source'))();source.setConfig({entity:'sensor.old_name'});
 source.hass={states:{'sensor.new_name':priceState()}};
 assert.match(source.shadowRoot.querySelector('.message').textContent,/наявний/);
 assert.ok(!source.shadowRoot.querySelector('a[href*="dashboard/add"]'));
 let selected;source.addEventListener('use-source',e=>selected=e.detail.entity);source.shadowRoot.querySelector('button').click();assert.equal(selected,'sensor.new_name');dom.window.close();
});
