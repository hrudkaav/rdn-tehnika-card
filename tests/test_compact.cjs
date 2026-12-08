const {JSDOM}=require('jsdom');
const fs=require('node:fs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');

function setup(now='2026-12-09T12:30:00+02:00'){
 const dom=new JSDOM('<!doctype html><body></body>',{url:'https://ha.example.test',runScripts:'outside-only'});
 const w=dom.window, RealDate=w.Date;
 let clock=Date.parse(now);
 w.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[clock]));}static now(){return clock;}};
 w.ResizeObserver=class{observe(){}disconnect(){}};
 w.eval(fs.readFileSync('rdn-tehnika-card.js','utf8'));
 const Card=w.customElements.get('rdn-tehnika-card'),card=new Card();
 card.setConfig({entity:'sensor.price'});
 return {w,dom,card,root:card.shadowRoot,tick:now=>{clock=Date.parse(now);card.render();}};
}
function day(date,prices=Array.from({length:24},(_,i)=>i%15+1)){
 const start=Date.parse(date+'T00:00:00+02:00');
 const stamp=ms=>new Date(ms).toISOString().replace('.000Z','Z');
 return {date,status:'ok',prices:prices.map((price,i)=>({price,start:stamp(start+i*3600000),end:stamp(start+(i+1)*3600000)}))};
}
function bind(card,today=day('2026-12-09'),tomorrow=day('2026-12-10')){
 card.hass={states:{'sensor.price':{state:'13',attributes:{integration:'rdn_tehnika',today,tomorrow}}}};
}
test('dates belong to each tab; subtitle, footer and current-time line are removed',()=>{
 const {dom,card,root}=setup();bind(card);
 assert.deepEqual([...root.querySelectorAll('.tab-date')].map(x=>x.textContent),['09.12','10.12']);
 for(const q of ['.sub','.foot','.marker'])assert.equal(root.querySelector(q),null,q);
 assert.equal(root.querySelector('a[href="https://www.oree.com.ua/"]'),null);
 card.toggleSettings();
 const link=root.querySelector('.settings .market-source a');
 assert.equal(link.href,'https://www.oree.com.ua/');assert.equal(link.target,'_blank');
 assert.match(link.rel,/noopener/);dom.window.close();
});
test('tap selects an hour and price; current hour keeps its glow; tile restores live price',()=>{
 const {dom,card,root,tick}=setup();bind(card);
 const tile=root.querySelector('.current-stat'),value=()=>tile.querySelector('strong').textContent;
 assert.equal(tile.querySelector('.unit').textContent,'Зараз');assert.equal(value(),'13,00');
 root.querySelectorAll('.bar')[3].click();
 assert.equal(tile.querySelector('.unit').textContent,'03:00–04:00');assert.equal(value(),'4,00');
 assert.match(root.querySelector('.details').textContent,/03:00–04:00 · 4,00/);
 assert.equal(root.querySelector('.selected').getAttribute('aria-pressed'),'true');
 assert.equal([...root.querySelectorAll('.bar')].indexOf(root.querySelector('.active')),12);
 assert.equal(root.querySelector('.active').getAttribute('aria-current'),'time');
 tick('2026-12-09T13:05:00+02:00');
 assert.equal(value(),'4,00');assert.equal([...root.querySelectorAll('.bar')].indexOf(root.querySelector('.active')),13);
 bind(card);assert.equal(value(),'4,00','HA refresh must preserve an intentional selection');
 tile.click();assert.equal(tile.querySelector('.unit').textContent,'Зараз');assert.equal(value(),'14,00');
 assert.equal(root.querySelector('.selected'),null);dom.window.close();
});
test('tomorrow is selectable without a false current hour; reset returns to today',()=>{
 const {dom,card,root}=setup();bind(card);
 root.querySelectorAll('.tabs button')[1].click();
 const tile=root.querySelector('.current-stat');
 assert.equal(root.querySelector('.active'),null);assert.equal(tile.querySelector('.unit').textContent,'Обери годину');
 assert.equal(tile.querySelector('strong').textContent,'—');
 root.querySelectorAll('.bar')[7].click();
 assert.equal(tile.querySelector('.unit').textContent,'07:00–08:00');assert.equal(tile.querySelector('strong').textContent,'8,00');
 tile.click();assert.equal(card.tab,0);assert.equal(tile.querySelector('.unit').textContent,'Зараз');dom.window.close();
});
test('15 fixed price colors, UAH bands and clamped extremes are independent of daily extrema',()=>{
 const {dom,card,root}=setup();
 const prices=[-2,0,0.99,...Array.from({length:15},(_,i)=>i+1),1.999,2.001,14.999,15.001,30,6.25];
 bind(card,day('2026-12-09',prices));
 const bars=[...root.querySelectorAll('.bar')],color=b=>b.style.getPropertyValue('--rdn-price-color');
 assert.equal(new Set(bars.map(color)).size,15);
 for(const i of [0,1,2,3,18])assert.equal(color(bars[i]),color(bars[3]));
 assert.equal(color(bars[19]),color(bars[4]));assert.equal(color(bars[20]),color(bars[16]));
 for(const i of [17,21,22])assert.equal(color(bars[i]),color(bars[17]));
 assert.match(color(bars[3]),/^hsl\(120\.00,/);assert.match(color(bars[17]),/^hsl\(0\.00,/);
 const green=color(bars[3]),red=color(bars[17]);
 bind(card,day('2026-12-09',Array.from({length:24},(_,i)=>i?15:1)));
 assert.equal(color(root.querySelectorAll('.bar')[0]),green);assert.equal(color(root.querySelectorAll('.bar')[1]),red);
 dom.window.close();
});
test('Kyiv dates roll across midnight and year end; missing day clears selection and values',()=>{
 const {dom,card,root,tick}=setup('2026-12-08T22:30:00Z');bind(card);
 assert.equal(root.querySelector('.tab-date').textContent,'09.12');
 root.querySelectorAll('.bar')[5].click();
 tick('2026-12-09T22:01:00Z');
 assert.equal(root.querySelector('.tab-date').textContent,'10.12');
 assert.equal(root.querySelector('.graph').hidden,true);assert.equal(card.selection,null);
 assert.equal(root.querySelector('.current-stat strong').textContent,'—');
 assert.equal(root.querySelectorAll('.bar').length,0);
 tick('2026-12-31T23:30:00+02:00');
 assert.deepEqual([...root.querySelectorAll('.tab-date')].map(x=>x.textContent),['31.12','01.01']);
 dom.window.close();
});
test('selected repeated autumn hours have distinct labels and the true current hour glows',()=>{
 const result=spawnSync(process.env.PYTHON||'python',['tests/card_fixture.py'],{encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);const days=JSON.parse(result.stdout);
 const {dom,card,root}=setup('2026-10-25T03:30:00+02:00');bind(card,days['2026-10-25']);
 assert.equal(root.querySelectorAll('.bar').length,25);
 const active=root.querySelector('.active');assert.equal([...root.querySelectorAll('.bar')].indexOf(active),4);
 root.querySelectorAll('.bar')[3].click();const first=root.querySelector('.current-stat .unit').textContent;
 root.querySelectorAll('.bar')[4].click();const second=root.querySelector('.current-stat .unit').textContent;
 assert.match(first,/GMT\+3/);assert.match(second,/GMT\+2/);assert.notEqual(first,second);
 assert.equal(root.querySelector('.active'),root.querySelector('.selected'));
 bind(card,days['2026-03-29']);assert.equal(root.querySelector('.graph').hidden,true,'stale data must stay hidden');
 dom.window.close();
});
