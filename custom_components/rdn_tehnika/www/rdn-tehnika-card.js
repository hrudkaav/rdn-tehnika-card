(() => {
const tag = 'rdn-tehnika-card';
const VERSION = '0.10.0-alpha.1';
const defaults = {theme:'auto', layout:'expanded', show_stats:true, show_hours:true};
const quickKeys = ['theme','layout','chart_height','show_stats','show_hours','demo','entity','outage_source_id'];
const appearanceKeys = ['theme','layout','chart_height','show_stats','show_hours'];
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
const priceGradient = 'linear-gradient(90deg,'+Array.from({length:15},(_,i)=>priceColor(i+1)).join(',')+')';
const BRAND_ICON = 'data:image/webp;base64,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';
const p = n => Number.isFinite(n) ? priceFmt.format(n) : '—';
const demo = [
 [7,6.5,6.05066,4.5,4.19899,4.979,7.35,8,12,14.8,14.8421,14.3,14.01,13.975,14.8,13.092,11.99,11.99,12.5,14.9,14,12.5,12.5,10.8],
 [6.8,6.2,5.7,5.2,5.05,5.4,6.6,8.3,10.2,11.9,12.7,13.4,12.2,11.1,11.3,12.9,13.2,14.6,14.8,14.7,13.2,11.9,10.3,8.8]
];
const base = Date.parse('2026-12-05T00:00:00+02:00');

const extraStyle = `
ha-card{--rdn-bg:var(--ha-card-background,var(--card-background-color,#fff));--rdn-text:var(--primary-text-color,#182c23);--rdn-muted:var(--secondary-text-color,#57675e);--rdn-stat:var(--secondary-background-color,#eef2ee);--rdn-line:var(--divider-color,#d2dad3);background:var(--rdn-bg);color:var(--rdn-text)}
ha-card[data-theme=light]{--rdn-bg:#f7f9f7;--rdn-text:#1a3025;--rdn-muted:#586b5e;--rdn-stat:#edf1ec;--rdn-line:#cdd7cf;color-scheme:light}
ha-card[data-theme=dark]{--rdn-bg:#1c1f1d;--rdn-text:#edf4ee;--rdn-muted:#a3afa6;--rdn-stat:#282c29;--rdn-line:#3d423f;color-scheme:dark}
a{color:var(--primary-color,#37a781)}
.settings{margin:8px 0;padding:10px;border:1px solid var(--rdn-line);border-radius:12px;background:var(--rdn-stat)}
.settings-note,.market-source{font-size:12px;line-height:1.5;color:var(--rdn-muted)}
.settings>button{padding:8px;min-height:36px;background:transparent;color:inherit;border:1px solid var(--rdn-line);border-radius:8px;cursor:pointer}
ha-card[data-layout=compact]{padding:7px 10px}
ha-card[data-layout=compact] .chart{margin-top:5px}
ha-card[data-layout=compact] .axis{font-size:10px;margin:3px 0}
ha-card[data-layout=compact] .range{min-height:20px}
`;

const setupPath = '/config/integrations/dashboard/add?domain=rdn_tehnika';
const managePath = '/config/integrations/integration/rdn_tehnika';
const helpURL = 'https://github.com/hrudkaav/rdn-tehnika-card#встановлення';
const candidates = hass => Object.entries(hass?.states||{}).filter(([id,s])=>id.startsWith('sensor.') &&
  ((s.attributes?.integration==='rdn_tehnika' && !s.attributes?.source_kind) || (s.attributes?.trade_zone==='10Y1001C--000182' && s.attributes?.source==='АТ «Оператор ринку»'))).map(([id])=>id).sort();
const outageProfiles = hass => Object.values(hass?.states||{}).filter(s=>s.state==='configured' && s.attributes?.restored!==true && s.attributes?.integration==='rdn_tehnika' && s.attributes?.source_kind==='tehnika_outage_source' && s.attributes?.schema_version===1);
const outageProtocol = hass => Object.values(hass?.states||{}).some(s=>s.state==='ready' && s.attributes?.restored!==true && s.attributes?.integration==='rdn_tehnika' && s.attributes?.source_kind==='tehnika_outage_registry' && Array.isArray(s.attributes?.protocol_versions) && s.attributes.protocol_versions.includes(1));
const outageLabels={ok:'Графік доступний',no_outages:'Відключень не заплановано',not_published:'Графік ще не опубліковано',unpublished:'Графік ще не опубліковано',waiting_for_schedule:'Очікуємо графік',emergency:'Аварійні обмеження',no_data:'Немає даних відключень',error:'Помилка даних відключень',loading:'Завантаження графіка',unavailable:'Джерело тимчасово недоступне',stale:'Графік іншої дати',invalid:'Некоректний графік',missing_entity:'Сутність графіка не знайдена',calendar_read:'Не вдалося прочитати календар',missing_status:'Статус графіка невідомий',empty:'Джерело не підтвердило графік',dst_unverified_grid:'Не визначено графік для дня переведення годинника',unverifiable_date:'Не вдалося підтвердити дату графіка',operator_notice:'Аварійні обмеження в оператора',address_emergency:'Аварійні обмеження для об’єкта',partial:'Частковий графік',forecast:'Прогноз',probable_only:'Лише ймовірні відключення'};
class OutageControl extends HTMLElement {
 constructor(){super();this.attachShadow({mode:'open'});}
 setConfig(config){this.config=config;this.draw();}
 set hass(value){this.ha=value;this.draw();}
 draw(){
   if(!this.config)return;
   const profiles=outageProfiles(this.ha),id=this.config.outage_source_id||'',selected=profiles.find(s=>s.attributes.source_id===id);
   const sig=JSON.stringify([id,profiles.map(s=>s.attributes),outageProtocol(this.ha)]);if(sig===this.signature)return;this.signature=sig;
   const root=this.shadowRoot;root.innerHTML='<style>:host{display:block;margin:10px 0;font:inherit}label{display:grid;gap:6px;font-size:14px}select{box-sizing:border-box;width:100%;min-height:40px;border:1px solid var(--divider-color,#888);border-radius:8px;background:var(--card-background-color,#fff);color:var(--primary-text-color,inherit);font:inherit;padding:8px}p{font-size:12px;line-height:1.5;color:var(--secondary-text-color,inherit);margin:6px 0}</style><label>Джерело відключень<select aria-label="Джерело відключень"></select></label><p role="status"></p>';
   const select=root.querySelector('select');
   const add=(value,label)=>{const o=document.createElement('option');o.value=value;o.textContent=label;select.append(o);};
   add('','Без накладення відключень');for(const s of profiles)add(s.attributes.source_id,s.attributes.label||s.attributes.source_id);
   if(id&&!selected)add(id,'Джерело недоступне · '+id);
   select.value=id;
   select.addEventListener('change',()=>{this.config={...this.config,outage_source_id:select.value};this.dispatchEvent(new CustomEvent('use-outage',{detail:{source_id:select.value},bubbles:true,composed:true}));this.draw();});
   let message=selected?'Спільне джерело: '+selected.attributes.label:id?'Немає даних відключень: профіль не знайдено або тимчасово недоступний.':profiles.length?'Оберіть джерело; його наступні зміни автоматично підхоплюються з HA.':!outageProtocol(this.ha)?'Для спільних джерел установіть або оновіть інтеграцію РДН.':'Створіть спільне джерело в редакторі картки відключень: «Зв’язок із РДН».';
   if(selected){for(const key of ['today','tomorrow']){const d=selected.attributes[key];if(d&&((d.status!=='ok'&&d.status!=='no_outages')||d.quality&&d.quality!=='confirmed'))message+=' · '+(key==='today'?'сьогодні':'завтра')+': '+(outageLabels[d.reason]||outageLabels[d.quality]||outageLabels[d.status]||'Немає даних відключень');}}
   root.querySelector('p').textContent=message;
 }
}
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
 set hass(hass){this._hass=hass;this.updateSensors();for(const source of this.shadowRoot.querySelectorAll('rdn-tehnika-source,rdn-tehnika-outages'))source.hass=hass;}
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
   add('chart_height','Висота графіка, px (80–400)','number');
   add('show_stats','Показувати смужку мінімуму / максимуму','checkbox');
   add('show_hours','Показувати підписи годин','checkbox');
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
     const outages=document.createElement('rdn-tehnika-outages');outages.setConfig(this._config);outages.hass=this._hass;
     outages.addEventListener('use-outage',e=>{
       e.stopPropagation();this._config={...this._config,outage_source_id:e.detail.source_id,card_id:this._config.card_id||newId()};
       this.dispatchEvent(new CustomEvent('config-changed',{detail:{config:this._config},bubbles:true,composed:true}));
     });fields.append(outages);
   }
 }
}

