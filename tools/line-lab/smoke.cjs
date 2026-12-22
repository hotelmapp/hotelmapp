// Run against each installed browser using Playwright. All requests are fulfilled locally.
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
async function check(channel){
 const browser=await chromium.launch({channel});
 try{
  const page=await browser.newPage({serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(url.origin!=='https://lab.invalid'||!/^\/(lab\.html|lab\.css|(?:lab|core|watch)\.mjs)$/.test(url.pathname))return route.abort();
   return route.fulfill({body:readFileSync(__dirname+'/extension'+url.pathname),contentType:url.pathname.endsWith('html')?'text/html; charset=utf-8':url.pathname.endsWith('css')?'text/css':'text/javascript; charset=utf-8'});
  });
  await page.goto('https://lab.invalid/lab.html');
  async function send(mode,index,count){
    await page.selectOption('#editor',{index});await page.selectOption('#mode',mode);
    await page.click('#send');await page.waitForTimeout(200);
    assert.equal(await page.textContent('#total'),String(count));
  }
  for(const mode of ['guest','bot','failed','pending'])await send(mode,0,0);
  await send('staff',4,0);await send('staff',0,1);await send('staff',0,1);
  await send('staff',1,2);await send('staff',2,3);await send('staff',3,4);
  assert.match(await page.textContent('ul'),/請核對/);
  await page.click('#clear');assert.equal(await page.textContent('#total'),'0');
  // Exercise the browser's actual event retargeting using an offline test element.
  await page.evaluate(async()=>{
    const {watch}=await import('./watch.mjs');
    document.body.innerHTML='<main><textarea-ex id="editor"></textarea-ex><div id="log"></div><output>0</output></main>';
    const root=document.querySelector('#editor').attachShadow({mode:'open'});
    root.innerHTML='<textarea part="input" class="input"></textarea>';
    const log=document.querySelector('#log');
    watch(document,{room:'main',editor:'textarea-ex#editor',shadowEditor:true,log:'#log',
      row:'.row',confirmed:'.staff.sent',failed:'.failed',body:'span'},
      facts=>document.querySelector('output').textContent=facts.join(','));
    const field=root.querySelector('textarea');
    field.addEventListener('keydown',e=>{
      if(e.key!=='Enter')return;
      const row=document.createElement('div'),body=document.createElement('span');
      row.className='row staff sent';body.textContent=field.value;row.append(body);log.append(row);
    });
  });
  const field=page.locator('textarea-ex textarea');
  await field.fill('第二台車加收 NT$200。');await field.press('Shift+Enter');
  assert.equal(await page.textContent('output'),'0');
  await field.fill('第二台車加收 NT$200。');await field.press('Enter');
  assert.equal(await page.textContent('output'),'cars:200');
  assert.deepEqual(errors,[]);console.log(channel,browser.version(),'PASS DOM only');
 }finally{await browser.close()}
}
(async()=>{for(const name of ['chrome','msedge'])try{await check(name)}catch(e){console.error(name,e.message.split('\n')[0]);process.exitCode=1}})();
