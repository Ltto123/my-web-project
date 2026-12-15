// 只使用本地文件，隔离浏览器存储。检查寻路、动作、存档隔离和停绘。
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ||
  path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));

async function run() {
  const root = path.resolve(__dirname, '../frontend');
  const origin = 'http://127.0.0.1:8991';
  const url = origin + '/games/garden/index.html';
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ||
      path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
    args: ['--no-proxy-server', '--disable-background-networking']
  });
  try {
    const page = await browser.newPage({viewport:{width:1280,height:900}, hasTouch:true});
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const u = new URL(route.request().url());
      const file = path.resolve(root, '.' + u.pathname);
      if (u.origin !== origin || !file.startsWith(root + path.sep)) {
        errors.push(u.origin);
        return route.abort();
      }
      return route.fulfill({path:file});
    });
    await page.addInitScript(() => {
      const proto = CanvasRenderingContext2D.prototype;
      const clear = proto.clearRect;
      window.drawn = 0;
      proto.clearRect = function(...args) {
        if (this.canvas.id === 'garden-life') window.drawn++;
        return clear.apply(this, args);
      };
    });
    const save = () => page.evaluate(() => localStorage.getItem('ltto.garden.v1'));
    const cell = i => page.locator('.garden-cell').nth(i);
    const dog = page.locator('#garden-life');
    const mood = action => page.waitForFunction(action =>
      document.getElementById('garden-life').dataset.mood === action, action);
    const settled = async () => {
      await page.waitForTimeout(65);
      const before = await page.evaluate(() => drawn);
      await page.waitForTimeout(300);
      assert.equal(await page.evaluate(() => drawn), before);
    };

    await page.goto(url);
    const initial = await save();
    await page.waitForFunction(() => drawn >= 2);
    await page.evaluate(() => {
      const layer = document.getElementById('garden-life');
      window.steps = [];
      new MutationObserver(() => steps.push(+layer.dataset.cell))
        .observe(layer, {attributes:true, attributeFilter:['data-cell']});
    });
    // 从 (4,3) 绕过 (5,3) 的椅子并避开上方的茶桌。
    await cell(30).click();
    await mood('walk');
    await mood('happy');
    assert.equal(await dog.getAttribute('data-cell'), '30');
    assert.deepEqual(await page.evaluate(() => steps), [36,37,38,30]);
    await page.click('#fetch-tool');
    await cell(36).click();
    await mood('run');
    await mood('fetch');
    await mood('happy');
    assert.equal(await dog.getAttribute('data-cell'), '30');
    assert.match(await page.innerText('#garden-status'), /叼回来/);
    await page.click('#treat-tool');
    await mood('eat');
    await page.click('#cuddle-tool');
    await mood('happy');
    await page.click('#garden-rest');
    await settled();
    await page.click('#garden-rest');
    await page.waitForFunction(() => ['walk','sniff','beg','sleep'].includes(document.getElementById('garden-life').dataset.mood));
    assert.equal(await save(), initial);
    console.log('PASS walk around obstacles, retrieve, pet, feed, rest and free play');

    const hide = value => page.evaluate(value => {
      Object.defineProperty(document, 'hidden', {configurable:true,get:()=>value});
      document.dispatchEvent(new Event('visibilitychange'));
    }, value);
    await hide(true);
    await settled();
    await hide(false);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.setViewportSize({width:320,height:720});
    for (const theme of ['spring','summer','autumn','winter','art']) {
      await page.evaluate(theme => document.documentElement.dataset.appearance = theme, theme);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await page.tap('#walk-tool');
    await cell(1).tap();
    await mood('sniff');
    await cell(28).focus();
    await page.keyboard.press('Enter');
    assert.equal(await dog.getAttribute('data-cell'), '28');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'walk-tool');
    await settled();
    assert.equal(await save(), initial);
    await page.tap('[data-item="tree"]');
    await cell(28).tap();
    assert.notEqual(await dog.getAttribute('data-cell'), '28');
    assert.equal(JSON.parse(await save()).items.length, JSON.parse(initial).items.length + 1);
    console.log('PASS mobile touch, keyboard, reduced motion, background pause and placement');

    await page.goto(url + '#guest=cat');
    await page.reload();
    await page.waitForSelector('#garden-move-cat');
    await page.tap('#walk-tool');
    const cat = page.locator('.garden-cell[aria-label*=小猫]');
    const oldCat = await cat.getAttribute('aria-label');
    const withCat = await save();
    await cat.tap();
    await mood('beg');
    await page.tap('#garden-move-cat');
    assert.notEqual(await cat.getAttribute('aria-label'), oldCat);
    assert.equal(await save(), withCat);
    await page.evaluate(() => {
      const saved=GardenCore.createGarden();
      saved.items=saved.items.filter(item=>item.y*8+item.x!==27);
      for(const [x,y] of [[3,3],[4,2],[4,4]]) {
        GardenCore.act(saved,{mode:'place',itemType:'mint',x,y});
      }
      localStorage.setItem(GardenCore.STORAGE_KEY,JSON.stringify(saved));
    });
    const surrounded=await save();
    await page.goto(url);
    await page.reload();
    assert.notEqual(await dog.getAttribute('data-cell'),'28');
    await page.tap('#invite-cat');
    await page.waitForSelector('#garden-move-cat');
    assert.equal(await save(),surrounded);
    assert.deepEqual(errors, []);
    console.log('PASS visiting cat, isolated spawn recovery and local save isolation');
  } finally {
    await browser.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1});
