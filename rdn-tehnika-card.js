(() => {
const tag = 'rdn-tehnika-card';
if (customElements.get(tag)) return;
const zone = 'Europe/Kyiv', hour = 3600000;
const dateFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year:'numeric', month:'2-digit', day:'2-digit' });
const timeFmt = new Intl.DateTimeFormat('uk-UA', { timeZone: zone, hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
const offsetFmt = new Intl.DateTimeFormat('uk-UA', { timeZone: zone, timeZoneName:'shortOffset' });
const priceFmt = new Intl.NumberFormat('uk-UA', { minimumFractionDigits:2, maximumFractionDigits:3 });
const displayDate = new Intl.DateTimeFormat('uk-UA', { timeZone:zone, day:'numeric', month:'long' });
const dayKey = ms => dateFmt.format(ms);
const p = n => Number.isFinite(n) ? priceFmt.format(n) : '—';
const demo = [
 [7,6.5,6.05066,4.5,4.19899,4.979,7.35,8,12,14.8,14.8421,14.3,14.01,13.975,14.8,13.092,11.99,11.99,12.5,14.9,14,12.5,12.5,10.8],
 [6.8,6.2,5.7,5.2,5.05,5.4,6.6,8.3,10.2,11.9,12.7,13.4,12.2,11.1,11.3,12.9,13.2,14.6,14.8,14.7,13.2,11.9,10.3,8.8]
];
const base = Date.parse('2026-12-05T00:00:00+02:00');
class Card extends HTMLElement {
 constructor() {
   super();
   this.tab = 0;
   this.selection = null;
   const root = this.attachShadow({mode:'open'});
   root.innerHTML = '<style>'
   + ':host{display:block}ha-card{display:block;padding:16px;color:var(--primary-text-color,#172e27);font:inherit}.header{display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:8px}.title{font-size:19px;font-weight:750}.sub,.status,.axis,.unit{color:var(--secondary-text-color,#536a61);font-size:12px}.sub{margin-top:3px}.badge{padding:4px 9px;border-radius:20px;background:#f4df9e;color:#3e310b;font-size:11px;font-weight:700}.tabs{display:flex;margin:14px 0 12px;gap:6px}.tabs button{flex:1;border:1px solid var(--divider-color,#ccd5d0);background:transparent;color:inherit;border-radius:10px;padding:8px;min-height:39px;font:inherit;cursor:pointer}.tabs button[aria-pressed=true]{background:#d5eee3;color:#163c2d;border-color:transparent;font-weight:700}.stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-bottom:10px}.stat{padding:8px;border-radius:10px;background:var(--secondary-background-color,#f1f6f3)}.stat strong{display:block;font-size:clamp(14px,4vw,21px);font-variant-numeric:tabular-nums}.chart{height:146px;position:relative;margin-top:18px;background:repeating-linear-gradient(to top,transparent 0%,transparent calc(25% - 1px),var(--divider-color,#dbe5de) 25%)}.zero{position:absolute;left:0;right:0;height:1px;background:var(--secondary-text-color,#536a61);pointer-events:none}.bars{height:100%;display:grid;position:relative;gap:clamp(1px,.55vw,4px)}.bar{padding:0;position:relative;min-width:0;border:0;border-radius:4px;background:transparent;cursor:pointer;color:inherit;touch-action:manipulation}.bar:focus-visible,.tabs button:focus-visible{outline:2px solid var(--primary-color,#218466);outline-offset:2px;z-index:2}.fill{position:absolute;left:0;right:0;border-radius:4px 4px 1px 1px;background:#5aab8e;pointer-events:none}.cheap .fill{background:#9fc96b}.costly .fill{background:#e6a365}.active .fill{background:#168366}.selected .fill{outline:2px solid var(--primary-text-color,#172e27);outline-offset:-2px}.marker{position:absolute;width:2px;top:0;bottom:0;background:var(--primary-text-color,#172e27);pointer-events:none;transform:translateX(-50%);z-index:3}.marker span{position:absolute;top:-15px;left:50%;transform:translateX(-50%);font-size:10px;background:var(--card-background-color,#fff);white-space:nowrap}.axis{display:flex;justify-content:space-between;margin:5px 0}.details{min-height:20px;font-size:13px;font-variant-numeric:tabular-nums}.status{min-height:58px;padding:14px 3px}.foot{margin-top:8px;font-size:11px;color:var(--secondary-text-color,#536a61)}[hidden]{display:none!important}'
   + '</style><ha-card><div class="header"><div><div class="title">РДН · ТЕХНіКА</div><div class="sub"></div></div><span class="badge" hidden>ДЕМО</span></div><div class="tabs" aria-label="День графіка"><button type="button">Сьогодні</button><button type="button">Завтра</button></div><div class="stats"></div><div class="status" role="status" hidden></div><div class="graph" hidden><div class="chart" aria-label="Погодинні ціни"><div class="zero"></div><div class="bars"></div><div class="marker" hidden><span>зараз</span></div></div><div class="axis"></div><div class="details" aria-live="polite"></div></div><div class="foot">Ціни РДН, грн/кВт·год · не тариф постачальника<br>Джерело: <a href="https://www.oree.com.ua/" target="_blank" rel="noopener noreferrer">АТ «Оператор ринку»</a></div></ha-card>';
   this.$ = s => root.querySelector(s);
   this.tabs = Array.from(root.querySelectorAll('.tabs button'));
   this.tabs.forEach((b,i) => b.addEventListener('click', () => {
     this.tab=i; this.selection=null; this.render();
   }));
 }
 static getStubConfig(){ return { demo:true }; }
 setConfig(config) {
   if (config.demo !== true && (typeof config.entity !== 'string' || !/^sensor\.[a-z0-9_]+$/.test(config.entity))) {
     throw new Error('Вкажіть entity: sensor.… або demo: true.');
   }
   this.config = config; this.state=this.ha?.states?.[config.entity]; this.selection=null; this.render();
 }
 getCardSize(){ return 5; }
 getGridOptions(){ return {columns:12,min_columns:6,rows:'auto'}; }
 set hass(hass) {
   const prev=this.state; this.ha=hass;
   this.state=this.config?.entity ? hass.states[this.config.entity] : undefined;
   if(this.state !== prev) this.render();
 }
 connectedCallback(){ this.render(); this.resizer=new ResizeObserver(()=>this.render()); this.resizer.observe(this); this.timer=setInterval(() => this.render(), 30000); }
 disconnectedCallback(){ clearInterval(this.timer); this.resizer?.disconnect(); }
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
   const testing=this.config.demo===true, now=testing ? base+11.4*hour : realNow;
   const {date,rows,msg}=this.read(now);
   this.$('.badge').hidden=!testing;
   this.$('.sub').textContent=displayDate.format(date)+' · '+(testing?'тестові дані':'час Києва');
   this.tabs.forEach((b,i)=>b.setAttribute('aria-pressed',String(i===this.tab)));
   this.$('.status').hidden=!msg; this.$('.status').textContent=msg||'';
   this.$('.graph').hidden=!rows;
   const active=rows?.findIndex(r=>r.start<=now&&now<r.end)??-1;
   const nums=rows?.map(r=>r.price)||[];
   const min=nums.length?Math.min(...nums):NaN, max=nums.length?Math.max(...nums):NaN;
   this.$('.stats').innerHTML=[[this.tab?'Середня':'Зараз',this.tab&&nums.length?nums.reduce((a,b)=>a+b,0)/nums.length:rows?.[active]?.price],['Мін.',min],['Макс.',max]].map(([k,n])=>'<div class="stat"><div class="unit">'+k+'</div><strong>'+p(n)+'</strong></div>').join('');
   if (!rows) return;
   const low=Math.min(0,min),high=Math.max(0,max), range=high-low||1;
   this.$('.zero').style.bottom=(100*(0-low)/range)+'%';
   const bars=this.$('.bars');
   bars.style.gridTemplateColumns='repeat('+rows.length+', minmax(0,1fr))';
   const key=JSON.stringify([rows,active, this.selection]);
   const chosen=rows.find(r=>r.start===this.selection)||rows[active];
   if(key!==this.key) {
     this.key=key; bars.replaceChildren();
     rows.forEach((r,i)=>{
       const b=document.createElement('button'); b.type='button';
       b.className='bar'+(i===active?' active':'')+(r.start===this.selection?' selected':'')+(r.price===min?' cheap':r.price===max?' costly':'');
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
   // Put the marker inside the actual flex-width hourly column.
   const marker=this.$('.marker'); marker.hidden=active<0;
   if(active>=0){const b=bars.children[active];const fraction=(now-rows[active].start)/hour;marker.style.left='calc('+((active+fraction)/rows.length*100)+'%)';if(b?.offsetWidth) marker.style.left=(b.offsetLeft+b.offsetWidth*fraction)+'px';}
   const detail=chosen?this.interval(chosen,rows)+' · '+p(chosen.price)+' грн/кВт·год':'Натисни на стовпчик, щоб побачити ціну.';
   if(this.$('.details').textContent!==detail)this.$('.details').textContent=detail;
 }
}
customElements.define(tag,Card);
window.customCards=window.customCards||[];
window.customCards.push({type:tag,name:'РДН · ТЕХНіКА',description:'Погодинний графік цін РДН, без керування обладнанням.'});
})();