class Card extends HTMLElement {
 constructor() {
   super();
   this.tab = 0; // read(now) compatibility; both days are rendered independently.
   this.selections = [null,null];
   this.tomorrowExpanded = false;
   const root = this.attachShadow({mode:'open'});
   const dayMarkup = (name,index) => `<section class="day day-${name}" data-day="${index}" aria-label="${index?'Завтрашні':'Сьогоднішні'} ціни">
    <div class="range"><span class="minimum"></span><button class="reading" type="button" aria-live="polite"></button><span class="maximum"></span></div>
    <div class="status" role="status" hidden></div>
    <div class="graph" hidden><div class="chart" aria-label="Погодинні ціни"><div class="zero"></div><div class="bars"></div></div><div class="axis"></div></div>
   </section>`;
   root.innerHTML = `<style>
:host{display:block}
ha-card{display:block;position:relative;box-sizing:border-box;padding:9px 10px;font:inherit;border:var(--ha-card-border-width,1px) solid var(--ha-card-border-color,var(--rdn-line));border-radius:var(--ha-card-border-radius,18px)}
.header{display:flex;align-items:center;gap:6px;margin-bottom:6px}
.header .range{flex:1;min-width:0}
.header .actions{margin-left:auto}
button{-webkit-appearance:none;appearance:none;margin:0;box-sizing:border-box}
.actions{display:flex;align-items:center;gap:4px;flex:none}
.badge{padding:2px 4px;border-radius:8px;background:#e9d69a;color:#3e310b;font-size:8px;font-weight:700}
.settings-toggle{display:flex;align-items:center;justify-content:center;flex:none;width:32px;height:32px;border:0;border-radius:50%;padding:0;overflow:hidden;background:transparent;cursor:pointer}
.settings-toggle img{width:146%;height:146%;max-width:none;flex:none;pointer-events:none}
.range{position:relative;isolation:isolate;display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:5px;min-height:22px;padding:0 6px;border-radius:6px;overflow:hidden;color:#fff;font-size:10px;font-variant-numeric:tabular-nums}
.range::before{content:"";position:absolute;inset:0;background:rgba(0,0,0,.46);z-index:-1}
.range>span{white-space:nowrap;text-shadow:0 1px 2px #162016}
.reading{min-width:0;min-height:0;width:100%;padding:2px 0;border:0;background:transparent;color:inherit;font:inherit;font-size:10px;font-weight:700;line-height:1.3;text-align:center;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 2px #162016;touch-action:manipulation}
.chart{height:var(--rdn-chart-height,112px);position:relative;margin-top:6px;background:repeating-linear-gradient(to top,transparent 0%,transparent calc(25% - 1px),var(--rdn-line) 25%)}
.zero{position:absolute;left:0;right:0;height:1px;background:var(--rdn-muted);pointer-events:none}
.bars{height:100%;display:grid;position:relative;gap:1px;margin:0 1px}
.bar{display:block;width:100%;height:100%;min-width:0;min-height:0;max-width:none;max-height:none;margin:0;padding:0;box-sizing:border-box;line-height:0;-webkit-tap-highlight-color:transparent;position:relative;border:0;box-shadow:none;border-radius:3px;background:transparent;cursor:pointer;color:inherit;touch-action:manipulation}
.fill{display:block;box-sizing:border-box;position:absolute;left:0;right:0;border-radius:3px 3px 1px 1px;background:var(--rdn-price-color);pointer-events:none;overflow:hidden}
.outage-overlay{display:block;position:absolute;top:0;bottom:0;pointer-events:none}
.outage-planned{background:repeating-linear-gradient(135deg,rgba(45,52,49,.75) 0,rgba(45,52,49,.75) 3px,rgba(100,105,102,.72) 3px,rgba(100,105,102,.72) 4px)}
.outage-possible{background:repeating-linear-gradient(135deg,transparent 0,transparent 3px,rgba(74,78,75,.48) 3px,rgba(74,78,75,.48) 5px)}
.outage-unknown{background:radial-gradient(circle,rgba(70,73,71,.5) .7px,transparent 1px) 0 0/4px 4px}
.active .fill{z-index:2;outline:2px solid var(--rdn-text);outline-offset:0;box-shadow:inset 0 0 0 1px var(--rdn-bg),0 0 3px 1px var(--rdn-price-color)}
.selected:not(.active) .fill{z-index:1;outline:1px dashed var(--rdn-text);outline-offset:-2px}
.axis{display:flex;justify-content:space-between;margin:4px 0;color:var(--rdn-muted);font-size:10px;font-variant-numeric:tabular-nums}
.status{padding:8px 0;color:var(--rdn-muted);font-size:12px;line-height:1.4}
.tomorrow-strip{display:grid;box-sizing:border-box;min-width:0;min-height:0;line-height:0;width:100%;height:18px;margin:5px 0 0;padding:0;gap:1px;border:1px solid var(--rdn-line);border-radius:8px;overflow:hidden;background:var(--rdn-line);cursor:pointer;touch-action:manipulation}
.tomorrow-strip .cell{position:relative;height:100%;min-width:0;background:var(--rdn-price-color,var(--rdn-stat));pointer-events:none}
.tomorrow-strip:disabled{cursor:default;opacity:1}
.tomorrow-strip:disabled .cell{background:#8b8b8b;opacity:.28}
.day-tomorrow{margin-top:7px;padding-top:6px;border-top:1px solid var(--rdn-line)}
button:focus-visible{outline:2px solid var(--primary-color,#7ed98d);outline-offset:2px;z-index:4}
button:disabled{cursor:default}
[hidden]{display:none!important}
${extraStyle}
</style><ha-card>
 <div class="header"><div class="actions"><span class="badge" hidden>ДЕМО</span><button class="settings-toggle" type="button" aria-label="Налаштування ТЕХНіКА" aria-expanded="false"><img src="${BRAND_ICON}" alt="" aria-hidden="true"></button></div></div>
 <section class="settings" aria-label="Налаштування вигляду" hidden></section>
 <rdn-tehnika-source class="source-onboarding" hidden></rdn-tehnika-source>
 ${dayMarkup('today',0)}
 <button class="tomorrow-strip" type="button" aria-label="Розгорнути графік на завтра" aria-expanded="false" aria-controls="tomorrow-graph"></button>
 <div id="tomorrow-graph" hidden>${dayMarkup('tomorrow',1)}</div>
</ha-card>`;
   this.$ = selector => root.querySelector(selector);
   this.$('.settings-toggle').addEventListener('click',()=>this.toggleSettings());
   this.$('.source-onboarding').addEventListener('use-source',e=>{e.stopPropagation();this.useSource(e.detail.entity);});
   this.ranges=[this.$('.day-today .range'),this.$('.day-tomorrow .range')];
   this.$('.header').prepend(this.ranges[0]);
   this.$('.tomorrow-strip').addEventListener('click',()=>this.toggleTomorrow());
   this.ranges.forEach((range,index)=>{
     range.style.backgroundImage=priceGradient;
     range.addEventListener('click',e=>{if(e.target.closest('.reading')){this.selections[index]=null;this.render();}});
   });
 }
 toggleTomorrow(){
   if(!this._hasTomorrow)return;
   this.tomorrowExpanded=!this.tomorrowExpanded;this.render();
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
   this.state=this.ha?.states?.[resolveEntity(this.config,this.ha)]; this.selections=[null,null];this.tomorrowExpanded=false;this.closeSettings();this.render();
 }
 getCardSize(){return (this.config?.layout==='compact'?3:4)+(this.tomorrowExpanded?(this.config?.layout==='compact'?3:4):0);}
 getGridOptions(){ return {columns:12,min_columns:6,rows:'auto'}; }
 set hass(hass) {
   const prev=this.state; this.ha=hass;
   this.state=hass.states?.[resolveEntity(this.config,hass)];
   for(const source of this.shadowRoot.querySelectorAll('rdn-tehnika-source'))source.hass=hass;
   for(const source of this.shadowRoot.querySelectorAll('rdn-tehnika-outages'))source.hass=hass;
   if(this.config?.theme==='auto' || this.state !== prev || this.config?.outage_source_id) this.render();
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
   const outages=document.createElement('rdn-tehnika-outages');outages.setConfig(this.config);outages.hass=this.ha;
   outages.addEventListener('use-outage',e=>{e.stopPropagation();this.config=normalize({...this.config,outage_source_id:e.detail.source_id});this.render();this.persistQuick();note.textContent='Джерело відключень вибране в цьому браузері. Для всіх пристроїв збережіть його в редакторі картки HA.';});
   panel.append(form,source,outages,market,note,reset);panel.hidden=false;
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
 read(now,tab=this.tab||0) {
   const today=dayKey(now), next=new Date(today+'T12:00:00Z');
   next.setUTCDate(next.getUTCDate()+1);
   const day=tab ? next.toISOString().slice(0,10) : today;
   if(this.config.demo === true) {
     const start=base+tab*24*hour;
     return { date:start, rows:demo[tab].map((price,i)=>({price,start:start+i*hour,end:start+(i+1)*hour})) };
   }
   const date=Date.parse(day+'T12:00:00Z');
   // 'unknown' is a missing current price; tomorrow may still contain valid data.
   if(!this.state || this.state.state === 'unavailable') return {date,msg:'Джерело цін недоступне.'};
   const a=this.state.attributes?.[tab ? 'tomorrow' : 'today'];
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
 readOutages(day){
   if(!this.config.outage_source_id)return {enabled:false,parts:[]};
   const missing=message=>({enabled:true,parts:[],message:'Немає даних відключень: '+message});
   if(this.config.demo===true)return missing('демонстраційний режим');
   // A live v1 profile carries its own read contract. The capability registry
   // controls source management; its absence must not hide valid daily data.
   const state=outageProfiles(this.ha).find(s=>s.attributes.source_id===this.config.outage_source_id);
   if(!state)return missing('профіль не знайдено');
   const model=[state.attributes.today,state.attributes.tomorrow].find(d=>d?.date===day);
   if(!model)return missing('графік іншої дати');
   const statuses={emergency:'Аварійні обмеження · плановий графік не підтверджений',not_published:'Графік ще не опубліковано',no_data:'Немає даних відключень',error:'Помилка даних відключень'};
   if(statuses[model.status])return {enabled:true,parts:[],message:statuses[model.status]+(outageLabels[model.reason]&&outageLabels[model.reason]!==statuses[model.status]?' · '+outageLabels[model.reason]:'')};
   if(!['ok','no_outages'].includes(model.status)||!['confirmed','partial','forecast','probable_only'].includes(model.quality))return missing('невідома якість графіка');
   const stamp=value=>typeof value==='string'&&/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value)?Date.parse(value):NaN;
   if(!Array.isArray(model.intervals)||!Array.isArray(model.unknown_intervals))return missing('некоректний формат');
   if([...model.intervals,...model.unknown_intervals].some(r=>!r||typeof r!=='object'||Array.isArray(r)))return missing('некоректний інтервал');
   const parts=[...model.intervals.map(r=>({...r,kind:r.kind})),...model.unknown_intervals.map(r=>({...r,kind:'unknown'}))].map(r=>({start:stamp(r.start),end:stamp(r.end),kind:r.kind}));
   if(parts.some(r=>!Number.isFinite(r.start)||!Number.isFinite(r.end)||r.end<=r.start||!['planned','possible','unknown'].includes(r.kind)||dayKey(r.start)!==day||dayKey(r.end-1)!==day))return missing('некоректний інтервал');
   if(model.status==='no_outages'&&(model.quality!=='confirmed'||parts.length))return missing('суперечливий порожній графік');
   const quality={partial:'Частковий графік',forecast:'Прогноз',probable_only:'Лише ймовірні відключення',confirmed:'Плановий графік'};
   return {enabled:true,parts,message:model.status==='no_outages'?'Відключень не заплановано':quality[model.quality]};
 }
 outageSegments(row,data){
   const parts=data.parts.filter(r=>r.start<row.end&&r.end>row.start);
   const edges=[...new Set([row.start,row.end,...parts.flatMap(r=>[Math.max(row.start,r.start),Math.min(row.end,r.end)])])].sort((a,b)=>a-b);
   const result=[];
   for(let i=0;i<edges.length-1;i++){
     const start=edges[i],end=edges[i+1],kinds=parts.filter(r=>r.start<=start&&r.end>=end).map(r=>r.kind);
     const kind=['planned','possible','unknown'].find(k=>kinds.includes(k));if(kind)result.push({start,end,kind});
   }return result;
 }
 addOutages(node,row,data){
   const labels={planned:'Планове відключення',possible:'Можливе відключення',unknown:'Немає даних відключень'};
   const segments=this.outageSegments(row,data);
   for(const part of segments){
     const span=document.createElement('span');span.className='outage-overlay outage-'+part.kind;
     span.style.left=(100*(part.start-row.start)/(row.end-row.start))+'%';span.style.width=(100*(part.end-part.start)/(row.end-row.start))+'%';
     span.setAttribute('aria-hidden','true');node.append(span);
   }
   return segments.map(s=>labels[s.kind]+' '+timeFmt.format(s.start)+'–'+(timeFmt.format(s.end)==='00:00'?'24:00':timeFmt.format(s.end))).join('; ');
 }
 renderDay(panel,data,now,index){
   const {rows,msg}=data;
   const summary=this.ranges[index];
   summary.hidden=this.config.show_stats===false;
   panel.querySelector('.axis').hidden=this.config.show_hours===false;
   const status=panel.querySelector('.status');status.hidden=!msg;status.textContent=msg||'';
   panel.querySelector('.graph').hidden=!rows;
   const nums=rows?.map(r=>r.price)||[],min=nums.length?Math.min(...nums):NaN,max=nums.length?Math.max(...nums):NaN;
   const active=rows?.findIndex(r=>r.start<=now&&now<r.end)??-1;
   const selected=rows?.find(r=>r.start===this.selections[index]);
   if(!selected)this.selections[index]=null;
   const chosen=selected||rows?.[active];
   const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
   text(summary.querySelector('.minimum'),'Мін '+p(min));text(summary.querySelector('.maximum'),'Макс '+p(max));
   let label=selected?timeFmt.format(selected.start):index?'Обери годину':'Зараз';
   if(selected && rows.some(r=>r!==selected&&timeFmt.format(r.start)===timeFmt.format(selected.start))){
     label+=' '+(offsetFmt.formatToParts(selected.start).find(part=>part.type==='timeZoneName')?.value||'');
   }
   const reading=summary.querySelector('.reading');
   text(reading,chosen?label+' · '+p(chosen.price):index?'Обери годину':'Зараз · —');
   reading.disabled=!rows;
   reading.setAttribute('aria-label',(chosen?this.interval(chosen,rows)+': '+p(chosen.price)+' грн/кВт·год. ':'')+(index?'Скинути вибір години завтра':'Повернутися до поточної години'));
   reading.title=reading.getAttribute('aria-label');
   const bars=panel.querySelector('.bars');
   if(!rows){bars.replaceChildren();panel._key=null;return;}
   const low=Math.min(0,min),high=Math.max(0,max),range=high-low||1;
   panel.querySelector('.zero').style.bottom=(100*(0-low)/range)+'%';
   bars.style.gridTemplateColumns='repeat('+rows.length+',minmax(0,1fr))';
   const outages=this.readOutages(dayKey(rows[0].start));
   const key=JSON.stringify([rows,active,this.selections[index],outages]);
   if(key!==panel._key){
     panel._key=key;bars.replaceChildren();
     rows.forEach((r,i)=>{
       const b=document.createElement('button');b.type='button';
       b.className='bar'+(i===active?' active':'')+(r.start===this.selections[index]?' selected':'');
       b.dataset.priceBand=String(priceBand(r.price));b.style.setProperty('--rdn-price-color',priceColor(r.price));
       b.title=this.interval(r,rows)+': '+p(r.price)+' грн/кВт·год';
       b.setAttribute('aria-pressed',String(r.start===this.selections[index]));
       if(i===active)b.setAttribute('aria-current','time');
       const fill=document.createElement('span');fill.className='fill';
       fill.style.bottom=(100*(Math.min(0,r.price)-low)/range)+'%';fill.style.height=(100*Math.abs(r.price)/range)+'%';fill.style.minHeight='2px';
       const info=this.addOutages(fill,r,outages);if(outages.enabled)b.title+=' · '+(info||outages.message);
       b.setAttribute('aria-label',b.title);
       b.append(fill);bars.append(b);
       b.addEventListener('click',()=>{this.selections[index]=r.start;this.render();bars.children[i]?.focus({preventScroll:true});});
     });
   }
   panel.querySelector('.axis').innerHTML=rows.length===24?'<span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>':'<span>00:00</span><span>'+rows.length+(rows.length===25?' годин':' години')+'</span><span>24:00</span>';
 }
 render(realNow=Date.now()){
   if(!this.config)return;
   const c=this.config,surface=this.$('ha-card');surface.dataset.theme=c.theme;surface.dataset.layout=c.layout;
   surface.setAttribute('aria-label',c.title||'Ціни РДН');
   surface.style.setProperty('--rdn-chart-height',(c.chart_height||(c.layout==='compact'?80:112))+'px');
   const testing=c.demo===true,now=testing?base+11.4*hour:realNow,day=dayKey(now);
   if(this._day && this._day!==day){this.selections=[null,null];this.tomorrowExpanded=false;}
   this._day=day;
   const today=this.read(now,0),tomorrow=this.read(now,1);
   this._hasTomorrow=!!tomorrow.rows;
   if(!this._hasTomorrow)this.tomorrowExpanded=false;
   this.$('.badge').hidden=!testing;
   const date=new Date(day+'T12:00:00Z');
   this.ranges.forEach((range,i)=>{const d=new Date(date);d.setUTCDate(d.getUTCDate()+i);range.setAttribute('role','group');range.setAttribute('aria-label',(i?'Ціни завтра, ':'Ціни сьогодні, ')+shortDate(d));});
   const onboarding=this.$('.source-onboarding');onboarding.hidden=testing||!!this.state;onboarding.setConfig(c);onboarding.hass=this.ha;
   const source=this.$('.settings rdn-tehnika-source');if(source){source.setConfig(c);source.hass=this.ha;}
   this.renderDay(this.$('.day-today'),today,now,0);
   this.renderDay(this.$('.day-tomorrow'),tomorrow,now,1);
   const strip=this.$('.tomorrow-strip');
   strip.disabled=!this._hasTomorrow;
   strip.setAttribute('aria-expanded',String(this.tomorrowExpanded));
   const message=this._hasTomorrow?(this.tomorrowExpanded?'Згорнути':'Розгорнути')+' графік на завтра, '+shortDate(new Date(date.getTime()+24*hour)):tomorrow.msg;
   strip.setAttribute('aria-label',message);strip.title=message;
   this.$('#tomorrow-graph').hidden=!this.tomorrowExpanded;
   const count=tomorrow.rows?.length||this.expectedHours(now,1);
   strip.style.gridTemplateColumns='repeat('+count+',minmax(0,1fr))';
   const stripOutages=this.readOutages(tomorrow.rows?dayKey(tomorrow.rows[0].start):'');
   if(stripOutages.enabled)strip.title+=' · '+stripOutages.message;
   const key=JSON.stringify([tomorrow.rows?.map(r=>r.price)||[count,day],stripOutages]);
   if(strip._key!==key){
     strip._key=key;strip.replaceChildren();
     for(let i=0;i<count;i++){
       const cell=document.createElement('span');cell.className='cell';cell.setAttribute('aria-hidden','true');
       if(tomorrow.rows){cell.style.setProperty('--rdn-price-color',priceColor(tomorrow.rows[i].price));this.addOutages(cell,tomorrow.rows[i],stripOutages);}
       strip.append(cell);
     }
   }
 }
 expectedHours(now,offset){
   // Count real hourly starts for the target Kyiv calendar date, including DST.
   const date=new Date(dayKey(now)+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+offset);
   const target=dayKey(date),mid=date.getTime();let count=0;
   for(let ms=mid-18*hour;ms<mid+18*hour;ms+=hour)if(dayKey(ms)===target)count++;
   return count;
 }

}
customElements.define('rdn-tehnika-source',SourceControl);
customElements.define('rdn-tehnika-outages',OutageControl);
customElements.define(tag+'-editor',Editor);
customElements.define(tag,Card);
window.customCards=window.customCards||[];
window.customCards.push({type:tag,name:'РДН · ТЕХНіКА',preview:true,documentationURL:'https://github.com/hrudkaav/rdn-tehnika-card',description:'Погодинний графік цін РДН, без керування обладнанням.'});
})();
