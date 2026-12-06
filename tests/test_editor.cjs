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
 change(w,editor,'demo',false);assert.equal(last.demo,false);assert.equal(last.entity,'sensor.rdn_prices');
 assert.equal(editor.shadowRoot.querySelector('[data-key=entity]').disabled,false);dom.window.close();
});
test('layout and visibility affect the rendered card and title is plain text',()=>{
 const {dom,Card}=setup();const card=new Card();
 card.setConfig({...Card.getStubConfig(),layout:'compact',theme:'light',title:'<img src=x>',chart_height:125,show_stats:false,show_hours:false,show_details:false});
 const root=card.shadowRoot;assert.equal(root.querySelector('ha-card').dataset.layout,'compact');
 assert.equal(root.querySelector('ha-card').dataset.theme,'light');
 assert.equal(root.querySelector('ha-card').style.getPropertyValue('--rdn-chart-height'),'125px');
 assert.equal(root.querySelector('.title').textContent,'<img src=x>');assert.equal(root.querySelector('.title img'),null);
 for(const q of ['.stats','.axis','.details'])assert.equal(root.querySelector(q).hidden,true);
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
