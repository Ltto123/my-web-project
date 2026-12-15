// 本地静态文件和独立的浏览器存储，测试足迹清理、各类入口和建站时间线。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const root = path.resolve(__dirname, '../frontend');
const origin = 'http://127.0.0.1:8765';

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
    args: ['--disable-background-networking', '--no-proxy-server']
  });
  try {
    const page = await browser.newPage({ reducedMotion:'reduce' });
    const errors = [];
    page.setDefaultTimeout(4500);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/')) {
        const data = url.pathname.endsWith('/posts') ? { posts:[], total:0, total_pages:1 } : {};
        return route.fulfill({ json:{ code:0, data } });
      }
      const file = path.resolve(root, url.pathname === '/' ? 'BLOG.html' : '.' + url.pathname);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status:404});
      return route.fulfill({ path:file });
    });
    const open = async id => {
      await page.locator('#play-open').click();
      await page.locator('.play-menu [data-play="' + id + '"]').click();
      await page.waitForSelector('.play-' + id + '[open]');
    };
    const close = async () => {
      await page.keyboard.press('Escape');
      await page.waitForSelector('dialog[open]', { state:'detached' });
    };
    await page.goto(origin);
    assert.equal(await page.evaluate(() => !!window.LttoTrail), false);
    const recent = await page.evaluate(() => {
      const now = Date.now();
      localStorage.setItem('ltto.visit.card', now - 1000);
      localStorage.setItem('ltto.visit.personal', now - 10000);
      localStorage.setItem('ltto.arcade.meta.v2.recent.sound', now - 5000);
      localStorage.setItem('ltto.arcade.meta.v2.recent.tree', now - 3000);
      localStorage.setItem('ltto.arcade.meta.v2.best.2048', '123');
      localStorage.setItem('ltto.arcade.meta.v2.recent.sand', 'Infinity');
      localStorage.setItem('ltto.arcade.meta.v2.recent.pelican', now + 86400000);
      localStorage.setItem('ltto.visit.cat', 'not a date');
      localStorage.setItem('ltto.visit.unknown', now);
      return String(now - 5000);
    });
    await open('trail');
    assert.equal(await page.locator('.trail-map [data-stop]').count(), 25);
    assert.equal(await page.locator('.trail-map .visited').count(), 5);
    assert.equal(await page.locator('[data-stop=tree].visited').getAttribute('href'), '/games/tree/index.html');
    assert.equal(await page.locator('[data-stop=tree]').textContent(), '心愿圣诞树');
    assert.equal(await page.locator('[data-stop=herb]').getAttribute('href'), '/herb');
    assert.equal(await page.locator('[data-stop=sound]').getAttribute('href'), '/games/sound/index.html');
    await page.locator('.trail-clear').click();
    await page.locator('.trail-ask button').first().click();
    assert.equal(await page.locator('.trail-map .visited').count(), 5);
    await page.locator('.trail-clear').click();
    await page.locator('.trail-ask [data-confirm]').click();
    assert.equal(await page.locator('.trail-map .visited').count(), 0);
    assert.deepEqual(await page.evaluate(() => [
      localStorage.getItem('ltto.visit.card'), localStorage.getItem('ltto.visit.unknown') !== null,
      localStorage.getItem('ltto.arcade.meta.v2.recent.sound'), localStorage.getItem('ltto.arcade.meta.v2.best.2048')
    ]), [null,true,recent,'123']);
    await close();
    await open('trail');
    assert.equal(await page.locator('.trail-map .visited').count(), 0);
    await page.locator('[data-stop=history]').click();
    await page.waitForSelector('.play-history[open]');
    const dates = await page.locator('.trail-timeline time').allTextContents();
    assert.equal(dates.length, 9);
    assert.deepEqual(dates, [...dates].sort().reverse());
    await page.locator('.trail-timeline summary').last().click();
    assert.equal(await page.locator('.trail-timeline details[open]').count(), 1);
    await page.locator('.trail-timeline details[open] a').click();
    await page.waitForSelector('dialog[open]', {state:'detached'});
    await page.setViewportSize({ width:320, height:620 });
    for (const look of ['art','spring','summer','autumn','winter']) {
      for (const dark of [true,false]) {
        await page.evaluate(([look, dark]) => {
          localStorage.setItem('blog_appearance', look);
          localStorage.setItem('dark_mode_active', dark);
        }, [look,dark]);
        await page.goto(origin);
        for (const id of ['trail','history']) {
          await open(id);
          assert.ok(await page.locator('.play-' + id).evaluate(node => node.scrollWidth <= node.clientWidth &&
            [...node.querySelectorAll('summary,a,button')].every(item => !item.offsetHeight || item.offsetHeight >= 42)),
            id + ' ' + look + ' mobile layout');
          await close();
        }
      }
    }
    await open('trail');
    await page.locator('[data-stop=home]').click();
    await page.waitForURL(origin + '/#journal');
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.deepEqual(errors, []);
    console.log('Trail passed: local storage, selective reset, links, interactive timeline, 5 looks × 2 tones.');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
