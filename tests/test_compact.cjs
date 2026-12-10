const {JSDOM}=require('jsdom');
const fs=require('node:fs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
function setup(now='2026-12-09T12:30:00+02:00'){
 const dom=new JSDOM('<!doctype html><body></body>',{url:'https://ha.example.test',runScripts:'outside-only'});
 const w=dom.window,RealDate=w.Date;let clock=Date.parse(now);
 w.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}};
 w.ResizeObserver=class{observe(){}disconnect(){}};
 w.eval(fs.readFileSync('rdn-tehnika-card.js','utf8'));
 const card=new (w.customElements.get('rdn-tehnika-card'))();card.setConfig({entity:'sensor.price'});
 return {dom,card,root:card.shadowRoot,tick:now=>{clock=Date.parse(now);card.render();}};
}
function day(date,prices=Array.from({length:24},(_,i)=>i%15+1)){
 const start=Date.parse(date+'T00:00:00+02:00'),stamp=ms=>new Date(ms).toISOString().replace('.000Z','Z');
 return {date,status:'ok',prices:prices.map((price,i)=>({price,start:stamp(start+i*3600000),end:stamp(start+(i+1)*3600000)}))};
}
function bind(card,today=day('2026-12-09'),tomorrow=day('2026-12-10'),state='13'){
 card.hass={states:{'sensor.price':{state,attributes:{integration:'rdn_tehnika',today,tomorrow}}}};
}
const reading=(root,index=0)=>root.querySelector(index?'.day-tomorrow .reading':'.header .reading');
const bars=(root,index=0)=>[...root.querySelectorAll(index?'.day-tomorrow .bar':'.day-today .bar')];
test('header price strip replaces day buttons and keeps brand; no duplicate summary or footer',()=>{
 const {dom,card,root}=setup();bind(card);
 assert.equal(root.querySelector('.header .range').getAttribute('aria-label'),'Ціни сьогодні, 09.12');
 for(const q of ['.tabs','.tab-date','.today-toggle','.tomorrow-toggle'])assert.equal(root.querySelector(q),null,q);
 assert.equal(root.querySelector('.day-today .range'),null);
 for(const q of ['.title','.stats','.stat','.sub','.foot','.marker','.details'])assert.equal(root.querySelector(q),null,q);
 assert.match(root.querySelector('.settings-toggle img').src,/^data:image\/webp;base64,/);
 assert.equal(root.querySelector('.settings-toggle').getAttribute('aria-label'),'Налаштування ТЕХНіКА');
 assert.equal(root.querySelector('.header .minimum').textContent,'Мін 1,00');assert.equal(root.querySelector('.header .maximum').textContent,'Макс 15,00');
 assert.match(root.querySelector('.range').style.backgroundImage,/linear-gradient/);
 card.toggleSettings();const link=root.querySelector('.market-source a');assert.equal(link.href,'https://www.oree.com.ua/');assert.match(link.rel,/noopener/);
 dom.window.close();
});
test('hour selection updates the narrow reading; only the actual current bar is active',()=>{
 const {dom,card,root,tick}=setup();bind(card);
 assert.equal(reading(root).textContent,'Зараз · 13,00');bars(root)[3].click();
 assert.equal(reading(root).textContent,'03:00 · 4,00');assert.match(reading(root).title,/03:00–04:00/);
 assert.equal(bars(root)[12].getAttribute('aria-current'),'time');assert.equal(root.querySelectorAll('.active').length,1);
 tick('2026-12-09T13:05:00+02:00');assert.equal(reading(root).textContent,'03:00 · 4,00');assert.equal(bars(root)[13].getAttribute('aria-current'),'time');
 bind(card);assert.equal(reading(root).textContent,'03:00 · 4,00');reading(root).click();
 assert.equal(reading(root).textContent,'Зараз · 14,00');assert.equal(root.querySelector('.selected'),null);dom.window.close();
});
test('only the lower strip discloses tomorrow, without replacing today',()=>{
 const {dom,card,root}=setup();bind(card);
 const strip=root.querySelector('.tomorrow-strip'),today=root.querySelector('.day-today .graph');
 assert.equal(strip.disabled,false);assert.equal(strip.children.length,24);assert.equal(root.querySelector('#tomorrow-graph').hidden,true);
 const todayBars=bars(root);strip.click();
 assert.equal(root.querySelector('#tomorrow-graph').hidden,false);assert.equal(today.hidden,false);assert.equal(bars(root)[0],todayBars[0]);
 assert.equal(strip.getAttribute('aria-expanded'),'true');assert.equal(root.querySelector('.tomorrow-toggle'),null);
 assert.equal(bars(root,1).length,24);assert.equal(root.querySelectorAll('.day-tomorrow .active').length,0);
 bars(root,1)[7].click();assert.equal(reading(root,1).textContent,'07:00 · 8,00');assert.equal(reading(root).textContent,'Зараз · 13,00');
 bind(card);assert.equal(root.querySelector('#tomorrow-graph').hidden,false);assert.equal(reading(root,1).textContent,'07:00 · 8,00');
 strip.click();assert.equal(root.querySelector('#tomorrow-graph').hidden,true);
 strip.click();assert.equal(root.querySelector('#tomorrow-graph').hidden,false);
 reading(root).click();assert.equal(root.querySelector('#tomorrow-graph').hidden,false,'reading resets price without hiding tomorrow');
 strip.click();assert.equal(root.querySelector('#tomorrow-graph').hidden,true);
 dom.window.close();
});
test('unpublished, failed or stale tomorrow stays as disabled gray cells; recovered data is collapsed',()=>{
 const {dom,card,root}=setup();bind(card);root.querySelector('.tomorrow-strip').click();
 for(const [status,date] of [['not_published','2026-12-10'],['error','2026-12-10'],['ok','2026-12-11']]){
  bind(card,day('2026-12-09'),{date,status,prices:[]});
  const strip=root.querySelector('.tomorrow-strip');assert.equal(strip.disabled,true);assert.equal(strip.children.length,24);
  assert.equal(root.querySelector('#tomorrow-graph').hidden,true);assert.equal(root.querySelector('.tomorrow-toggle'),null);
  assert.ok([...strip.children].every(c=>!c.style.getPropertyValue('--rdn-price-color')));
  strip.click();assert.equal(root.querySelector('#tomorrow-graph').hidden,true);
 }
 bind(card);assert.equal(root.querySelector('.tomorrow-strip').disabled,false);assert.equal(root.querySelector('#tomorrow-graph').hidden,true);
 dom.window.close();
});
test('15 price bands and clamped extremes are shared by full graphs and tomorrow cells',()=>{
 const {dom,card,root}=setup();const prices=[-2,0,0.99,...Array.from({length:15},(_,i)=>i+1),1.999,2.001,14.999,15.001,30,6.25];
 bind(card,day('2026-12-09',prices),day('2026-12-10',prices));
 const b=bars(root),color=e=>e.style.getPropertyValue('--rdn-price-color');assert.equal(new Set(b.map(color)).size,15);
 for(const i of [0,1,2,3,18])assert.equal(color(b[i]),color(b[3]));for(const i of [17,21,22])assert.equal(color(b[i]),color(b[17]));
 assert.equal(color(b[19]),color(b[4]));assert.equal(color(b[20]),color(b[16]));assert.match(color(b[3]),/^hsl\(120\.00,/);assert.match(color(b[17]),/^hsl\(0\.00,/);
 assert.deepEqual([...root.querySelectorAll('.tomorrow-strip .cell')].map(color),bars(root,1).map(color));
 dom.window.close();
});
test('Kyiv midnight and year-end reset both selections and disclosure without stale prices',()=>{
 const {dom,card,root,tick}=setup('2026-12-08T22:30:00Z');bind(card);
 assert.equal(root.querySelector('.header .range').getAttribute('aria-label'),'Ціни сьогодні, 09.12');bars(root)[3].click();root.querySelector('.tomorrow-strip').click();bars(root,1)[4].click();
 tick('2026-12-09T22:01:00Z');assert.equal(root.querySelector('.header .range').getAttribute('aria-label'),'Ціни сьогодні, 10.12');
 assert.equal(root.querySelector('.day-today .graph').hidden,true);assert.equal(root.querySelector('#tomorrow-graph').hidden,true);
 assert.equal(card.selections.every(s=>s===null),true);assert.equal(root.querySelector('.tomorrow-strip').disabled,true);
 tick('2026-12-31T23:30:00+02:00');assert.equal(root.querySelector('.header .range').getAttribute('aria-label'),'Ціни сьогодні, 31.12');assert.equal(root.querySelector('.day-tomorrow .range').getAttribute('aria-label'),'Ціни завтра, 01.01');dom.window.close();
});
test('23/25-hour tomorrow rows, including gray placeholders, preserve the real Kyiv day length',()=>{
 const result=spawnSync(process.env.PYTHON||'python',['tests/card_fixture.py'],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);const days=JSON.parse(result.stdout);
 for(const [now,date,count] of [['2026-03-28T12:00:00+02:00','2026-03-29',23],['2026-10-24T12:00:00+03:00','2026-10-25',25]]){
  const {dom,card,root}=setup(now);
  bind(card,undefined,{date,status:'not_published',prices:[]});assert.equal(root.querySelector('.tomorrow-strip').children.length,count);
  bind(card,undefined,days[date]);assert.equal(root.querySelector('.tomorrow-strip').children.length,count);root.querySelector('.tomorrow-strip').click();assert.equal(bars(root,1).length,count);
  dom.window.close();
 }
});
test('repeated autumn hours stay distinct and tomorrow works independently of missing today',()=>{
 const result=spawnSync(process.env.PYTHON||'python',['tests/card_fixture.py'],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);const days=JSON.parse(result.stdout);
 const {dom,card,root}=setup('2026-10-25T03:30:00+02:00');bind(card,days['2026-10-25']);
 assert.equal(bars(root).length,25);assert.equal(bars(root)[4].getAttribute('aria-current'),'time');
 bars(root)[3].click();const first=reading(root).textContent;bars(root)[4].click();const second=reading(root).textContent;
 assert.match(first,/GMT\+3/);assert.match(second,/GMT\+2/);assert.notEqual(first,second);dom.window.close();
 const other=setup();bind(other.card,{date:'2026-12-09',status:'error',prices:[]},day('2026-12-10'),'unknown');
 assert.equal(other.root.querySelector('.day-today .graph').hidden,true);assert.equal(other.root.querySelector('.tomorrow-strip').disabled,false);
 other.root.querySelector('.tomorrow-strip').click();assert.equal(bars(other.root,1).length,24);other.dom.window.close();
});
