// Optional real-browser checks: requires Playwright and CHROMIUM_PATH.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
(async()=>{
 const server=http.createServer((req,res)=>{
  const path=req.url.split('?')[0];
  if(!['/preview.html','/rdn-tehnika-card.js'].includes(path)){res.writeHead(404).end();return;}
  res.setHeader('Content-Type',path.endsWith('.js')?'application/javascript':'text/html; charset=utf-8');res.end(fs.readFileSync('.'+path));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const url='http://127.0.0.1:'+server.address().port+'/preview.html';
 await page.goto(url);await page.waitForFunction(()=>customElements.get('rdn-tehnika-card-editor'));
 const result=await page.evaluate(()=>{
  const Card=customElements.get('rdn-tehnika-card'),card=document.querySelector('rdn-tehnika-card'),r=card.shadowRoot;
  const config={type:'custom:rdn-tehnika-card',...Card.getStubConfig()};window.uiConfig=config;card.setConfig(config);
  const expanded=r.querySelector('ha-card').getBoundingClientRect().height;
  card.setConfig({...config,layout:'compact',theme:'dark'});const compact=r.querySelector('ha-card').getBoundingClientRect().height,dark=getComputedStyle(r.querySelector('ha-card')).backgroundColor;
  card.setConfig({...config,theme:'light'});const light=getComputedStyle(r.querySelector('ha-card')).backgroundColor;
  card.setConfig({...config,theme:'auto'});document.documentElement.style.setProperty('--card-background-color','#101010');const autoDark=getComputedStyle(r.querySelector('ha-card')).backgroundColor;
  document.documentElement.style.setProperty('--card-background-color','#ffffff');const autoLight=getComputedStyle(r.querySelector('ha-card')).backgroundColor;
  card.setConfig({...config,show_stats:false,show_hours:false,title:'<img src=x onerror=alert(1)>'});
  const hidden=[...r.querySelectorAll('.range,.axis')].every(e=>e.hidden),safeTitle=r.querySelector('ha-card').getAttribute('aria-label'),noInjectedImage=!r.querySelector('img[src=x]');
  const editor=Card.getConfigElement();document.body.append(editor);editor.setConfig(config);
  const order=[...editor.shadowRoot.querySelectorAll('[data-key]')].map(e=>e.dataset.key);let changed;
  editor.addEventListener('config-changed',e=>changed=e.detail.config);
  const theme=editor.shadowRoot.querySelector('[data-key=theme]');theme.value='dark';theme.dispatchEvent(new Event('change'));
  card.setConfig(config);card.toggleSettings();
  const quick=r.querySelector('rdn-tehnika-card-editor').shadowRoot.querySelector('[data-key=layout]');quick.value='compact';quick.dispatchEvent(new Event('change'));
  const clone=document.createElement('rdn-tehnika-card');clone.setConfig(config);const persisted=clone.config.layout==='compact';clone.setConfig({...config,title:'Changed'});const resets=clone.config.layout==='expanded';
  const other=document.createElement('rdn-tehnika-card');other.setConfig({...config,card_id:'other'});const independent=other.config.layout==='expanded';
  const sourceInMenu=!!r.querySelector('.market-source a[href="https://www.oree.com.ua/"]');
  card.setConfig({...config,layout:'expanded',theme:'light'});editor.remove();
  return {expanded,compact,dark,light,autoDark,autoLight,hidden,safeTitle,noInjectedImage,order,changed:changed.theme,sameId:changed.card_id===config.card_id,persisted,resets,independent,sourceInMenu};
 });
 assert.ok(result.compact<result.expanded-25);assert.notEqual(result.dark,result.light);assert.notEqual(result.autoDark,result.autoLight);
 assert.equal(result.safeTitle,'<img src=x onerror=alert(1)>');assert.equal(result.changed,'dark');assert.equal(result.order[0],'theme');
 for(const k of ['hidden','noInjectedImage','sameId','persisted','resets','independent','sourceInMenu'])assert.ok(result[k],k);
 const card=page.locator('rdn-tehnika-card'),today=card.locator('.day-today'),tomorrow=card.locator('.day-tomorrow'),strip=card.locator('.tomorrow-strip');
 const icon=await card.locator('.settings-toggle img').evaluate(img=>({complete:img.complete,width:img.naturalWidth}));assert.deepEqual(icon,{complete:true,width:512});
 assert.equal(await card.locator('.title,.stat,.details,.marker').count(),0);
 await today.locator('.bar').nth(2).tap();assert.equal(await today.locator('.reading').textContent(),'02:00 · 6,051');
 assert.equal(await today.locator('.active').getAttribute('aria-current'),'time');
 const active=await today.locator('.active .fill').evaluate(e=>({outline:getComputedStyle(e).outlineStyle,width:getComputedStyle(e).outlineWidth,shadow:getComputedStyle(e).boxShadow}));
 assert.equal(active.outline,'solid');assert.equal(active.width,'2px');assert.match(active.shadow,/3px/);
 const stripHeight=await strip.evaluate(e=>e.getBoundingClientRect().height);assert.equal(stripHeight,18);
 await strip.tap();assert.equal(await card.locator('#tomorrow-graph').isVisible(),true);assert.equal(await today.locator('.graph').isVisible(),true);
 const geometry=await card.evaluate(c=>{
  const r=c.shadowRoot,q=s=>r.querySelector(s),cells=[...q('.tomorrow-strip').children],b=[...q('.day-tomorrow .bars').children];
  return {today:q('.day-today .chart').getBoundingClientRect().height,tomorrow:q('.day-tomorrow .chart').getBoundingClientRect().height,
   strip:q('.tomorrow-strip').getBoundingClientRect().height,cellHeights:cells.map(e=>e.getBoundingClientRect().height),cellWidths:cells.map(e=>e.getBoundingClientRect().width),
   centers:cells.map((e,i)=>Math.abs((e.getBoundingClientRect().left+e.getBoundingClientRect().width/2)-(b[i].getBoundingClientRect().left+b[i].getBoundingClientRect().width/2)))};
 });
 assert.equal(geometry.today,geometry.tomorrow);assert.equal(geometry.strip,stripHeight);assert.ok(Math.max(...geometry.cellWidths)-Math.min(...geometry.cellWidths)<.1);assert.equal(new Set(geometry.cellHeights).size,1);assert.ok(Math.max(...geometry.centers)<.1);
 await tomorrow.locator('.bar').nth(8).tap();assert.equal(await tomorrow.locator('.reading').textContent(),'08:00 · 10,20');
 assert.equal(await today.locator('.reading').textContent(),'02:00 · 6,051');await strip.tap();assert.equal(await card.locator('#tomorrow-graph').isVisible(),false);
 await card.locator('.tomorrow-toggle').focus();await page.keyboard.press('Enter');assert.equal(await card.locator('#tomorrow-graph').isVisible(),true);
 await strip.focus();await page.keyboard.press('Space');assert.equal(await card.locator('#tomorrow-graph').isVisible(),false);
 await today.locator('.reading').tap();assert.match(await today.locator('.reading').textContent(),/^Зараз/);
 // Feed the backend contract for an unavailable tomorrow, then restore published prices.
 const unavailable=await card.evaluate(c=>{
  const previous=c.read.bind(c);const t=previous(Date.now(),0);c.read=(now,day=0)=>day?{date:t.date+86400000,msg:'Ціни на цей день ще не опубліковані.'}:t;c.render();
  const r=c.shadowRoot,strip=r.querySelector('.tomorrow-strip');
  const state={height:strip.getBoundingClientRect().height,disabled:strip.disabled,count:strip.children.length,colors:[...strip.children].map(e=>getComputedStyle(e).backgroundColor)};
  c.read=previous;c.render();return state;
 });
 assert.equal(unavailable.height,stripHeight);assert.equal(unavailable.disabled,true);assert.equal(new Set(unavailable.colors).size,1);
 const widths=[];
 for(const width of [320,390,768,1024]){
  await page.setViewportSize({width,height:1000});
  for(const theme of ['light','dark','auto'])for(const layout of ['expanded','compact']){
   await card.evaluate((c,{theme,layout})=>c.setConfig({...window.uiConfig,theme,layout}),{theme,layout});
   await strip.tap();
   assert.ok(await card.evaluate(c=>document.documentElement.scrollWidth<=innerWidth&&c.shadowRoot.querySelector('ha-card').scrollWidth<=c.shadowRoot.querySelector('ha-card').clientWidth),`${width} ${theme} ${layout}`);
   await card.locator('.settings-toggle').tap();assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'menu overflow '+width);await card.locator('.settings-toggle').tap();
   assert.equal(await strip.evaluate(e=>e.getBoundingClientRect().height),18);
  }
  widths.push(width);
 }
 if(process.env.BASELINE_SCRIPT){
  const prev=await browser.newPage({viewport:{width:390,height:844}});
  await prev.route('**/rdn-tehnika-card.js',route=>route.fulfill({contentType:'application/javascript',body:fs.readFileSync(process.env.BASELINE_SCRIPT,'utf8')}));await prev.goto(url);
  result.previous=await prev.evaluate(()=>document.querySelector('rdn-tehnika-card').shadowRoot.querySelector('ha-card').getBoundingClientRect().height);
  assert.ok(result.expanded<result.previous-60,'further height reduction');await prev.close();
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({browser:await browser.version(),...result,geometry,unavailable,widths,touchAndKeyboard:true,errors},null,2));
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exit(1)});
