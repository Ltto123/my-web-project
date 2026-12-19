/* 只从本地文件响应请求，真实浏览器检查天气体验和音频释放。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const root = path.resolve(__dirname, '../frontend');
const origin = 'http://127.0.0.1:8765';
const pages = { '/': 'BLOG.html', '/lab': 'LAB.html', '/herb': 'HERB.html', '/vocab': 'VOCAB.html', '/personal': 'personal.html', '/library': 'library.html' };
const api = '/api/v1/weather/';
const code = 'snow_XY-1234';
const note = '杭州下雪了。<b>分你一点冬天</b>';

function forecast() {
  const current = {
    time: '2026-12-19T17:00', temp: 2, feels: -1, humidity: 87, direction: 45, wind: 3.5, gust: 7.2,
    cloud: 68, visibility: 3.2, pressure: 1020, uv: null, probability: null, precip: 0.2, precipMinutes: 15,
    condition: 'snow'
  };
  const hourly = Array.from({ length: 24 }, (_, i) => ({
    ...current, time: new Date(Date.UTC(2026, 11, 19, 18 + i)).toISOString().slice(0, 16),
    temp: i === 23 ? 6 : 3, condition: i === 0 ? 'sleet' : 'clear',
    probability: i === 0 ? 84 : 0, precipMinutes: 60, precip: i === 0 ? 1.2 : 0
  }));
  const daily = ['2026-12-19', '2026-12-20'].map(date => ({
    date, min: 0, max: 7, sunrise: date + 'T06:48', sunset: date + 'T17:03'
  }));
  return { current, hourly, daily, source: 'Open-Meteo', sourceUrl: 'https://open-meteo.com/',
    attributions: [], observedAt: current.time, stale: false };
}

async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
    args: ['--disable-background-networking', '--no-proxy-server']
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, serviceWorkers: 'block' });
    const sounds = [], errors = [], cards = [], lakeImages = [];
    let rejectAudio = false, weatherRequests = 0, cardReads = 0, nextForecast;
    page.setDefaultTimeout(7500);
    // 让杭州本地时钟与逐时预报样本对齐，定时器和动画仍按实际时间运行。
    await page.clock.setFixedTime(new Date('2026-12-19T17:05:00+08:00'));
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
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      const ok = data => route.fulfill({ json: { code: 0, msg: 'success', data } });
      if (url.pathname === api + 'hangzhou') {
        weatherRequests++;
        const answer = nextForecast;
        nextForecast = undefined;
        return answer ? answer(route, ok) : ok(forecast());
      }
      if (url.pathname === api + 'cards' && route.request().method() === 'POST') {
        cards.push(route.request().postDataJSON());
        return ok({ code, path: '/#weather-card=' + code });
      }
      if (url.pathname === api + 'cards/' + code && route.request().method() === 'GET') {
        cardReads++;
        return ok(cards[0]);
      }
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { code: 0, msg: 'ok', data: url.pathname.endsWith('/site-config') ? {} : [] } });
      const file = path.resolve(root, pages[url.pathname] || decodeURIComponent(url.pathname.slice(1)));
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404 });
      if (url.pathname.startsWith('/assets/weather/')) lakeImages.push(url.pathname);
      if (file.endsWith('.mp3')) sounds.push(url.pathname);
      if (file.endsWith('.mp3') && rejectAudio) return route.fulfill({ status: 503 });
      return route.fulfill({ path: file });
    });
    const range = (key, value) => page.locator('#weather-' + key).evaluate((slider, n) => {
      slider.value = n;
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    }, value);
    const click = key => page.click('#weather-' + key);
    const time = value => range('time', value);
    const group = key => page.click('#weather-custom [data-group="' + key + '"]');
    const season = key => page.click('[data-weather-season="' + key + '"]');
    const fits = async () => {
      const box = await page.locator('#weather-panel').boundingBox();
      const { width, height } = page.viewportSize();
      assert.ok(box && box.x >= -1 && box.x + box.width <= width + 1 && box.y >= -1 && box.y + box.height <= height + 1,
        '天气窗超出视口 ' + JSON.stringify(box));
      assert.ok(await page.locator('#weather-panel').evaluate(p => p.scrollWidth <= p.clientWidth + 1), '天气窗横向溢出');
    };
    const snapshot = () => page.evaluate(() => ({
      appearance: BlogAppearance.current, tone: document.documentElement.dataset.tone,
      dark: document.body.classList.contains('dark-theme'), scheme: document.documentElement.style.colorScheme,
      stored: [localStorage.blog_appearance, localStorage.dark_mode_active, localStorage['ltto.sound.v2']]
    }));
    async function visit(route) {
      const requests = [weatherRequests, lakeImages.length, sounds.length];
      await page.goto(origin + route);
      assert.equal(await page.evaluate(() => !!window.LttoWeather || !!window.LttoSound || !!window.LttoWeatherFX), false);
      assert.deepEqual([weatherRequests, lakeImages.length, sounds.length], requests);
      return snapshot();
    }
    async function closed(initial) {
      await page.locator('#weather-panel').waitFor({ state: 'detached' });
      assert.deepEqual(await snapshot(), initial);
      assert.equal(await page.locator('#weather-shell, #weather-panel, #weather-sky').count(), 0);
      assert.equal(await page.evaluate(() => !LttoWeather.active && !sessionStorage.getItem('ltto.weather.active')), true);
      assert.equal(await page.isVisible('#play-open'), true);
    }
    async function liveWindow() {
      await page.waitForSelector('#weather-hours button[data-index="24"]');
      assert.equal(await page.isVisible('#play-open'), false);
      assert.equal(await page.isVisible('aside[aria-label="时间与天气"]'), true);
      assert.equal(await page.locator('#weather-hours button').count(), 25);
      assert.equal(await page.textContent('#weather-name'), '小雪');
      assert.equal(await page.textContent('#weather-temp'), '2°C');
      assert.match(await page.textContent('#weather-summary'), /体感 -1°C.*湿度 87%.*东北风 3 级/);
      await fits();
    }
    const initial = await visit('/');
    await page.click('.play-quick [data-play=weather]');
    await liveWindow();
    assert.ok(lakeImages.every(name => name.includes('/snow-')), '首次雪天不应额外下载晴天插画');
    if (process.env.WEATHER_PREVIEW) await page.screenshot({ path: path.join(os.tmpdir(), 'weather-preview.png') });
    assert.deepEqual(await snapshot(), initial);
    await click('detail');
    assert.match(await page.textContent('#weather-details'), /06:48.*17:03.*3\.2 km.*15 分钟.*0\.2 mm.*1020 hPa/);
    await click('back');
    await page.click('#weather-hours [data-index="1"]');
    assert.equal(await page.textContent('#weather-name'), '雨夹雪');
    await page.locator('#weather-seek').press('End');
    assert.equal(await page.inputValue('#weather-seek'), '24');
    assert.equal(await page.getAttribute('#weather-seek', 'aria-valuetext'), '2026-12-20 17:00');
    assert.equal(await page.textContent('#weather-temp'), '6°C');
    await click('play');
    await page.waitForFunction(() => Number(document.querySelector('#weather-seek').value) >= 1);
    await click('play');
    assert.match(await page.textContent('#weather-play'), /播放/);
    await click('now');
    assert.equal(await page.inputValue('#weather-seek'), '0');
    await range('seek', 24);
    assert.equal(await page.textContent('#weather-temp'), '6°C');
    await click('fold');
    await page.waitForSelector('#weather-expand');
    assert.match(await page.textContent('#weather-expand'), /小雪/, '收起时不能把明天的晴天当作当前天气');
    await click('expand');
    assert.equal(await page.inputValue('#weather-seek'), '0');
    assert.equal(await page.textContent('#weather-temp'), '2°C');
    assert.equal(weatherRequests, 1);
    await click('walker');
    assert.equal(await page.isVisible('#weather-walker.wx-walking'), true);
    await click('full');
    await page.waitForSelector('#weather-return');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#weather-follow');
    assert.deepEqual(await snapshot(), initial);
    console.log('按需加载、杭州实况、详情、跨日预报与只看风景通过');

    await click('mix');
    await time(23.75);
    assert.equal(await page.getAttribute('#weather-time', 'aria-valuetext'), '23:45');
    assert.deepEqual(await snapshot(), initial);
    const presets = await page.locator('#weather-preset option:not([value=""])').allTextContents();
    assert.ok(presets.length >= 18);
    for (const label of presets) {
      await page.selectOption('#weather-preset', { label });
      assert.equal(await page.textContent('#weather-name'), label);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
    }
    for (const art of ['day', 'night', 'snow-day', 'snow-night']) {
      assert.ok(lakeImages.includes('/assets/weather/' + art + '.webp'), '未能加载西湖背景 ' + art);
    }
    assert.deepEqual(await snapshot(), initial);
    await group(3);
    for (const name of ['art', 'spring', 'summer', 'autumn', 'winter']) {
      await season(name);
      assert.deepEqual(await snapshot(), { ...initial, appearance: name });
    }
    await page.locator('#weather-time').press('End');
    assert.equal(await page.inputValue('#weather-time'), '24');
    await page.locator('#weather-time').press('Home');
    assert.equal(await page.inputValue('#weather-time'), '0');
    await click('clear');
    for (const [i, key] of [[0,'rain'], [0,'wind'], [0,'snow'], [1,'stars'], [2,'leaves']]) {
      await group(i);
      assert.equal(await page.inputValue('#weather-' + key), '0');
      await page.locator('#weather-' + key).press('End');
      assert.equal(await page.inputValue('#weather-' + key), '100');
    }
    assert.equal(sounds.length, 0);
    assert.equal(await page.evaluate(() => !!window.testSound || !!window.LttoSound), false);
    await click('audio');
    await page.waitForFunction(() => window.testSound?.state === 'playing' && !testSound.pendingLoads && !testSound.queue.length);
    assert.ok(sounds.length > 0 && sounds.length <= 3);
    assert.ok(sounds.every(url => url.startsWith('/games/sound/audio/')));
    await group(3);
    await season('summer');
    await time(23);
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
    await closed(initial);
    await page.evaluate(() => {
      window.closedCount = 0;
      LttoWeather.open({ onClose: () => window.closedCount++, season: 'autumn' });
      LttoWeather.open({ season: 'summer' });
      LttoWeather.close(); LttoWeather.close();
    });
    assert.equal(await page.evaluate(() => window.closedCount), 1);
    await closed(initial);
    console.log('五套临时外观、时钟与阅读明暗独立、音频按需加载和释放通过');

    // 让首次天气请求晚于用户操作返回，分别检查写留言和手动调景。
    async function beforeForecast(action) {
      let release;
      const hold = new Promise(resolve => { release = resolve; });
      nextForecast = async (_, ok) => { await hold; return ok(forecast()); };
      try {
        await Promise.all([page.waitForRequest(origin + api + 'hangzhou'), page.click('.play-quick [data-play=weather]')]);
        await action();
      } finally { release(); }
      await page.locator('#weather-hours [data-index="24"]').waitFor({ state: 'attached' });
    }
    await beforeForecast(async () => {
      await click('book');
      await page.fill('#weather-text', note);
      assert.equal(await page.isDisabled('#weather-save'), true, '不能收藏尚未加载的占位景');
      assert.equal(await page.isDisabled('#weather-card button[type=submit]'), true);
    });
    assert.equal(await page.isVisible('#weather-keepsake'), true, '晚到的预报不能打断明信片编辑');
    assert.equal(await page.inputValue('#weather-text'), note);
    await click('follow');
    await liveWindow();
    await click('close');
    await closed(initial);
    await beforeForecast(async () => {
      await click('mix');
      await page.selectOption('#weather-preset', { label: '断桥残雪' });
      await page.selectOption('#weather-sound', 'lake');
      await range('snow', 78);
    });
    assert.equal(await page.inputValue('#weather-snow'), '78');
    assert.equal(await page.isVisible('#weather-custom'), true);
    await click('book');
    await page.fill('#weather-text', note);
    const beforeReopen = weatherRequests;
    await click('fold');
    await page.waitForSelector('#weather-expand');
    await page.click('.play-quick [data-play=weather]');
    await page.waitForSelector('#weather-shell[open]');
    assert.equal(await page.isVisible('#weather-keepsake'), true, '从原入口展开时应保留编辑进度');
    assert.equal(await page.inputValue('#weather-text'), note);
    assert.equal(await page.inputValue('#weather-snow'), '78');
    assert.equal(await page.inputValue('#weather-sound'), 'lake');
    assert.equal(weatherRequests, beforeReopen);
    await click('save');
    assert.equal(await page.locator('#weather-list img, #weather-list b').count(), 0);
    await page.click('#weather-card button[type="submit"]');
    await page.waitForSelector('#weather-link');
    const url = await page.inputValue('#weather-link');
    assert.equal(url, origin + '/#weather-card=' + code);
    assert.equal(cards.length, 1);
    assert.equal(cards[0].scene.snow, 78);
    assert.equal(cards[0].scene.sound, 'lake');
    assert.equal(cards[0].text, note);
    assert.deepEqual(Object.keys(cards[0]).sort(), ['scene','text']);
    assert.deepEqual(Object.keys(cards[0].scene).sort(),
      'hour daylight season sound direction sun cloud sunset stars moon rainbow rain snow cover wind fog haze lightning leaves petals aurora meteors flies lanterns dust blueSnow lotus'.split(' ').sort());
    await click('mix');
    await click('clear');
    assert.equal(await page.inputValue('#weather-snow'), '0');
    await click('book');
    await page.click('#weather-list button:first-child');
    assert.equal(await page.inputValue('#weather-snow'), '78');
    await click('page');
    assert.equal(await page.isVisible('#weather-sky'), false);
    await click('fold');
    await page.waitForSelector('#weather-expand');
    assert.equal(await page.isVisible('#weather-sky'), false, '收起不能重新打开已关闭的全站天气');
    assert.equal(await page.evaluate(() => sessionStorage.getItem('ltto.weather.active')), null);
    await click('expand');
    assert.equal(await page.getAttribute('#weather-page', 'aria-pressed'), 'false');
    await click('page');
    await click('read');
    await page.waitForSelector('#weather-expand');
    assert.equal(await page.isVisible('#weather-snow'), false);
    assert.equal(await page.locator('#weather-sky').evaluate(s => getComputedStyle(s).pointerEvents), 'none');
    await page.waitForFunction(() => {
      const canvas = document.querySelector('#weather-sky canvas');
      return canvas.width > 1 && canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.some(v => v);
    });
    const before = [weatherRequests, lakeImages.length, sounds.length];
    await page.goto(origin + '/personal');
    await page.waitForSelector('#weather-expand');
    assert.equal(await page.isVisible('#weather-sky'), true);
    assert.deepEqual([weatherRequests, lakeImages.length, sounds.length], before);
    await click('expand');
    assert.equal(await page.inputValue('#weather-snow'), '78');
    await click('book');
    await page.click('#weather-list button:last-child');
    assert.equal(await page.locator('#weather-list button').count(), 0);
    await click('close');
    await closed(initial);
    console.log('延迟响应、收藏恢复、整站覆盖、收起跨页及移除收藏通过');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 320, height: 570 });
    await page.goto(url);
    await page.waitForSelector('#weather-message');
    await fits();
    assert.equal(await page.textContent('#weather-message'), note);
    assert.equal(await page.locator('#weather-message b').count(), 0);
    assert.equal(await page.getAttribute('#weather-panel', 'data-art'), 'snow-night');
    await click('mix');
    assert.equal(await page.inputValue('#weather-snow'), '78');
    assert.equal(await page.inputValue('#weather-sound'), 'lake');
    await click('clear');
    await click('close');
    assert.equal(page.url(), origin + '/');
    assert.deepEqual([cardReads, cards.length, weatherRequests, sounds.length], [1, 1, before[0], before[2]]);
    await closed(initial);
    console.log('短链接只读、明信片纯文本、原天气和声音不变通过');

    for (const route of Object.keys(pages).slice(1)) {
      const prefs = await visit(route);
      if (route === '/herb') {
        nextForecast = r => r.fulfill({ status: 503, json: { detail: '暂时不可用' } });
        await page.evaluate(() => LttoPlay.open('weather'));
        await page.waitForSelector('#weather-error');
        assert.equal(await page.isVisible('#weather-detail'), false);
        nextForecast = (_, ok) => ok({ ...forecast(), stale: true });
        await click('retry');
        await liveWindow();
        assert.match(await page.textContent('#weather-status'), /缓存/);
        assert.equal(await page.isDisabled('#weather-play'), true, '减少动态效果时禁用自动播放');
        assert.equal(await page.isEnabled('#weather-seek'), true);
        await page.locator('#weather-seek').press('ArrowRight');
        assert.equal(await page.inputValue('#weather-seek'), '1');
        assert.equal(await page.textContent('#weather-name'), '雨夹雪');
        await click('mix');
        await group(3);
        await season('winter');
      } else {
        await page.evaluate(() => LttoPlay.open('weather', { season: 'winter' }));
      }
      assert.deepEqual(await snapshot(), { ...prefs, appearance: 'winter' });
      await fits();
      await time(23.75);
      assert.equal(await page.getAttribute('#weather-time', 'aria-valuetext'), '23:45');
      await time(12);
      assert.deepEqual(await snapshot(), { ...prefs, appearance: 'winter' });
      if (route === '/lab') {
        if (process.env.WEATHER_PREVIEW) await page.screenshot({ path: path.join(os.tmpdir(), 'weather-phone.png') });
        assert.equal(await page.evaluate(async () => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const layers = Array.from(document.querySelectorAll('#weather-sky canvas, #weather-lake'));
          const before = layers.map(c => c.toDataURL());
          await new Promise(resolve => setTimeout(resolve, 200));
          return layers.length === 2 && layers.every((c,i) => c.toDataURL() === before[i] && c.width * c.height < 1_210_000);
        }), true);
        rejectAudio = true;
        await click('audio');
        await page.waitForFunction(() => window.testSound?.state === 'error');
        rejectAudio = false;
        await click('audio');
        await page.waitForFunction(() => testSound.state === 'playing');
      }
      await click('fold');
      await fits();
      await click('mini-close');
      await closed(prefs);
      if (route === '/library') {
        await page.evaluate(() => {
          LttoPlay.open('weather', { season: 'winter' });
        });
        await page.waitForSelector('#weather-fold');
        await click('fold');
        await page.evaluate(() => { BlogAppearance.apply('spring'); document.querySelector('#theme-btn').click(); });
        const changed = await snapshot();
        assert.equal(changed.appearance, 'spring');
        assert.equal(changed.dark, !prefs.dark);
        assert.equal(changed.stored[0], 'spring');
        assert.equal(changed.stored[1], String(changed.dark));
        assert.equal(await page.evaluate(() => LttoWeather.active), true);
        await click('expand');
        await time(13);
        await click('close');
        await closed(changed);
      }
      console.log(route, 'ok');
    }
    const prefs = await visit('/');
    await page.click('.play-quick [data-play=weather]');
    await liveWindow();
    assert.equal(lakeImages.some(name => name.includes('-portrait.')), false);
    await click('full');
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.wx-backdrop')).backgroundImage.includes('-portrait.webp'));
    assert.ok(await page.locator('#weather-lake').evaluate(el => el.clientHeight >= innerHeight - 1));
    await click('return');
    async function offlineAt(time) {
      nextForecast = r => r.fulfill({ status: 503, json: { detail: '暂时不可用' } });
      await page.clock.setFixedTime(new Date(time + '+08:00'));
      await Promise.all([page.waitForResponse(origin + api + 'hangzhou'),
        page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))]);
    }
    await offlineAt('2026-12-19T19:05:00');
    await page.waitForSelector('#weather-error');
    assert.equal(await page.locator('#weather-hours button').count(), 23);
    await click('fold');
    assert.match(await page.textContent('#weather-expand'), /缓存/);
    await offlineAt('2026-12-20T00:05:00');
    await page.waitForFunction(() => document.querySelector('#weather-expand').textContent.includes('离线'));
    await click('expand');
    assert.equal(await page.locator('#weather-hours button').count(), 0);
    assert.equal(await page.textContent('#weather-temp'), '');
    await click('mix');
    await page.selectOption('#weather-preset', { label: '西湖灯会' });
    await click('book');
    await click('save');
    await page.clock.setFixedTime(new Date('2026-12-21T00:05:00+08:00'));
    await click('save');
    await page.click('#weather-dates [data-day="2026-12-20"]');
    assert.equal(await page.locator('#weather-list div:visible').count(), 1);
    await click('close');
    await closed(prefs);
    console.log('竖屏全景、缓存跨时段裁剪和过期、天气日历筛选通过');
    assert.deepEqual(errors, []);
    console.log('天气测试通过，含加载失败重试共', sounds.length, '次录音请求');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
