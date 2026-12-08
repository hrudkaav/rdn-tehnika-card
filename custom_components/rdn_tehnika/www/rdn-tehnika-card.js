(() => {
const tag = 'rdn-tehnika-card';
const VERSION = '0.6.0-alpha.1';
const defaults = {theme:'auto', layout:'expanded', title:'РДН · ТЕХНіКА', show_stats:true, show_hours:true, show_details:true};
const quickKeys = ['theme','layout','chart_height','show_stats','show_hours','show_details','demo','entity'];
const appearanceKeys = ['theme','layout','chart_height','show_stats','show_hours','show_details'];
const newId = () => globalThis.crypto?.randomUUID?.() || 'rdn-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
function normalize(config) {
 const c={...defaults,...config};
 if(!['auto','dark','light'].includes(c.theme)) c.theme='auto';
 if(!['expanded','compact'].includes(c.layout)) c.layout='expanded';
 if(c.chart_height !== undefined && c.chart_height !== '') {
   const n=Number(c.chart_height); c.chart_height=Number.isFinite(n)?Math.max(80,Math.min(400,n)):undefined;
 } else delete c.chart_height;
 return c;
}

if (customElements.get(tag)) return;
const zone = 'Europe/Kyiv', hour = 3600000;
const dateFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit' });
const timeFmt = new Intl.DateTimeFormat('uk-UA', { timeZone: zone, hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
const offsetFmt = new Intl.DateTimeFormat('uk-UA', { timeZone: zone, timeZoneName:'shortOffset' });
const priceFmt = new Intl.NumberFormat('uk-UA', { minimumFractionDigits:2, maximumFractionDigits:3 });
const dayKey = ms => dateFmt.format(ms);
const shortDate = ms => {const day=dayKey(ms);return day.slice(8,10)+'.'+day.slice(5,7);};
// Fixed 1 UAH bands, independent of the day's minimum and maximum.
const priceBand = price => Math.max(1,Math.min(15,Math.floor(price)));
const priceColor = price => 'hsl('+((15-priceBand(price))*120/14).toFixed(2)+', 72%, 44%)';
const p = n => Number.isFinite(n) ? priceFmt.format(n) : '—';
const demo = [
 [7,6.5,6.05066,4.5,4.19899,4.979,7.35,8,12,14.8,14.8421,14.3,14.01,13.975,14.8,13.092,11.99,11.99,12.5,14.9,14,12.5,12.5,10.8],
 [6.8,6.2,5.7,5.2,5.05,5.4,6.6,8.3,10.2,11.9,12.7,13.4,12.2,11.1,11.3,12.9,13.2,14.6,14.8,14.7,13.2,11.9,10.3,8.8]
];
const base = Date.parse('2026-12-05T00:00:00+02:00');

const extraStyle = `
ha-card{--rdn-bg:var(--ha-card-background,var(--card-background-color,#fff));--rdn-text:var(--primary-text-color,#172e27);--rdn-muted:var(--secondary-text-color,#536a61);--rdn-stat:var(--secondary-background-color,#f1f6f3);--rdn-line:var(--divider-color,#dbe5de);background:var(--rdn-bg);color:var(--rdn-text)}
ha-card[data-theme=light]{--rdn-bg:#f8fcfa;--rdn-text:#17382d;--rdn-muted:#526c61;--rdn-stat:#eaf3ee;--rdn-line:#d3e1d9;color-scheme:light}
ha-card[data-theme=dark]{--rdn-bg:#18231f;--rdn-text:#e4f2eb;--rdn-muted:#a6bfb2;--rdn-stat:#24362d;--rdn-line:#3c5146;color-scheme:dark}
.status,.axis,.unit,.tab-date{color:var(--rdn-muted)}.stat{background:var(--rdn-stat)}
.chart{height:var(--rdn-chart-height,128px);background:repeating-linear-gradient(to top,transparent 0%,transparent calc(25% - 1px),var(--rdn-line) 25%)}
.tabs button{border-color:var(--rdn-line)}.zero{background:var(--rdn-muted)}.selected .fill{outline-color:var(--rdn-text)}
a{color:var(--primary-color,#32a88a)}.actions{display:flex;align-items:center;gap:8px}.settings-toggle{min-width:36px;min-height:36px;border-radius:10px;border:1px solid var(--rdn-line);background:var(--rdn-stat);color:var(--rdn-text);font:inherit;font-size:20px;font-weight:800;cursor:pointer}
.settings{margin:12px 0;padding:12px;border:1px solid var(--rdn-line);border-radius:12px;background:var(--rdn-stat)}.settings-note{font-size:12px;color:var(--rdn-muted)}.settings>button{padding:10px;min-height:40px;background:transparent;color:inherit;border:1px solid var(--rdn-line);border-radius:8px;cursor:pointer}
ha-card[data-layout=compact]{padding:8px 10px}.title{overflow-wrap:anywhere}ha-card[data-layout=compact] .title{font-size:16px}ha-card[data-layout=compact] .tabs{margin:6px 0}ha-card[data-layout=compact] .tabs button{min-height:32px;padding:3px 5px}ha-card[data-layout=compact] .stat{padding:4px 7px;min-height:42px}ha-card[data-layout=compact] .stat strong{font-size:17px}ha-card[data-layout=compact] .chart{margin-top:7px}ha-card[data-layout=compact] .axis{font-size:10px}
@media(max-width:350px){.header{gap:5px}.title{font-size:16px}.actions{gap:4px}.badge{padding:4px 6px}}
`;

const setupPath = '/config/integrations/dashboard/add?domain=rdn_tehnika';
const managePath = '/config/integrations/integration/rdn_tehnika';
const helpURL = 'https://github.com/hrudkaav/rdn-tehnika-card#встановлення';
const candidates = hass => Object.entries(hass?.states||{}).filter(([id,s])=>id.startsWith('sensor.') &&
  (s.attributes?.integration==='rdn_tehnika' || (s.attributes?.trade_zone==='10Y1001C--000182' && s.attributes?.source==='АТ «Оператор ринку»'))).map(([id])=>id).sort();
const resolveEntity = (config,hass) => {
  if(config?.entity && config.entity!=='auto')return config.entity;
  const found=candidates(hass);return found.length===1 ? found[0] : undefined;
};
class SourceControl extends HTMLElement {
 constructor(){super();this.attachShadow({mode:'open'});this._installed=null;}
 set hass(hass){
   this._hass=hass;this.draw();
   if(!this._checked && typeof hass?.callApi==='function'){
     this._checked=true;
     Promise.resolve().then(()=>hass.callApi('GET','config/config_entries/flow_handlers')).then(handlers=>{
       this._installed=Array.isArray(handlers) ? handlers.some(h=>h==='rdn_tehnika'||h?.domain==='rdn_tehnika') : null;this.draw();
     }).catch(()=>{this._installed=null;this.draw();});
   }
 }
 setConfig(config){this._config=config;this.draw();}
 draw(){
   if(!this._config)return;
   const found=candidates(this._hass), selected=resolveEntity(this._config,this._hass);
   const state=this._hass?.states?.[selected];
   const admin=this._hass?.user?.is_admin!==false;
   const installed=Boolean(this._hass?.config?.components?.includes('rdn_tehnika')) || this._installed;
   const signature=JSON.stringify([found,selected,!!state,state?.state,state?.attributes?.today?.status,state?.attributes?.tomorrow?.status,this._config.demo,installed,admin]);
   if(signature===this._signature)return;this._signature=signature;
   const root=this.shadowRoot;
   root.innerHTML=`<style>:host{display:block;color:inherit;font:inherit}.source{margin:12px 0;padding:12px;border:1px solid var(--rdn-line,var(--divider-color,#aaa));border-radius:10px}.heading{font-weight:700;font-size:14px}p{font-size:13px;line-height:1.45;margin:8px 0;color:var(--rdn-muted,var(--secondary-text-color,#526c61))}a,button,select{box-sizing:border-box;font:inherit;font-size:13px;min-height:40px;padding:9px;border:1px solid var(--rdn-line,var(--divider-color,#aaa));border-radius:8px;color:inherit;background:transparent;text-decoration:none;cursor:pointer}.actions{display:flex;flex-wrap:wrap;gap:6px}select{width:100%;margin:8px 0}a:focus-visible,button:focus-visible{outline:2px solid var(--primary-color,#168366)}</style><section class="source"><div class="heading">Джерело цін</div><p class="message" role="status"></p><div class="choice"></div><div class="actions"></div></section>`;
   const message=root.querySelector('.message'),actions=root.querySelector('.actions');
   const link=(label,url,connect=false)=>{const a=document.createElement('a');a.textContent=label;a.href=url;if(connect)a.addEventListener('click',()=>this.useSource('auto'));actions.append(a);};
   if(state){
     const hasPrices=['today','tomorrow'].some(day=>state.attributes?.[day]?.status==='ok');
     message.textContent=(hasPrices?'Підключено':'Сенсор підключений; ціни поки недоступні')+' · '+selected+(this._config.demo===true?' · зараз показано демо':'');
     if(this._config.demo===true){const b=document.createElement('button');b.type='button';b.textContent='Показувати реальні ціни';b.addEventListener('click',()=>this.useSource(selected));actions.append(b);}
     if(admin)link('Відкрити інтеграцію',managePath);
   } else if(found.length===1){
     message.textContent='Знайдено наявний сенсор РДН · '+found[0];
     const b=document.createElement('button');b.type='button';b.textContent='Використати наявний сенсор';b.addEventListener('click',()=>this.useSource(found[0]));actions.append(b);
   } else if(found.length>1){
     message.textContent='Знайдено кілька сенсорів РДН. Оберіть потрібний.';
     const select=document.createElement('select');select.setAttribute('aria-label','Сенсор РДН');
     const empty=document.createElement('option');empty.value='';empty.textContent='Обрати сенсор';select.append(empty);
     for(const id of found){const o=document.createElement('option');o.value=id;o.textContent=id;select.append(o);}
     select.addEventListener('change',()=>{if(select.value)this.useSource(select.value);});root.querySelector('.choice').append(select);
   } else {
     message.textContent=admin ? installed===false ? 'Спочатку встановіть цей репозиторій через HACS як «Інтеграція». Оновлення самої картки не встановлює сенсор.' : installed===true ? 'Підключіть офіційні ціни РДН. Майстер HA створить один сенсор без API-ключа.' : 'Відкрийте майстер HA. Якщо інтеграцію ще не встановлено, спершу встановіть її через HACS за інструкцією.' : 'Для підключення сенсора зверніться до адміністратора Home Assistant.';
     if(admin && installed!==false)link('Підключити реальні ціни',setupPath,true);
     if(admin && this._hass?.config?.components?.includes('rdn_tehnika'))link('Відкрити інтеграцію',managePath);
     link('Як установити',helpURL);
   }
 }
 useSource(entity){this.dispatchEvent(new CustomEvent('use-source',{detail:{entity},bubbles:true,composed:true}));}
}

class Editor extends HTMLElement {
 constructor(){ super();this.attachShadow({mode:'open'}); }
 setConfig(config){this._config={...config};this.draw();}
 set hass(hass){this._hass=hass;this.updateSensors();const source=this.shadowRoot.querySelector('rdn-tehnika-source');if(source)source.hass=hass;}
 updateSensors(){
   const list=this.shadowRoot.querySelector('datalist');if(!list)return;
   list.replaceChildren();const automatic=document.createElement('option');automatic.value='auto';automatic.label='Автоматично';list.append(automatic);
   for(const id of Object.keys(this._hass?.states||{}).filter(id=>id.startsWith('sensor.')).sort()) {
     const option=document.createElement('option');option.value=id;list.append(option);
   }
 }
 draw(){
   if(!this._config)return;
   const c=normalize(this._config), root=this.shadowRoot;
   root.innerHTML=`<style>:host{display:block;color:inherit;font:inherit}.fields{display:grid;gap:12px}label{display:grid;gap:5px;font-size:14px}input,select{box-sizing:border-box;min-width:0;width:100%;min-height:42px;padding:8px;border:1px solid var(--rdn-line,var(--divider-color,#aaa));border-radius:8px;background:var(--rdn-bg,var(--card-background-color,#fff));color:inherit;font:inherit}label.check{display:flex;align-items:center;min-height:38px;gap:10px}input[type=checkbox]{width:22px;min-height:22px;margin:0;accent-color:#168366}.hint{font-size:12px;color:var(--rdn-muted,var(--secondary-text-color));margin:0}</style><div class="fields"></div>`;
   const fields=root.querySelector('.fields');
   const add=(key,title,type,options)=>{
     const label=document.createElement('label');const text=document.createElement('span');text.textContent=title;
     const input=document.createElement(type==='select'?'select':'input');input.dataset.key=key;
     if(type==='select') for(const [value,name] of options){const opt=document.createElement('option');opt.value=value;opt.textContent=name;input.append(opt);}
     else input.type=type;
     if(type==='checkbox'){label.className='check';input.checked=c[key]!==false;label.append(input,text);}
     else {input.value=c[key]??'';label.append(text,input);}
     if(key==='chart_height'){input.min=80;input.max=400;input.step=1;input.placeholder='Автоматично';}
     if(key==='entity'){input.setAttribute('list','rdn-sensors');input.placeholder='auto';input.disabled=c.demo===true;}
     input.addEventListener('change',()=>{
       if(type==='number' && !input.checkValidity()) {input.reportValidity();return;}
       const next={...this._config};
       if(type==='checkbox')next[key]=input.checked;
       else if(type==='number'){if(input.value==='')delete next[key];else next[key]=Number(input.value);}
       else next[key]=input.value;
       if(key==='demo' && !next.demo && !next.entity)next.entity='auto';
       if(!next.card_id)next.card_id=newId();
       this._config=next;
       this.dispatchEvent(new CustomEvent('config-changed',{detail:{config:next},bubbles:true,composed:true}));
       if(key==='demo')this.draw();
     });
     fields.append(label);
   };
   add('theme','Тема','select',[['auto','Авто · тема Home Assistant'],['dark','Темна'],['light','Світла']]);
   add('layout','Режим відображення','select',[['expanded','Розширений'],['compact','Компактний']]);
   if(!this.appearanceOnly)add('title','Заголовок','text');
   add('chart_height','Висота графіка, px (80–400)','number');
   add('show_stats','Показувати Зараз / Мін. / Макс.','checkbox');
   add('show_hours','Показувати підписи годин','checkbox');
   add('show_details','Показувати подробиці години','checkbox');
   if(!this.appearanceOnly){
     add('demo','Демонстраційні дані','checkbox');
     // Demo defaults to false for an existing sensor configuration.
     root.querySelector('[data-key=demo]').checked=this._config.demo===true;
     add('entity','Сенсор цін','text');
     const list=document.createElement('datalist');list.id='rdn-sensors';fields.append(list);this.updateSensors();
     const source=document.createElement('rdn-tehnika-source');source.setConfig(this._config);source.hass=this._hass;
     source.addEventListener('use-source',e=>{
       e.stopPropagation();this._config={...this._config,entity:e.detail.entity,demo:false,card_id:this._config.card_id||newId()};
       this.dispatchEvent(new CustomEvent('config-changed',{detail:{config:this._config},bubbles:true,composed:true}));this.draw();
     });fields.append(source);
   }
 }
}

class Card extends HTMLElement {
 constructor() {
   super();
   this.tab = 0;
   this.selection = null;
   const root = this.attachShadow({mode:'open'});
   root.innerHTML = `<style>
:host{display:block}
ha-card{display:block;padding:12px;font:inherit}
.header{display:flex;align-items:center;justify-content:space-between;gap:8px}
.header>div:first-child{min-width:0}.title{font-size:18px;font-weight:750}
.badge{padding:4px 7px;border-radius:20px;background:#f4df9e;color:#3e310b;font-size:10px;font-weight:700}
.tabs{display:flex;margin:9px 0 8px;gap:6px}
.tabs button{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:3px 7px;flex:1;min-width:0;min-height:36px;border:1px solid var(--rdn-line);background:transparent;color:inherit;border-radius:10px;padding:5px 7px;font:inherit;font-size:14px;cursor:pointer}
.tab-date{font-size:11px;font-weight:500}
.tabs button[aria-pressed=true]{background:#d5eee3;color:#163c2d;border-color:transparent;font-weight:700}
.tabs button[aria-pressed=true] .tab-date{color:#315e4d}
.stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.stat{box-sizing:border-box;min-width:0;min-height:48px;padding:5px 8px;border:0;border-radius:9px;color:inherit;font:inherit;text-align:left;display:flex;flex-direction:column;justify-content:center}
.current-stat{cursor:pointer;touch-action:manipulation}.unit{font-size:11px;line-height:1.25;overflow-wrap:anywhere}
.stat strong{display:block;font-size:clamp(15px,4vw,19px);line-height:1.3;font-variant-numeric:tabular-nums}
.chart{position:relative;margin-top:10px}
.zero{position:absolute;left:0;right:0;height:1px;pointer-events:none}
.bars{height:100%;display:grid;position:relative;gap:clamp(2px,.55vw,4px)}
.bar{padding:0;position:relative;min-width:0;border:0;border-radius:4px;background:transparent;cursor:pointer;color:inherit;touch-action:manipulation}
.bar:focus-visible,.tabs button:focus-visible,.current-stat:focus-visible,.settings-toggle:focus-visible{outline:2px solid var(--primary-color,#218466);outline-offset:2px;z-index:3}
.fill{position:absolute;left:0;right:0;border-radius:4px 4px 1px 1px;background:var(--rdn-price-color);pointer-events:none}
.active .fill{z-index:1;box-shadow:0 0 4px 1px var(--rdn-price-color),0 0 10px 3px var(--rdn-price-color)}
.selected .fill{z-index:2;outline:2px solid var(--rdn-text);outline-offset:-2px}
.axis{display:flex;justify-content:space-between;margin:5px 0;font-size:11px}
.details{min-height:18px;font-size:12px;line-height:1.4;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.status{min-height:48px;padding:12px 3px;font-size:12px}
.market-source{font-size:12px;line-height:1.5;color:var(--rdn-muted)}
[hidden]{display:none!important}
${extraStyle}
</style>
<ha-card>
 <div class="header"><div><div class="title">РДН · ТЕХНіКА</div></div><div class="actions"><span class="badge" hidden>ДЕМО</span><button class="settings-toggle" type="button" aria-label="Налаштування ТЕХНіКА" aria-expanded="false">Т</button></div></div>
 <section class="settings" aria-label="Налаштування вигляду" hidden></section>
 <div class="tabs" aria-label="День графіка"><button type="button"><span>Сьогодні</span><span class="tab-date"></span></button><button type="button"><span>Завтра</span><span class="tab-date"></span></button></div>
 <div class="stats"><button class="stat current-stat" type="button"><span class="unit">Зараз</span><strong></strong></button><div class="stat min-stat"><span class="unit">Мін.</span><strong></strong></div><div class="stat max-stat"><span class="unit">Макс.</span><strong></strong></div></div>
 <div class="status" role="status" hidden></div>
 <rdn-tehnika-source class="source-onboarding" hidden></rdn-tehnika-source>
 <div class="graph" hidden><div class="chart" aria-label="Погодинні ціни"><div class="zero"></div><div class="bars"></div></div><div class="axis"></div><div class="details" aria-live="polite"></div></div>
</ha-card>`;
   this.$ = s => root.querySelector(s);
   this.$('.settings-toggle').addEventListener('click',()=>this.toggleSettings());
   this.$('.current-stat').addEventListener('click',()=>{this.selection=null;this.tab=0;this.render();});
   this.$('.source-onboarding').addEventListener('use-source',e=>{e.stopPropagation();this.useSource(e.detail.entity);});
   this.tabs = Array.from(root.querySelectorAll('.tabs button'));
   this.tabs.forEach((b,i) => b.addEventListener('click', () => {
     this.tab=i; this.selection=null; this.render();
   }));
 }
 static getStubConfig(hass){ return {...defaults, demo:!resolveEntity({entity:'auto'},hass), entity:'auto', card_id:newId()}; }
 static getConfigElement(){ return document.createElement(tag+'-editor'); }
 setConfig(config) {
   if (config.demo !== true && (config.entity!==undefined && config.entity!=='auto' && (typeof config.entity !== 'string' || !/^sensor\.[a-z0-9_]+$/.test(config.entity)))) {
     throw new Error('Вкажіть entity: sensor.… або demo: true.');
   }
   this.savedConfig={...config};
   this.config=normalize(config);
   this.storageKey=config.card_id ? 'rdn-tehnika:'+config.card_id : null;
   try {
     const saved=JSON.parse(localStorage.getItem(this.storageKey)||'null');
     if(this.storageKey && saved?.base===JSON.stringify(config)) this.config=normalize({...config,...saved.appearance});
   } catch {}
   this.state=this.ha?.states?.[resolveEntity(this.config,this.ha)]; this.selection=null; this.closeSettings(); this.render();
 }
 getCardSize(){ return this.config?.layout==='compact'?3:5; }
 getGridOptions(){ return {columns:12,min_columns:6,rows:'auto'}; }
 set hass(hass) {
   const prev=this.state; this.ha=hass;
   this.state=hass.states?.[resolveEntity(this.config,hass)];
   for(const source of this.shadowRoot.querySelectorAll('rdn-tehnika-source'))source.hass=hass;
   if(this.config?.theme==='auto' || this.state !== prev) this.render();
 }
 connectedCallback(){ this.render(); this.resizer=new ResizeObserver(()=>this.render()); this.resizer.observe(this); this.timer=setInterval(() => this.render(), 30000); }
 disconnectedCallback(){ clearInterval(this.timer); this.resizer?.disconnect(); }
 closeSettings() {
   if(!this.$) return;
   this.$('.settings').hidden=true;
   this.$('.settings-toggle').setAttribute('aria-expanded','false');
 }
 toggleSettings() {
   const panel=this.$('.settings');
   if(!panel.hidden) {this.closeSettings(); return;}
   panel.replaceChildren();
   const form=document.createElement(tag+'-editor');
   form.appearanceOnly=true;
   form.setConfig(this.config);
   form.hass=this.ha;
   form.addEventListener('config-changed',e=>{
     e.stopPropagation();
     const appearance=Object.fromEntries(appearanceKeys.filter(k=>e.detail.config[k]!==undefined).map(k=>[k,e.detail.config[k]]));
     const next={...this.config};for(const key of appearanceKeys){if(key in appearance)next[key]=appearance[key];else delete next[key];}this.config=normalize(next);
     this.render();
     const stored=this.persistQuick();
     note.textContent=stored ? 'Вигляд збережено для цієї картки в цьому браузері. Спільні налаштування — у редакторі картки HA.' : 'Попередній перегляд. Для збереження скористайтеся редактором картки HA.';
   });
   const note=document.createElement('p');note.className='settings-note';
   note.textContent=this.storageKey ? 'Швидкий вигляд для цього браузера. Для всіх пристроїв змінюйте налаштування в редакторі HA.' : 'Для збереження швидкого вигляду спершу збережіть картку через візуальний редактор HA.';
   const reset=document.createElement('button');reset.type='button';reset.textContent='Скинути швидкі налаштування';
   reset.addEventListener('click',()=>{
     try {if(this.storageKey) localStorage.removeItem(this.storageKey);} catch {}
     this.config=normalize(this.savedConfig);this.render();this.closeSettings();
   });
   const source=document.createElement('rdn-tehnika-source');source.setConfig(this.config);source.hass=this.ha;
   source.addEventListener('use-source',e=>{e.stopPropagation();this.useSource(e.detail.entity);});
   const market=document.createElement('p');market.className='market-source';
   market.innerHTML='Ціни РДН, грн/кВт·год · не тариф постачальника.<br>Джерело: <a href="https://www.oree.com.ua/" target="_blank" rel="noopener noreferrer">АТ «Оператор ринку»</a>';
   panel.append(form,source,market,note,reset);panel.hidden=false;
   this.$('.settings-toggle').setAttribute('aria-expanded','true');
 }
 persistQuick() {
   try {
     if(!this.storageKey)return false;
     const appearance=Object.fromEntries(quickKeys.filter(k=>this.config[k]!==undefined).map(k=>[k,this.config[k]]));
     localStorage.setItem(this.storageKey,JSON.stringify({base:JSON.stringify(this.savedConfig),appearance}));return true;
   } catch {return false;}
 }
 useSource(entity) {
   this.config=normalize({...this.config,entity,demo:false});
   const stored=this.persistQuick();
   this.state=this.ha?.states?.[resolveEntity(this.config,this.ha)];this.render();
   const note=this.$('.settings-note');
   if(note)note.textContent=stored ? 'Реальні ціни вибрані в цьому браузері. Для всіх пристроїв збережіть джерело в редакторі HA.' : 'Джерело вибране для перегляду. Для збереження вимкніть деморежим у редакторі HA.';
 }
 read(now) {
   const today=dayKey(now), next=new Date(today+'T12:00:00Z');
   next.setUTCDate(next.getUTCDate()+1);
   const day=this.tab ? next.toISOString().slice(0,10) : today;
   if(this.config.demo === true) {
     const start=base+this.tab*24*hour;
     return { date:start, rows:demo[this.tab].map((price,i)=>({price,start:start+i*hour,end:start+(i+1)*hour})) };
   }
   const date=Date.parse(day+'T12:00:00Z');
   // 'unknown' is a missing current price; tomorrow may still contain valid data.
   if(!this.state || this.state.state === 'unavailable') return {date,msg:'Джерело цін недоступне.'};
   const a=this.state.attributes?.[this.tab ? 'tomorrow' : 'today'];
   if (!a || a.date !== day) return {date,msg:'Немає актуальних цін на цей день.'};
   if (a.status === 'not_published') return {date,msg:'Ціни на цей день ще не опубліковані.'};
   if (a.status !== 'ok' || !Array.isArray(a.prices)) return {date,msg:'Не вдалося отримати ціни на цей день.'};
   const stamp = v => typeof v==='string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(v) ? Date.parse(v) : NaN;
   const rows=a.prices.map(r=>({start:stamp(r?.start),end:stamp(r?.end),price:r?.price})).sort((x,y)=>x.start-y.start);
   if (![23,24,25].includes(rows.length) || rows.some((r,i)=>!Number.isFinite(r.start)||!Number.isFinite(r.price)||r.end-r.start!==hour||dayKey(r.start)!==day||(i>0&&rows[i-1].end!==r.start)) || timeFmt.format(rows[0].start)!=='00:00' || timeFmt.format(rows.at(-1).end)!=='00:00' || dayKey(rows.at(-1).end)===day) {
     return {date,msg:'Погодинний ряд неповний або некоректний.'};
   }
   return {date,rows};
 }
 interval(row, rows) {
   const t=timeFmt.format(row.start);
   const duplicate=rows.some(r=>r!==row && timeFmt.format(r.start)===t);
   if (duplicate || timeFmt.format(row.end)<=t && timeFmt.format(row.end)!=='00:00') {
     const offset = ms => offsetFmt.formatToParts(ms).find(part=>part.type==='timeZoneName')?.value || '';
     return t+' ('+offset(row.start)+') – '+timeFmt.format(row.end)+' ('+offset(row.end)+')';
   }
   return t+'–'+(timeFmt.format(row.end)==='00:00' ? '24:00' : timeFmt.format(row.end));
 }
 render(realNow=Date.now()) {
   if (!this.config) return;
   const c=this.config;
   const surface=this.$('ha-card');
   surface.dataset.theme=c.theme; surface.dataset.layout=c.layout;
   surface.style.setProperty('--rdn-chart-height',(c.chart_height || (c.layout==='compact'?88:128))+'px');
   this.$('.title').textContent=c.title??defaults.title;
   this.$('.stats').hidden=c.show_stats===false;
   this.$('.axis').hidden=c.show_hours===false;
   this.$('.details').hidden=c.show_details===false;
   const testing=this.config.demo===true, now=testing ? base+11.4*hour : realNow;
   const {rows,msg}=this.read(now);
   this.$('.badge').hidden=!testing;
   const onboarding=this.$('.source-onboarding');onboarding.hidden=testing||!!this.state;onboarding.setConfig(this.config);onboarding.hass=this.ha;
   const quickSource=this.$('.settings rdn-tehnika-source');if(quickSource){quickSource.setConfig(this.config);quickSource.hass=this.ha;}
   const today=new Date(dayKey(now)+'T12:00:00Z');
   this.tabs.forEach((b,i)=>{
     const date=new Date(today);date.setUTCDate(date.getUTCDate()+i);
     b.querySelector('.tab-date').textContent=shortDate(date);
     b.setAttribute('aria-pressed',String(i===this.tab));
   });
   this.$('.status').hidden=!msg; this.$('.status').textContent=msg||'';
   this.$('.graph').hidden=!rows;
   const active=rows?.findIndex(r=>r.start<=now&&now<r.end)??-1;
   const nums=rows?.map(r=>r.price)||[];
   const min=nums.length?Math.min(...nums):NaN, max=nums.length?Math.max(...nums):NaN;
   const selected=rows?.find(r=>r.start===this.selection);
   if(!selected)this.selection=null;
   const chosen=selected||rows?.[active];
   const current=this.$('.current-stat');
   current.querySelector('.unit').textContent=selected?this.interval(selected,rows):this.tab?'Обери годину':'Зараз';
   current.querySelector('strong').textContent=p(chosen?.price);
   current.setAttribute('aria-label',(chosen?this.interval(chosen,rows)+': '+p(chosen.price)+' грн/кВт·год. ':'')+'Повернутися до поточної години');
   current.title='Повернутися до поточної години';
   this.$('.min-stat strong').textContent=p(min);
   this.$('.max-stat strong').textContent=p(max);
   if (!rows) {this.$('.bars').replaceChildren();this.$('.details').textContent='';this.key=null;return;}
   const low=Math.min(0,min),high=Math.max(0,max), range=high-low||1;
   this.$('.zero').style.bottom=(100*(0-low)/range)+'%';
   const bars=this.$('.bars');
   bars.style.gridTemplateColumns='repeat('+rows.length+', minmax(0,1fr))';
   const key=JSON.stringify([rows,active, this.selection]);
   if(key!==this.key) {
     this.key=key; bars.replaceChildren();
     rows.forEach((r,i)=>{
       const b=document.createElement('button'); b.type='button';
       b.className='bar'+(i===active?' active':'')+(r.start===this.selection?' selected':'');
       b.dataset.priceBand=String(priceBand(r.price));
       b.style.setProperty('--rdn-price-color',priceColor(r.price));
       if(i===active)b.setAttribute('aria-current','time');
       b.title=this.interval(r,rows)+': '+p(r.price)+' грн/кВт·год';
       b.setAttribute('aria-label',b.title);
       b.setAttribute('aria-pressed',String(r.start===this.selection));
       const fill=document.createElement('span');fill.className='fill';
       fill.style.bottom=(100*(Math.min(0,r.price)-low)/range)+'%';
       fill.style.height=(100*Math.abs(r.price)/range)+'%';fill.style.minHeight='2px';
       b.append(fill); bars.append(b);
       b.addEventListener('click',()=>{ this.selection=r.start; this.render(); bars.children[i]?.focus({preventScroll:true}); });
     });
   }
   this.$('.axis').innerHTML=rows.length===24 ? '<span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>' : '<span>00:00</span><span>'+rows.length+(rows.length===25?' годин':' години')+'</span><span>24:00</span>';
   const detail=chosen?this.interval(chosen,rows)+' · '+p(chosen.price)+' грн/кВт·год':'Натисни на стовпчик, щоб побачити ціну.';
   if(this.$('.details').textContent!==detail)this.$('.details').textContent=detail;
 }
}
customElements.define('rdn-tehnika-source',SourceControl);
customElements.define(tag+'-editor',Editor);
customElements.define(tag,Card);
window.customCards=window.customCards||[];
window.customCards.push({type:tag,name:'РДН · ТЕХНіКА',preview:true,documentationURL:'https://github.com/hrudkaav/rdn-tehnika-card',description:'Погодинний графік цін РДН, без керування обладнанням.'});
})();
