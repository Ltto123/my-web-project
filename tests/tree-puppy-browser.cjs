// 只读本地前端。分别验证日常漫步、小游戏、动效关闭及个人收藏隔离。
const assert=require('node:assert/strict');
const os=require('node:os');
const path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE ||
  path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const origin='http://127.0.0.1:8991';
const root=path.resolve(__dirname,'../frontend');
async function run() {
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH ||
    path.join(os.homedir(),'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
    args:['--no-proxy-server','--disable-background-networking']});
  const errors=[];
  try {
    const page=await browser.newPage({viewport:{width:1280,height:800},hasTouch:true});
    page.setDefaultTimeout(6000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),file=path.resolve(root,'.'+url.pathname);
      if(url.origin!==origin||url.pathname.startsWith('/api/')||!file.startsWith(root+path.sep)){
        errors.push(url.pathname);return route.abort();
      }
      return route.fulfill({path:file});
    });
    await page.addInitScript(()=>{
      const draw=CanvasRenderingContext2D.prototype.clearRect;
      window.paints=0;
      CanvasRenderingContext2D.prototype.clearRect=function(...args){
        if(this.canvas.id==='flakes')window.paints++;
        return draw.apply(this,args);
      };
    });
    const pose=action=>page.waitForFunction(a=>document.getElementById('pet').dataset.action===a,action);
    const save=()=>page.evaluate(()=>localStorage.getItem('ltto.wish-tree.v1.guest'));
    await page.goto(origin+'/games/tree/index.html');
    await pose('walk');
    const previous=await save();
    await page.click('#play-dog');
    assert.equal(await page.locator('#branches').evaluate(el=>el.inert),true);
    await page.mouse.move(255,450);await page.mouse.down();
    await page.mouse.move(683,576,{steps:9});await page.mouse.up();
    await pose('sniff');
    await page.click('#dog-fetch');
    await pose('run');await pose('fetch');await pose('happy');
    assert.match(await page.innerText('#dog-status'),/第 1 次/);
    await page.click('#dog-feed');await pose('eat');
    await page.click('#dog-love');await pose('happy');
    assert.equal(await save(),previous);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#palette').isVisible(),true);
    assert.equal(await page.locator('#branches').evaluate(el=>el.inert),false);
    console.log('PASS autonomous walk, drag, fetch, snack, cuddle, unchanged draft');
    await page.setViewportSize({width:320,height:640});
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.tap('#play-dog');
    await page.tap('#dog-fetch');
    await pose('fetch');
    await page.tap('#dog-hunt');
    await pose('sniff');
    const fixed=await page.evaluate(()=>window.paints);
    await page.waitForTimeout(240);
    assert.equal(await page.evaluate(()=>window.paints),fixed);
    await page.tap('#dog-hunt');
    const scenes=['forest','berry','frost','stars','hearth'];
    for(const [n,scene] of scenes.entries()){
      if(n) {
        await page.tap('#dog-scene');
        await page.tap('[src="'+scene+'-mini.webp"]');
      }
      const draft=await save();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      await page.tap('#dog-hunt');
      for(const box of await page.locator('#hiding-places button').all()){
        if(!await box.isVisible())break;
        await box.tap();
      }
      assert.equal(await page.innerText('#dog-count'),(n+1)+' / 5');
      assert.equal(await save(),draft);
      assert.equal(await page.locator('#hiding-places').isVisible(),false);
    }
    await page.tap('#dog-finale');
    await page.reload();
    await page.tap('#play-dog');
    assert.equal(await page.innerText('#dog-count'),'5 / 5');
    await page.tap('#souvenirs [data-place=forest]');
    await page.tap('#hang');
    assert.equal(JSON.parse(await save()).items[0].kind,'squirrel');
    assert.deepEqual(errors,[]);
    console.log('PASS touch, reduced motion, five hunts, persistent collection, hang souvenir');
  } finally {await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1});
