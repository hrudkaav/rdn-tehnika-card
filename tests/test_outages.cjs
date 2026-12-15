const {JSDOM}=require('jsdom');
const fs=require('node:fs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const script=fs.readFileSync('rdn-tehnika-card.js','utf8');
const hour=3600000,clock=Date.parse('2026-12-12T12:30:00+02:00');
function priceDay(date){const start=Date.parse(date+'T00:00:00+02:00'),iso=x=>new Date(x).toISOString().replace('.000Z','Z');return {date,status:'ok',prices:Array.from({length:24},(_,i)=>({price:10,start:iso(start+i*hour),end:iso(start+(i+1)*hour)}))};}
function model(date,intervals=[],unknown=[]){return {date,status:'ok',quality:'confirmed',intervals,unknown_intervals:unknown,reference_intervals:[]};}
const planned=(date,start,end,kind='planned')=>({start:date+'T'+start+':00+02:00',end:date+'T'+end+':00+02:00',kind});
function setup(config={}){
 const dom=new JSDOM('<!doctype html><body></body>',{url:'http://ha.local',runScripts:'outside-only'});
 const w=dom.window,RealDate=w.Date;w.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}};
 w.ResizeObserver=class{observe(){}disconnect(){}};w.eval(script);
 const card=new (w.customElements.get('rdn-tehnika-card'))();card.setConfig({theme:'light',entity:'auto',outage_source_id:'source-a',...config});
 const attrs={integration:'rdn_tehnika',source_kind:'tehnika_outage_source',schema_version:1,source_id:'source-a',label:'Елеватор',revision:1,today:model('2026-12-12',[planned('2026-12-12','14:30','15:00')]),tomorrow:model('2026-12-13',[planned('2026-12-13','19:00','20:00')])};
 const states={'sensor.price':{state:'10',attributes:{integration:'rdn_tehnika',today:priceDay('2026-12-12'),tomorrow:priceDay('2026-12-13')}},'sensor.registry':{state:'ready',attributes:{integration:'rdn_tehnika',source_kind:'tehnika_outage_registry',protocol_versions:[1]}},'sensor.renamed_profile':{state:'configured',attributes:attrs}};
 const bind=()=>{card.hass={states};};bind();return {dom,w,card,states,attrs,bind,root:card.shadowRoot};
}
test('half-hour overlay occupies half width, preserves price height and active outline',()=>{
 const {dom,root}=setup();const bar=root.querySelectorAll('.day-today .bar')[14],fill=bar.querySelector('.fill'),overlay=fill.querySelector('.outage-planned');
 assert.equal(overlay.style.left,'50%');assert.equal(overlay.style.width,'50%');assert.equal(fill.style.height,'100%');assert.equal(bar.dataset.priceBand,'10');
 assert.match(bar.title,/Планове відключення 14:30–15:00/);assert.equal(root.querySelector('.active').getAttribute('aria-current'),'time');
 assert.match(root.querySelector('style').textContent,/\.active \.fill\{[^}]*outline:2px solid/);dom.window.close();
});
test('profile changes repaint fixed-light card without price update and keep hour selection',()=>{
 const {dom,root,attrs,bind}=setup();root.querySelectorAll('.day-today .bar')[4].click();
 attrs.today=model('2026-12-12',[planned('2026-12-12','12:00','13:00')]);attrs.revision=2;bind();
 assert.equal(root.querySelectorAll('.day-today .bar')[14].querySelector('.outage-planned'),null);
 assert.ok(root.querySelectorAll('.day-today .bar')[12].querySelector('.outage-planned'));
 assert.match(root.querySelector('.reading').textContent,/04:00/);dom.window.close();
});
test('tomorrow preview and expanded graph use the same source',()=>{
 const {dom,root}=setup();assert.ok(root.querySelector('.tomorrow-strip').children[19].querySelector('.outage-planned'));
 root.querySelector('.tomorrow-strip').click();assert.ok(root.querySelectorAll('.day-tomorrow .bar')[19].querySelector('.outage-planned'));dom.window.close();
});
test('planned beats possible, unknown stays distinct and emergency ignores references',()=>{
 const {dom,attrs,root,bind}=setup();attrs.today=model('2026-12-12',[planned('2026-12-12','14:00','15:00','possible'),planned('2026-12-12','14:30','15:00')],[{start:'2026-12-12T16:00:00+02:00',end:'2026-12-12T17:00:00+02:00',reason:'source_unknown'}]);attrs.today.quality='partial';bind();
 const spans=root.querySelectorAll('.day-today .bar')[14].querySelectorAll('.outage-overlay');assert.equal(spans.length,2);assert.match(spans[0].className,/possible/);assert.match(spans[1].className,/planned/);
 assert.ok(root.querySelectorAll('.day-today .bar')[16].querySelector('.outage-unknown'));
 attrs.today={...attrs.today,status:'emergency',reference_intervals:attrs.today.intervals};bind();assert.equal(root.querySelectorAll('.day-today .outage-overlay').length,0);assert.match(root.querySelector('.bar').title,/Аварійні/);dom.window.close();
});
test('missing, stale or malformed source never hides prices or infers clear coverage',()=>{
 const {dom,attrs,states,bind,root}=setup();
 for(const change of [()=>{attrs.today.date='2026-12-11';},()=>{attrs.today=model('2026-12-12',[{start:'bad',end:'bad',kind:'planned'}]);},()=>{delete states['sensor.renamed_profile'];}]){
  change();bind();assert.equal(root.querySelectorAll('.day-today .bar').length,24);assert.equal(root.querySelectorAll('.day-today .outage-overlay').length,0);assert.match(root.querySelector('.bar').title,/Немає даних відключень/);
 }dom.window.close();
});
test('unlinked card stays unchanged and profile sensors never become price candidates',()=>{
 const {dom,root,card,states}=setup({outage_source_id:''});assert.equal(root.querySelectorAll('.day-today .bar').length,24);assert.equal(root.querySelectorAll('.outage-overlay').length,0);assert.doesNotMatch(root.querySelector('.bar').title,/відключ/);
 card.toggleSettings();const source=root.querySelector('rdn-tehnika-source');assert.match(source.shadowRoot.textContent,/sensor.price/);assert.doesNotMatch(source.shadowRoot.textContent,/Знайдено кілька/);dom.window.close();
});
test('HA editor saves source UUID without calling services or creating a profile',()=>{
 const {dom,w,states}=setup();const editor=new (w.customElements.get('rdn-tehnika-card-editor'))();editor.setConfig({entity:'auto'});
 let writes=0,config;editor.hass={states,callService:()=>writes++};editor.addEventListener('config-changed',e=>{config=e.detail.config;});
 const control=editor.shadowRoot.querySelector('rdn-tehnika-outages'),select=control.shadowRoot.querySelector('select');select.value='source-a';select.dispatchEvent(new w.Event('change',{bubbles:true}));
 assert.equal(config.outage_source_id,'source-a');assert.ok(config.card_id);assert.equal(writes,0);dom.window.close();
});
test('live v1 profile renders with absent or unavailable capability registry and failed tomorrow',()=>{
 for(const mode of ['unavailable','unknown','absent','different-version','malformed-versions']){
  const {dom,states,attrs,bind,card,root}=setup();
  if(mode==='absent')delete states['sensor.registry'];
  else if(mode==='different-version')states['sensor.registry'].attributes.protocol_versions=[2];
  else if(mode==='malformed-versions')states['sensor.registry'].attributes.protocol_versions={};
  else states['sensor.registry'].state=mode;
  attrs.tomorrow={...attrs.tomorrow,status:'no_data',reason:'invalid',intervals:[]};bind();
  assert.ok(root.querySelectorAll('.day-today .bar')[14].querySelector('.outage-planned'),mode);
  assert.equal(root.querySelectorAll('.day-today .bar').length,24);
  card.toggleSettings();const control=root.querySelector('rdn-tehnika-outages');
  assert.match(control.shadowRoot.querySelector('p').textContent,/Спільне джерело: Елеватор/);
  assert.doesNotMatch(control.shadowRoot.querySelector('p').textContent,/установіть або оновіть/);
  attrs.tomorrow={...attrs.tomorrow,status:'not_published',reason:'unpublished'};bind();
  assert.match(control.shadowRoot.querySelector('p').textContent,/Графік ще не опубліковано/);
  assert.ok(root.querySelectorAll('.day-today .bar')[14].querySelector('.outage-planned'));
  assert.equal(root.querySelectorAll('.tomorrow-strip .outage-overlay').length,0);dom.window.close();
 }
});
test('incompatible, unavailable or restored profiles never become a valid overlay',()=>{
 for(const mutate of [s=>s.state='unavailable',s=>s.state='unknown',s=>s.attributes.restored=true,s=>s.attributes.schema_version=2,s=>s.attributes.integration='other']){
  const {dom,states,root,bind}=setup();mutate(states['sensor.renamed_profile']);bind();
  assert.equal(root.querySelectorAll('.day-today .outage-overlay').length,0);
  assert.equal(root.querySelectorAll('.day-today .bar').length,24);
  assert.match(root.querySelector('.day-today .bar').title,/Немає даних відключень/);dom.window.close();
 }
});
test('malformed interval rows and wrong-day intervals preserve the price graph',()=>{
 for(const bad of [null,[],{start:'2026-12-11T14:00:00+02:00',end:'2026-12-11T15:00:00+02:00',kind:'planned'}]){
  const {dom,attrs,root,bind}=setup();attrs.today.intervals=[bad];assert.doesNotThrow(bind);
  assert.equal(root.querySelectorAll('.day-today .bar').length,24);
  assert.equal(root.querySelectorAll('.day-today .outage-overlay').length,0);
  assert.match(root.querySelector('.day-today .bar').title,/Немає даних відключень/);dom.window.close();
 }
});
