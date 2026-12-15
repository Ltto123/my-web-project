// 浏览器离线验证场景、自动装饰、动效生命周期和本地保存。
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ||
  path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const origin = 'http://127.0.0.1:8991';
const root = path.resolve(__dirname, '../frontend');

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ||
      path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
    args: ['--no-proxy-server', '--disable-background-networking']
  });
  try {
    const page = await browser.newPage({ viewport:{width:1440,height:900}, reducedMotion:'no-preference' });
    page.setDefaultTimeout(6500);
    const errors=[], requests=[];
    page.on('pageerror', e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      const file=path.resolve(root,'.'+url.pathname);
      if(url.protocol==='blob:')return route.continue();
      if(!file.startsWith(root+path.sep)||url.origin!==origin) {
        errors.push(url.origin);return route.abort();
      }
      requests.push(url.pathname);
      return route.fulfill({path:file});
    });
    await page.addInitScript(()=>{
      const proto=CanvasRenderingContext2D.prototype;
      const clear=proto.clearRect;
      window.framesDrawn=0;
      proto.clearRect=function(...args) {
        if(this.canvas.id==='flakes')window.framesDrawn++;
        return clear.apply(this,args);
      };
    });
    await page.goto(origin+'/games/tree/index.html');
    await page.waitForFunction(()=>window.framesDrawn>=5);
    assert.equal(requests.filter(p=>p.endsWith('.mp3')).length,0);
    assert.deepEqual(requests.filter(p=>p.endsWith('.webp')).sort(),['/games/tree/charms.webp','/games/tree/forest.webp']);
    assert.equal(await page.locator('#catalog button').count(),12);
    assert.equal(await page.locator('#dots button').count(),7);
    assert.equal(await page.locator('#favorites button').count(),3);
    const position=()=>page.locator('#branches .real').evaluate(el=>[el.item.x,el.item.y,el.item.rotation,el.item.scale]);
    await page.locator('#favorites button').first().click();
    await page.locator('#placement').click({position:{x:420,y:385}});
    await page.locator('#angle').press('ArrowRight');
    await page.locator('#hang').click();
    const initial=await position();
    assert.equal(initial[2],1);
    const layout=()=>page.locator('#branches button').evaluateAll(btns=>btns.map(el=>el.item.kind));
    const first=await layout();
    await page.click('#automatic');
    assert.notDeepEqual(await layout(),first);
    assert.deepEqual(await position(),initial);
    await page.reload();
    assert.deepEqual(await position(),initial);
    await page.mouse.move(80,250);await page.mouse.move(280,350,{steps:12});
    assert.ok(await page.locator('.tree-stardust i').count()>0);
    await page.waitForTimeout(900);
    assert.equal(await page.locator('.tree-stardust').count(),0);
    await page.click('#star');await page.click('#pet');
    await page.setViewportSize({width:1600,height:800});
    const expectScene=async file=>page.waitForFunction(file=>
      performance.getEntriesByType('resource').some(r=>r.name.endsWith('/'+file+'.webp')),file);
    for(const [index,name] of ['berry','hearth','stars','frost','forest'].entries()) {
      await page.click('#scene');
      await page.locator('[src="'+name+'-mini.webp"]').click();
      await expectScene(name);
      assert.ok(!requests.includes('/games/tree/'+name+'-mobile.webp'));
      assert.deepEqual(await position(),initial);
      await page.evaluate(index=>document.documentElement.dataset.appearance=['art','spring','summer','autumn','winter'][index],index);
      for(const [width,height] of [[320,640],[390,844],[820,1180],[1280,720]]) {
        await page.setViewportSize({width,height});
        if(width===320 && name!=='forest')await expectScene(name+'-mobile');
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
        if(width===390 && name==='berry') {
          const dimensions=await page.evaluate(async()=>{
            const img=await createImageBitmap(await TreeStage.photo());
            const size=[img.width,img.height];img.close();return size;
          });
          assert.deepEqual(dimensions,[1536,1536]);
          await page.locator('#favorites button').first().click();
          const area=await page.locator('#placement').boundingBox();
          const x=Math.round(area.x+area.width*.58),y=Math.round(area.y+area.height*.49);
          await page.mouse.click(x,y);
          const ghost=await page.locator('#placement .charm').boundingBox();
          assert.ok(Math.abs(ghost.x+ghost.width/2-x)<2 && Math.abs(ghost.y+ghost.height/2-y)<2);
          await page.click('#cancel');
          await page.setViewportSize({width:390,height:550});
          await page.locator('#favorites button').first().click();
          await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
          assert.equal(await page.evaluate(async()=>{
            const img=await createImageBitmap(await TreeStage.photo());
            const height=img.height;img.close();return height;
          }),1536);
          await page.click('#cancel');
        }
      }
      assert.deepEqual(await position(),initial);
    }
    assert.ok(!requests.includes('/games/tree/forest-mobile.webp'));
    await page.click('#camera');
    await page.waitForFunction(()=>document.querySelector('.postcard')?.naturalWidth===1536);
    const [download]=await Promise.all([page.waitForEvent('download'),page.locator('a[download]').click()]);
    assert.equal(await download.failure(),null);
    await download.delete();
    await page.click('#close');
    await page.evaluate(()=>{
      Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});
      document.dispatchEvent(new Event('visibilitychange'));
    });
    const frames=()=>page.evaluate(()=>window.framesDrawn);
    const before=await frames();await page.waitForTimeout(360);assert.equal(await frames(),before);
    await page.reload();
    await page.evaluate(()=>{Storage.prototype.setItem=()=>{throw Error('quota')}});
    await page.locator('#catalog button').first().click();
    await page.click('#hang');
    assert.match(await page.textContent('#notice'),/无法保存/);
    assert.deepEqual(errors,[]);
    console.log('PASS 本地布置、刷新、换景、星光轨迹、下载纪念图、后台停绘及存储异常');
  } finally {await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
