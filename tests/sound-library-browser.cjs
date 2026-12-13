/* 本地真实浏览器验证：离线预览、录音解码、加载范围、资源释放。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const origin = process.env.LEISURE_ORIGIN || 'http://127.0.0.1:8765';
const out = process.env.LEISURE_OUTPUT || path.join(os.tmpdir(), 'ltto-sound-library');
const checks = [], errors = [], requests = [], signals = [];
const check = (condition, message) => { assert.ok(condition, message); checks.push(message); };

async function run() {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'), args: ['--no-proxy-server'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
  await context.addInitScript(() => {
    // 仅测试拦截构造，产品不暴露调试接口。
    Object.defineProperty(window, 'LttoSound', { configurable: true, set(api) {
      const Engine = api.SoundEngine;
      api.SoundEngine = class extends Engine { constructor(...args) { super(...args); window.__soundTestEngine = this; } };
      Object.defineProperty(window, 'LttoSound', { configurable: true, writable: true, value: api });
    } });
  });
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.url().includes('/sound/audio/')) requests.push(request.url()); });
  try {
    await page.goto(origin + '/games/sound/index.html');
    await page.waitForLoadState('networkidle');
    const count = await page.evaluate(() => LttoSound.CATALOG.length);
    check(count >= 25, 'At least 25 catalog sounds are available');
    check(requests.length === 0, 'Initial page requests zero audio files');
    check(await page.evaluate(() => __soundTestEngine.getDiagnostics().contextState === 'none'), 'No AudioContext is created before play');
    check(await page.locator('[data-level]').count() === count, 'Every sound has a volume slider');

    await page.locator('#play-toggle').click();
    await page.waitForFunction(() => __soundTestEngine.state === 'playing' && __soundTestEngine.getDiagnostics().pendingLoads === 0 && __soundTestEngine.getDiagnostics().queuedLoads === 0);
    let stats = await page.evaluate(() => __soundTestEngine.getDiagnostics());
    const selected = await page.evaluate(() => Object.values(__soundTestEngine.getMix().tracks).filter(v => v > 0).length);
    check(stats.activeSources === selected, 'Playback only starts selected recordings');
    check(requests.length === selected, 'Only selected recordings are downloaded');
    check(stats.activeBufferBytes < 25 * 1048576, 'Default mix decoded PCM stays under 25 MiB');
    await page.locator('#play-toggle').click();
    await page.waitForFunction(() => __soundTestEngine.getDiagnostics().contextState === 'suspended');
    stats = await page.evaluate(() => __soundTestEngine.getDiagnostics());
    check(stats.activeSources === 0 && stats.retiringSources === 0, 'Pause releases every live source');

    await page.locator('#sound-search').fill('不存在的声音xyz');
    check(await page.locator('#empty-library').isVisible(), 'Search has a visible empty state');
    await page.locator('#reset-filters').click();
    await page.locator('[data-category="desk"]').click();
    const deskCount = await page.evaluate(() => LttoSound.CATALOG.filter(s => s.category === 'desk').length);
    check(await page.locator('[data-track]:visible').count() === deskCount, 'Category filter matches catalog');
    await page.locator('[data-category="all"]').click();
    await page.locator('#selected-filter').click();
    check(await page.locator('[data-track]:visible').count() === selected, 'Selected-only filter shows the mix');
    await page.locator('#selected-filter').click();
    await page.locator('#clear-mix').click();
    await page.locator('[data-solo="keyboard"]').click();
    await page.waitForFunction(() => __soundTestEngine.active.has('keyboard'));
    check(await page.evaluate(() => Object.values(__soundTestEngine.getMix().tracks).every(v => v === 0)), 'Solo audition never changes the empty recipe');
    await page.locator('#save-mix').click();
    check(await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem(LttoSound.STORAGE_KEY)).tracks).every(v => v === 0)), 'Saving during solo preserves the recipe, not the audition');
    await page.locator('#exit-solo').click();
    await page.waitForFunction(() => __soundTestEngine.getDiagnostics().contextState === 'suspended');
    check(await page.locator('#solo-panel').isHidden(), 'Exiting solo restores the silent recipe');

    await page.locator('[data-toggle="keyboard"]').click();
    await page.locator('#play-toggle').click();
    await page.waitForFunction(() => __soundTestEngine.active.has('keyboard'));
    await page.locator('#keyboard-level').fill('0');
    await page.waitForFunction(() => __soundTestEngine.getDiagnostics().contextState === 'suspended');
    check(await page.evaluate(() => __soundTestEngine.state === 'paused'), 'Removing the final layer pauses audio and timer');
    await page.locator('[data-toggle="keyboard"]').click();
    await page.locator('#play-toggle').click();
    await page.waitForFunction(() => __soundTestEngine.active.has('keyboard'));
    await page.locator('#restore-mix').click();
    await page.waitForFunction(() => __soundTestEngine.getDiagnostics().contextState === 'suspended');
    check(await page.evaluate(() => __soundTestEngine.state === 'paused'), 'Restoring an empty recipe pauses audio');

    await page.locator('[data-preset="coast"]').click();
    await page.locator('#rain-level').focus(); await page.keyboard.press('ArrowRight');
    check(await page.locator('#rain-level').inputValue() === '1', 'Native volume slider supports keyboard adjustment');
    await page.locator('#save-mix').click();
    await page.reload(); await page.locator('#restore-mix').click();
    check(await page.locator('#rain-level').inputValue() === '1', 'New recipe survives reload');

    await page.evaluate(() => {
      localStorage.removeItem(LttoSound.STORAGE_KEY);
      localStorage.setItem('ltto.sound.v1', JSON.stringify({ version: 1, master: 33, tracks: { rain: 70, ocean: 20, wind: 10, fire: 30 } }));
    });
    await page.reload(); await page.locator('#restore-mix').click();
    check(await page.locator('#master-level').inputValue() === '33' && await page.locator('#rain-level').inputValue() === '70', 'Legacy four-track recipe migrates in the actual UI');
    await page.locator('[data-preset="morning"]').click();
    await page.locator('#sleep-timer').selectOption('15');
    await page.locator('#play-toggle').click();
    await page.waitForFunction(() => __soundTestEngine.state === 'playing');
    await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 16 * 60000; });
    await page.waitForFunction(() => __soundTestEngine.state === 'paused', null, { timeout: 3000 });
    check((await page.locator('#play-status').textContent()).includes('定时结束'), 'Timer stops at wall-clock deadline');
    await page.locator('#sleep-timer').selectOption('0');

    await page.locator('#clear-mix').click();
    await page.route('**/sound/audio/rain.mp3', route => route.fulfill({ status: 503, body: 'Test unavailable' }));
    await page.locator('[data-solo="rain"]').click();
    await page.waitForFunction(() => __soundTestEngine.state === 'error');
    check(await page.locator('[data-track="rain"] .sound-track-retry').isVisible(), 'Failed recording offers an explicit retry');
    await page.unroute('**/sound/audio/rain.mp3');
    await page.locator('[data-track="rain"] .sound-track-retry').click();
    await page.waitForFunction(() => __soundTestEngine.active.has('rain'));
    check(await page.locator('[data-track="rain"] .sound-track-retry').isHidden(), 'Real file retry recovers without page reload');
    await page.locator('#exit-solo').click();
    await page.waitForFunction(() => __soundTestEngine.getDiagnostics().contextState === 'suspended');

    await page.route('**/sound/audio/boat.mp3', async route => {
      await new Promise(resolve => setTimeout(resolve, 200));
      await route.continue().catch(() => {});
    });
    await page.locator('[data-solo="boat"]').click();
    await page.waitForFunction(() => __soundTestEngine.getDiagnostics().pendingLoads > 0);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForFunction(() => __soundTestEngine.getDiagnostics().contextState === 'suspended' && __soundTestEngine.getDiagnostics().pendingLoads === 0);
    await page.waitForTimeout(250);
    check(await page.evaluate(() => __soundTestEngine.active.size === 0 && !__soundTestEngine.desired), 'Hidden page cancels loading and cannot start late audio');
    await page.unroute('**/sound/audio/boat.mp3');
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    check(await page.evaluate(() => __soundTestEngine.state === 'paused'), 'Returning to the tab does not autoplay');
    await page.locator('#exit-solo').click();

    // 原生解码逐条检查；这证明文件和信号有效，不代替主观试听。
    const catalog = await page.evaluate(() => LttoSound.CATALOG.map(({ id, src }) => ({ id, src })));
    for (const sound of catalog) {
      const metrics = await page.evaluate(async ({ id, src }) => {
        const context = new OfflineAudioContext(2, 1, 32000);
        const response = await fetch(src);
        if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`);
        const buffer = await context.decodeAudioData(await response.arrayBuffer());
        let peak = 0, squared = 0, nonfinite = 0, seam = 0;
        for (let c = 0; c < buffer.numberOfChannels; c++) {
          const data = buffer.getChannelData(c);
          for (const sample of data) { if (!Number.isFinite(sample)) nonfinite++; peak = Math.max(peak, Math.abs(sample)); squared += sample * sample; }
          seam = Math.max(seam, Math.abs(data[0] - data[data.length - 1]));
        }
        return { id, duration: buffer.duration, channels: buffer.numberOfChannels, sampleRate: buffer.sampleRate, bytes: buffer.length * buffer.numberOfChannels * 4, peak, rms: Math.sqrt(squared / (buffer.length * buffer.numberOfChannels)), nonfinite, seam };
      }, sound);
      signals.push(metrics);
      check(metrics.duration > 1 && metrics.duration <= 60, `${sound.id}: useful bounded duration`);
      check(metrics.nonfinite === 0 && metrics.rms > 0.0001, `${sound.id}: finite non-silent recording`);
      check(metrics.peak < 0.95, `${sound.id}: no digital clipping`);
      check(metrics.seam < 0.04, `${sound.id}: no large sample jump at loop boundary`);
    }

    // 在真正的 AudioContext 中轮流播放全库，确认缓存随切换被回收。
    for (const sound of catalog) {
      await page.evaluate(id => { __soundTestEngine.setSolo(id); return __soundTestEngine.play(); }, sound.id);
      await page.waitForFunction(id => __soundTestEngine.active.has(id), sound.id);
    }
    await page.evaluate(() => __soundTestEngine.pause());
    stats = await page.evaluate(() => __soundTestEngine.getDiagnostics());
    check(stats.activeSources === 0 && stats.pendingLoads === 0, 'Whole-catalog exploration leaves no active loads or voices after pause');
    check(stats.inactiveCacheBytes <= 24 * 1048576, 'Decoded inactive cache stays at or below 24 MiB after exploring library');
    check(errors.length === 0, `No browser errors: ${errors.join('; ')}`);
    await page.screenshot({ path: path.join(out, 'sound-desktop.png'), fullPage: true });
  } finally {
    fs.writeFileSync(path.join(out, 'browser-report.json'), JSON.stringify({ checks, errors, signals, requests }, null, 2));
    await context.close(); await browser.close();
  }
  console.log(JSON.stringify({ checks: checks.length, errors, recordings: signals.length, out }));
}
run().catch(error => { console.error(error); process.exitCode = 1; });
