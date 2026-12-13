/* 只从本地文件响应请求，真实浏览器检查天气体验和音频释放。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const root = path.resolve(__dirname, '../frontend');
const origin = 'http://127.0.0.1:8765';
const pages = { '/': 'BLOG.html', '/lab': 'LAB.html', '/herb': 'HERB.html', '/vocab': 'VOCAB.html', '/personal': 'personal.html', '/library': 'library.html' };

async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
    args: ['--no-proxy-server']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 840 } });
    const sounds = [], errors = [];
    let rejectAudio = false;
    page.setDefaultTimeout(7500);
    await page.addInitScript(() => {
      // 观察实际懒加载的混音器，无需在网页上公开调试接口。
      Object.defineProperty(window, 'LttoSound', { configurable: true, set(api) {
        const Base = api.SoundEngine;
        api.SoundEngine = class extends Base {
          constructor(options) { super(options); window.testSound = this; }
        };
        Object.defineProperty(window, 'LttoSound', { configurable: true, value: api });
      } });
    });
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { code: 0, msg: 'ok', data: url.pathname.endsWith('/site-config') ? {} : [] } });
      const file = path.resolve(root, pages[url.pathname] || decodeURIComponent(url.pathname.slice(1)));
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404 });
      if (file.endsWith('.mp3')) sounds.push(url.pathname);
      if (file.endsWith('.mp3') && rejectAudio) return route.fulfill({ status: 503 });
      return route.fulfill({ path: file });
    });
    const time = value => page.locator('#weather-time').evaluate((slider, hour) => {
      slider.value = hour;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
    const snapshot = () => page.evaluate(() => ({
      appearance: BlogAppearance.current, tone: document.documentElement.dataset.tone,
      dark: document.body.classList.contains('dark-theme'), scheme: document.documentElement.style.colorScheme,
      stored: [localStorage.blog_appearance, localStorage.dark_mode_active, localStorage['ltto.sound.v2']]
    }));
    for (const route of Object.keys(pages)) {
      await page.goto(origin + route);
      const initial = await snapshot();
      assert.equal(await page.evaluate(() => !!window.LttoWeather || !!window.LttoSound), false);
      if (route === '/') {
        await page.click('.play-quick [data-play=weather]');
        await page.click('[data-weather-season=winter]');
      } else {
        await page.evaluate(() => LttoPlay.open('weather', { season: 'winter' }));
      }
      assert.equal(await page.isVisible('#play-open'), false);
      assert.equal(await page.isVisible('aside[aria-label="时间与天气"]'), true);
      assert.equal((await snapshot()).appearance, 'winter');
      await time(23.75);
      assert.equal((await snapshot()).dark, true);
      assert.equal(await page.locator('#weather-time').getAttribute('aria-valuetext'), '23:45');
      await time(12);
      assert.equal((await snapshot()).dark, false);
      assert.deepEqual((await snapshot()).stored, initial.stored);
      if (route === '/') {
        for (const season of ['art', 'spring', 'summer', 'autumn', 'winter']) {
          await page.click('[data-weather-season="' + season + '"]');
          assert.equal((await snapshot()).appearance, season);
        }
        await page.locator('#weather-time').press('End');
        assert.equal(await page.locator('#weather-time').inputValue(), '24');
        await page.locator('#weather-time').press('Home');
        assert.equal(await page.locator('#weather-time').inputValue(), '0');
        if (process.env.WEATHER_PREVIEW) await page.screenshot({ path: path.join(os.tmpdir(), 'weather-preview.png') });
        await page.click('#weather-fold');
        assert.equal(await page.isVisible('#weather-rain'), false);
        await page.click('#weather-fold');
        await page.click('#weather-clear');
        for (const key of ['rain', 'wind', 'leaves', 'snow']) {
          assert.equal(await page.inputValue('#weather-' + key), '0');
          await page.locator('#weather-' + key).press('End');
        }
        assert.equal(sounds.length, 0);
        assert.equal(await page.evaluate(() => !!window.testSound), false);
        await page.click('#weather-audio');
        await page.waitForFunction(() => window.testSound?.state === 'playing' && !testSound.pendingLoads && !testSound.queue.length);
        assert.ok(sounds.length > 0 && sounds.length <= 3);
        assert.ok(sounds.every(url => url.startsWith('/games/sound/audio/')));
        await page.click('[data-weather-season=summer]');
        await page.waitForFunction(() => testSound.active.has('crickets'));
        await time(12);
        await page.waitForFunction(() => testSound.active.has('ocean'));
        await page.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: true });
          document.dispatchEvent(new Event('visibilitychange'));
        });
        assert.equal(await page.evaluate(() => testSound.getDiagnostics().activeSources), 0);
        await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
        assert.equal(await page.evaluate(() => testSound.desired), false);
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => testSound.getDiagnostics().contextState === 'closed');
        assert.equal(await page.evaluate(() => testSound.getDiagnostics().cacheBytes), 0);
        await page.evaluate(() => {
          window.closedCount = 0;
          LttoWeather.open({ onClose: () => window.closedCount++, season: 'autumn' });
          LttoWeather.open({ season: 'summer' });
          LttoWeather.close(); LttoWeather.close();
        });
        assert.equal(await page.evaluate(() => window.closedCount), 1);
        await page.emulateMedia({ reducedMotion: 'reduce' });
        await page.setViewportSize({ width: 320, height: 570 });
      } else {
        const box = await page.locator('#weather-panel').boundingBox();
        assert.ok(box.x >= 0 && box.x + box.width <= 320 && box.y >= 0 && box.y + box.height <= 570);
        if (route === '/lab' && process.env.WEATHER_PREVIEW) await page.screenshot({ path: path.join(os.tmpdir(), 'weather-phone.png') });
        if (route === '/lab') {
          assert.equal(await page.evaluate(async () => {
            const canvas = document.querySelector('#weather-sky canvas');
            const drawing = canvas.toDataURL();
            await new Promise(resolve => setTimeout(resolve, 200));
            return drawing === canvas.toDataURL() && canvas.width * canvas.height < 1_210_000;
          }), true);
          rejectAudio = true;
          await page.click('#weather-audio');
          await page.waitForFunction(() => window.testSound?.state === 'error');
          rejectAudio = false;
          await page.click('#weather-audio');
          await page.waitForFunction(() => testSound.state === 'playing');
        }
        await page.click('#weather-fold');
        await page.click('#weather-close');
      }
      assert.deepEqual(await snapshot(), initial);
      assert.equal(await page.locator('#weather-panel, #weather-sky').count(), 0);
      assert.equal(await page.evaluate(() => !LttoWeather.active), true);
      assert.equal(await page.isVisible('#play-open'), true);
      if (route === '/library') {
        await page.evaluate(() => {
          LttoWeather.open({ season: 'winter' });
          BlogAppearance.apply('spring');
        });
        assert.equal(await page.evaluate(() => !LttoWeather.active && BlogAppearance.current === 'spring' && localStorage.blog_appearance === 'spring'), true);
        await page.evaluate(() => LttoWeather.open({ season: 'art' }));
        await time(13);
        await page.evaluate(() => document.querySelector('#theme-btn').click());
        assert.equal(await page.evaluate(() => !LttoWeather.active && BlogAppearance.current === 'spring' && localStorage.dark_mode_active === 'true'), true);
      }
      console.log(route, 'ok');
    }
    assert.deepEqual(errors, []);
    console.log('天气测试通过，含加载失败重试共', sounds.length, '次录音请求');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
