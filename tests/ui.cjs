// Optional real-browser checks. Requires Playwright and a Chromium executable.
// Set CHROMIUM_PATH and run node tests/ui.cjs from the repository root.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
(async()=>{
 const server=http.createServer((req,res)=>{
   const name=req.url.split('?')[0];
   if(!['/preview.html','/rdn-tehnika-card.js'].includes(name)){res.writeHead(404).end();return;}
   res.setHeader('Content-Type',name.endsWith('.js')?'application/javascript':'text/html; charset=utf-8');
   res.end(fs.readFileSync('.'+name));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url='http://127.0.0.1:'+server.address().port+'/preview.html';
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||chromium.executablePath(),headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(url);
 await page.waitForFunction(()=>customElements.get('rdn-tehnika-card-editor'));
 const result=await page.evaluate(()=>{
   const Card=customElements.get('rdn-tehnika-card');
   const registry=window.customCards.find(c=>c.type==='rdn-tehnika-card');
   const config={type:'custom:rdn-tehnika-card',...Card.getStubConfig()};
   const card=document.querySelector('rdn-tehnika-card');card.setConfig(config);
   const root=card.shadowRoot;
   const css=()=>getComputedStyle(root.querySelector('ha-card'));
   const size=()=>({height:root.querySelector('ha-card').getBoundingClientRect().height,stat:root.querySelector('.stat').getBoundingClientRect().height});
   const expanded=size();
   card.setConfig({...config,layout:'compact',theme:'dark'});const compact=size(),dark=css().backgroundColor;
   card.setConfig({...config,theme:'light'});const light=css().backgroundColor;
   card.setConfig({...config,theme:'auto'});
   document.documentElement.style.setProperty('--card-background-color','#101010');const autoDark=css().backgroundColor;
   document.documentElement.style.setProperty('--card-background-color','#ffffff');const autoLight=css().backgroundColor;
   card.setConfig({...config,show_stats:false,show_hours:false,show_details:false,title:'<img src=x onerror=alert(1)>'});
   const safeTitle=root.querySelector('.title').textContent;
   const hidden=['.stats','.axis','.details'].every(s=>root.querySelector(s).hidden);
   const editor=Card.getConfigElement();document.body.append(editor);editor.setConfig(config);editor.hass={states:{'sensor.rdn_prices':{}}};
   const order=[...editor.shadowRoot.querySelectorAll('[data-key]')].map(e=>e.dataset.key);
   let changes=[];editor.addEventListener('config-changed',e=>changes.push(e.detail.config));
   const select=editor.shadowRoot.querySelector('[data-key=theme]');select.value='dark';select.dispatchEvent(new Event('change'));
   const sameId=changes[0].card_id===config.card_id;
   card.setConfig(config);root.querySelector('.settings-toggle').click();
   const quick=root.querySelector('rdn-tehnika-card-editor');
   const q=quick.shadowRoot.querySelector('[data-key=layout]');q.value='compact';q.dispatchEvent(new Event('change'));
   const reload=document.createElement('rdn-tehnika-card');reload.setConfig(config);document.body.append(reload);
   const persisted=reload.config.layout==='compact';
   reload.setConfig({...config,title:'New configuration'});const resets=reload.config.layout==='expanded';reload.remove();
   const other=document.createElement('rdn-tehnika-card');other.setConfig({...config,card_id:'other'});const independent=other.config.layout==='expanded';
   const sourceInMenu=!!root.querySelector('.settings .market-source a[href="https://www.oree.com.ua/"]');
   card.closeSettings();card.setConfig({...config,theme:'light',layout:'expanded'});editor.remove();
   return {preview:registry.preview,expanded,compact,dark,light,autoDark,autoLight,safeTitle,hidden,order,changed:changes[0].theme,sameId,persisted,resets,independent,sourceInMenu};
 });
 assert.equal(result.preview,true);assert.ok(result.compact.height<result.expanded.height-40);
 assert.ok(result.compact.stat<result.expanded.stat);assert.notEqual(result.dark,result.light);assert.notEqual(result.autoDark,result.autoLight);
 assert.equal(result.safeTitle,'<img src=x onerror=alert(1)>');assert.ok(result.hidden);
 assert.equal(result.order[0],'theme');assert.equal(result.changed,'dark');
 for(const key of ['sameId','persisted','resets','independent','sourceInMenu'])assert.ok(result[key],key);
 const current=page.locator('rdn-tehnika-card');
 const activeBefore=await current.locator('.active').getAttribute('aria-label');
 await current.locator('.bar').nth(2).tap();
 assert.equal(await current.locator('.current-stat .unit').textContent(),'02:00–03:00');
 assert.equal(await current.locator('.current-stat strong').textContent(),'6,051');
 assert.equal(await current.locator('.active').getAttribute('aria-label'),activeBefore);
 assert.notEqual(await current.locator('.active .fill').evaluate(e=>getComputedStyle(e).boxShadow),'none');
 assert.equal(await current.locator('.marker,.sub,.foot').count(),0);
 await current.locator('.current-stat').tap();assert.equal(await current.locator('.current-stat .unit').textContent(),'Зараз');
 await current.locator('.tabs button').nth(1).tap();
 assert.equal(await current.locator('.active').count(),0);
 await current.locator('.bar').nth(8).tap();assert.equal(await current.locator('.current-stat .unit').textContent(),'08:00–09:00');
 await current.locator('.current-stat').tap();assert.equal(await current.locator('.tabs button').first().getAttribute('aria-pressed'),'true');
 // Verify native keyboard activation and focus remain usable after rerender.
 await current.locator('.bar').nth(4).focus();await page.keyboard.press('Enter');
 assert.equal(await current.locator('.current-stat .unit').textContent(),'04:00–05:00');
 await current.locator('.current-stat').focus();await page.keyboard.press('Space');
 assert.equal(await current.locator('.current-stat .unit').textContent(),'Зараз');
 const widths=[];
 for(const width of [320,390,768,1024]){
   await page.setViewportSize({width,height:900});
   for(const theme of ['light','dark','auto'])for(const layout of ['expanded','compact']){
     await page.evaluate(({theme,layout})=>{const c=document.querySelector('rdn-tehnika-card');c.setConfig({...c.savedConfig,theme,layout,chart_height:undefined});},{theme,layout});
     const state=await page.evaluate(()=>{
       const root=document.querySelector('rdn-tehnika-card').shadowRoot;
       return {overflow:document.documentElement.scrollWidth>innerWidth||root.querySelector('ha-card').scrollWidth>root.querySelector('ha-card').clientWidth,
         fill:getComputedStyle(root.querySelector('.active .fill')).backgroundColor,
         glow:getComputedStyle(root.querySelector('.active .fill')).boxShadow};
     });
     assert.equal(state.overflow,false,`${width} ${theme} ${layout}`);assert.notEqual(state.fill,'rgba(0, 0, 0, 0)');assert.notEqual(state.glow,'none');
     await current.locator('.settings-toggle').tap();
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'menu overflow '+width);
     await current.locator('.settings-toggle').tap();
   }
   widths.push(width);
 }
 // Compare equal width and configuration with an optional prior build supplied by the caller.
 if(process.env.BASELINE_SCRIPT){
   const baseline=await browser.newPage({viewport:{width:390,height:844}});
   await baseline.route('**/rdn-tehnika-card.js',route=>route.fulfill({contentType:'application/javascript',body:fs.readFileSync(process.env.BASELINE_SCRIPT,'utf8')}));
   await baseline.goto(url);
   result.previous=await baseline.evaluate(()=>{
     const c=document.querySelector('rdn-tehnika-card'),r=c.shadowRoot;
     c.setConfig({...c.savedConfig,theme:'light',layout:'expanded'});
     return {height:r.querySelector('ha-card').getBoundingClientRect().height,stat:r.querySelector('.stat').getBoundingClientRect().height};
   });
   assert.ok(result.expanded.height<result.previous.height-60,'card height reduction');
   assert.ok(result.expanded.stat<result.previous.stat,'stat height reduction');
   await baseline.close();
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({browser:await browser.version(),...result,widths,touchAndKeyboard:true,errors},null,2));
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(e=>{console.error(e);process.exit(1)});
