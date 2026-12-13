/* 独立浏览器只使用仓库里的静态首页和模拟文章接口，不联网，不接触用户存档。 */
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const root = path.resolve(__dirname, '../frontend');
const origin = 'http://127.0.0.1:8960';

async function run() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe') });
  const errors = [];
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { code: 0, data: url.pathname.endsWith('/posts') ? {posts: [], total:0, total_pages:1} : {} } });
      const file = path.resolve(root, url.pathname === '/' ? 'BLOG.html' : '.' + url.pathname);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status:404, body:''});
      return route.fulfill({ path: file });
    });
    page.on('pageerror', error => errors.push([page.url(),String(error),error.stack]));
    await page.goto(origin);
    const launch = async () => {
      await page.addStyleTag({path: path.join(root, 'playground/physics.css')});
      await page.addScriptTag({path: path.join(root, 'playground/physics.js')});
      await page.evaluate(() => {
        window.__closed = 0;
        window.__input = document.querySelector('#search-input');
        window.__input.value = '保留这些字';
        window.__focus = document.querySelector('#appearance-btn');
        window.__focus.focus();
        window.LttoPhysics.open({ onClose() { window.__closed++; } });
      });
      await page.waitForSelector('#ltto-physics[open]');
    };
    for (const [width, height, look] of [[1280,800,'art'], [320,640,'winter'], [740,340,'spring'], [390,844,'summer'], [1024,768,'autumn']]) {
      await page.setViewportSize({width,height});
      await page.evaluate(look => {
        localStorage.setItem('blog_appearance',look);
        localStorage.setItem('dark_mode_active',String(!['summer','winter'].includes(look)));
        localStorage.setItem('blog_copy_mode',look==='autumn' ? 'poetic' : 'plain');
      },look);
      await page.reload();
      if (width===390) await page.evaluate(() => {
        Object.defineProperty(navigator,'maxTouchPoints',{value:1});
        window.DeviceOrientationEvent = {requestPermission:async () => 'granted'};
      });
      await launch();
      assert.ok(await page.locator('.lt-physics-piece').count() >= 8, 'empty blog still has enough pieces');
      assert.equal(await page.locator('#ltto-physics [id]').count(), 0, 'no cloned source IDs');
      assert.equal(await page.locator('#ltto-physics a,#ltto-physics input:not([type=range])').count(), 0, 'no live form or link in the playground');
      const power = page.locator('[data-physics="power"]');
      await power.press('ArrowRight');
      assert.equal(await power.inputValue(),'105');
      if (width===390) {
        const tilt = page.locator('[data-physics="tilt"]');
        await tilt.click();
        assert.equal(await tilt.getAttribute('aria-pressed'),'true');
        await page.evaluate(() => dispatchEvent(Object.assign(new Event('deviceorientation'),{beta:20,gamma:-30})));
      }
      for (const mode of ['moon','zero','attract','repel','earth']) {
        const button = page.locator('[data-force="' + mode + '"]');
        await button.click();
        assert.equal(await button.getAttribute('aria-pressed'), 'true');
      }
      await page.locator('[data-physics="pause"]').click();
      const point = await page.evaluate(() => {
        const r = document.querySelector('.lt-physics-piece').getBoundingClientRect();
        const x = r.x+r.width/2, y=r.y+r.height/2;
        window.dragged = document.elementFromPoint(x,y).closest('.lt-physics-piece');
        return {x,y,before:window.dragged.style.transform};
      });
      await page.mouse.move(point.x,point.y);
      await page.mouse.down();
      await page.mouse.move(point.x>width/2 ? width*.23 : width*.77,height/3,{steps:5});
      assert.notEqual(await page.evaluate(() => window.dragged.style.transform),point.before,'grabbed piece moves');
      await page.mouse.up();
      assert.ok(await page.evaluate(() => [...document.querySelectorAll('#ltto-physics button:not([hidden])')].every(button => {
        const box = button.getBoundingClientRect();
        return box.x >= -1 && box.right < innerWidth + 1 && box.y >= -1 && box.bottom < innerHeight + 1;
      })), 'toolbar must stay on screen at ' + width);
      if (process.env.PHYSICS_PREVIEW) await page.screenshot({path:path.join(process.env.PHYSICS_PREVIEW, 'physics-' + width + '.png')});
      if (width === 1280) await page.locator('[data-physics="rewind"]').click();
      else await page.keyboard.press('Escape');
      await page.waitForSelector('#ltto-physics', {state:'detached'});
      assert.deepEqual(await page.evaluate(() => [window.__closed, window.__input === document.querySelector('#search-input'), window.__input.value, document.activeElement === window.__focus]), [1,true,'保留这些字',true]);
    }
    for (const [width,height] of [[1280,800],[320,640]]) {
      await page.setViewportSize({width,height});
      await page.evaluate(()=>localStorage.setItem('blog_copy_mode','plain'));
      await page.goto(origin);
      await page.evaluate(()=>window.LttoPlay.open('pixel'));
      await page.waitForSelector('[data-companion=pixel] canvas');
      const control=page.locator('[data-pet=play]');
      if ((await control.textContent())==='开始跑酷') await control.click();
      await page.waitForSelector('[data-companion=pixel] canvas[data-pose=jump]');
      await control.click();
      const paused=await page.locator('[data-companion=pixel] canvas').getAttribute('style');
      await page.waitForTimeout(100);
      assert.equal(await page.locator('[data-companion=pixel] canvas').getAttribute('style'),paused);
      await control.click();
      if (process.env.PHYSICS_PREVIEW) await page.screenshot({path:path.join(process.env.PHYSICS_PREVIEW,'jump-'+width+'.png')});
      await page.evaluate(()=>window.LttoPlay.open('cat'));
      await page.waitForSelector('[data-companion=cat] canvas[data-pose=sleep]');
      assert.equal(await page.locator('[data-companion=pixel]').count(),0);
      if ((await control.textContent())==='跟着我') await control.click();
      if (process.env.PHYSICS_PREVIEW) await page.screenshot({path:path.join(process.env.PHYSICS_PREVIEW,'cat-'+width+'.png')});
      const tools = await page.locator('.companion-tools').boundingBox();
      const fab = await page.locator('#play-open').boundingBox();
      assert.ok(tools.x+tools.width<=fab.x,'toolbar leaves menu accessible at '+width);
      await page.mouse.move(70,height*.5);
      await page.waitForSelector('[data-companion=cat] canvas[data-pose=run]');
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.ltto-companion').count(),0);
      await page.evaluate(()=>window.LttoPlay.open('cat'));
      await page.locator('.companion-tools a').click();
      await page.waitForSelector('#garden-move-cat');
      const gardenSave=()=>page.evaluate(()=>localStorage.getItem('ltto.garden.v1'));
      const before=await gardenSave();
      const guest=page.locator('.garden-cell[aria-label*=小猫]');
      const initial=await guest.getAttribute('aria-label');
      await page.locator('#garden-move-cat').click();
      assert.notEqual(await guest.getAttribute('aria-label'),initial);
      assert.equal(await gardenSave(),before,'guest must not touch garden save');
      if (process.env.PHYSICS_PREVIEW) await page.screenshot({path:path.join(process.env.PHYSICS_PREVIEW,'garden-'+width+'.png')});
      const next=await guest.getAttribute('aria-label');
      await guest.click();
      assert.notEqual(await guest.getAttribute('aria-label'),next,'cat gets out of the way');
      assert.equal(JSON.parse(await gardenSave()).items.length,JSON.parse(before).items.length+1);
    }
    await page.goto(origin);
    await launch();
    await page.evaluate(() => {
      const stage = document.querySelector('.lt-physics-stage');
      window.__still=performance.now();
      new MutationObserver(()=>{window.__still=performance.now();}).observe(stage,{subtree:true,attributes:true,attributeFilter:['style']});
    });
    await page.locator('[data-force=earth]').click();
    await page.waitForFunction(()=>performance.now()-window.__still>400,null,{timeout:9000});
    await page.locator('[data-physics=close]').click();
    assert.deepEqual(errors, []);
    console.log('Physics, five themes, small screens, all forces, dragging, tilt, rewind, original DOM preservation, companions and garden saves passed.');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
