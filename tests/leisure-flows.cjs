/* 真实页面输入、存档恢复与资源生命周期回归。测试配置与用户浏览器隔离。 */
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { instrument } = require('./leisure-browser.cjs');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const origin = process.env.LEISURE_ORIGIN || 'http://127.0.0.1:8765';
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; console.log('PASS ' + label); };
async function run() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'), args: ['--no-proxy-server'] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 920 }, reducedMotion: 'reduce' });
  await context.addInitScript(instrument);
  const errors = [];
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  const gardenSave = () => page.evaluate(() => JSON.parse(localStorage.getItem('ltto.garden.v1')));
  const picture = selector => page.locator(selector).evaluate(canvas => canvas.toDataURL());
  async function hidden(value) {
    await page.evaluate(value => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => value });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => value ? 'hidden' : 'visible' });
      document.dispatchEvent(new Event('visibilitychange'));
    }, value);
  }
  try {
    await page.goto(origin + '/games/garden/index.html');
    const empty = page.locator('.garden-cell').nth(2);
    await page.locator('[data-item="mint"]').click();
    await empty.click();
    check((await gardenSave()).items.some(item => item.x === 2 && item.y === 0 && item.type === 'mint'), 'Garden places selected plant');
    await page.locator('#water-tool').click();
    await empty.click(); await empty.click();
    check((await gardenSave()).items.find(item => item.x === 2 && item.y === 0).waterings === 2, 'Garden watering advances plant');
    const saved = await gardenSave();
    await page.reload();
    check(JSON.stringify(await gardenSave()) === JSON.stringify(saved), 'Garden refresh preserves layout and growth');
    await empty.focus(); await page.keyboard.press('Delete');
    check(!(await gardenSave()).items.some(item => item.x === 2 && item.y === 0), 'Garden keyboard removes selected cell');
    await page.locator('#garden-reset').click(); await page.locator('#reset-cancel').click();
    check(!(await page.locator('#garden-reset-confirm').isVisible()), 'Garden reset can be cancelled');
    check(await page.evaluate(() => __leisure.live.size === 0), 'Garden has no idle animation loop');
    check(await page.locator('[data-item="lamp"]').isDisabled(), 'Garden reward is locked before earned record');
    const peer = await context.newPage();
    await peer.goto(origin + '/games/garden/index.html');
    await page.locator('[data-item="flower"]').click(); await empty.click();
    await peer.waitForFunction(() => document.querySelectorAll('.garden-cell')[2].getAttribute('aria-label').includes('小花'));
    await peer.locator('[data-item="chair"]').click(); await peer.locator('.garden-cell').nth(4).click();
    check((await gardenSave()).items.some(item => item.x === 2 && item.y === 0 && item.type === 'flower') && (await gardenSave()).items.some(item => item.x === 4 && item.y === 0 && item.type === 'chair'), 'Two garden tabs preserve each other’s edits');
    await peer.locator('#garden-reset').click(); await peer.locator('#reset-accept').click();
    await page.locator('[data-item="table"]').click(); await page.locator('.garden-cell').nth(4).click();
    check(!(await gardenSave()).items.some(item => item.x === 2 && item.y === 0) && (await gardenSave()).items.some(item => item.x === 4 && item.y === 0 && item.type === 'table'), 'Old garden tab applies its next edit after peer reset');
    await peer.close();
    await page.goto(origin + '/games/minesweeper/index.html');
    await page.evaluate(() => Arcade.recordBest({ value: 22, mode: 'easy', higherIsBetter: false, label: '22 秒' }));
    await page.goto(origin + '/games/garden/index.html');
    check(await page.locator('[data-item="lamp"]').isEnabled(), 'Earned minesweeper record unlocks garden reward');

    await page.goto(origin + '/games/sand/index.html');
    await page.locator('#pause').click();
    check(await page.evaluate(() => __leisure.live.size === 0), 'Sand pause cancels animation loop');
    await page.locator('#clear').click(); await page.locator('#confirm-action').click();
    // 清空后恢复运行也应在静止时终止循环。
    await page.waitForFunction(() => window.__leisure.live.size === 0);
    const blank = await picture('#sand-canvas');
    await page.locator('[data-material="3"]').click();
    await page.locator('#sand-canvas').focus(); await page.keyboard.press('Space');
    await page.waitForFunction(before => document.getElementById('sand-canvas').toDataURL() !== before, blank, { timeout: 1000 });
    check(await picture('#sand-canvas') !== blank, 'Sand keyboard paints material');
    await page.locator('#step').click();
    check((await page.locator('#motion-state').innerText()).includes('暂停'), 'Sand single-step leaves simulation paused');
    await page.locator('#scene').selectOption('hourglass'); await page.locator('#load-scene').click();
    check(await page.locator('#confirmation').isVisible(), 'Replacing sand scene requests inline confirmation');
    await page.locator('#confirm-action').click();
    check((await page.locator('#scene-name').innerText()).includes('沙漏'), 'Sand example scene loads');
    await hidden(true);
    check(await page.evaluate(() => __leisure.live.size === 0), 'Sand hidden page cancels all frames');
    await hidden(false);
    check(await page.locator('#pause').innerText() === '继续', 'Sand does not auto-resume after return');
    const frameCount = await page.evaluate(() => __leisure.frames);
    await page.waitForTimeout(200);
    check(await page.evaluate(() => __leisure.frames) === frameCount, 'Sand stays idle while paused');

    await page.goto(origin + '/games/sound/index.html');
    check(await page.evaluate(() => __leisure.audio.length === 0), 'Sound does not create context on page load');
    await page.locator('[data-preset="coast"]').click();
    check(await page.locator('#ocean-level').inputValue() === String(await page.evaluate(() => LttoSound.PRESETS.coast.mix.tracks.ocean)), 'Sound preset adjusts actual mix');
    await page.locator('#rain-level').fill('40');
    await page.locator('#save-mix').click();
    const mix = await page.evaluate(() => JSON.parse(localStorage.getItem(LttoSound.STORAGE_KEY)));
    check(mix.tracks.rain === 40, 'Sound saves custom recipe');
    await page.reload(); await page.locator('#restore-mix').click();
    check(await page.locator('#rain-level').inputValue() === '40', 'Sound restores saved recipe after reload');
    await page.locator('#play-toggle').click();
    await page.waitForFunction(() => __leisure.audio.length === 1 && __leisure.audio[0].state === 'running');
    await page.waitForFunction(() => document.getElementById('play-toggle').getAttribute('aria-pressed') === 'true');
    check(await page.locator('#play-toggle').getAttribute('aria-pressed') === 'true', 'Sound starts only after user playback');
    await page.locator('#play-toggle').click();
    await page.waitForFunction(() => __leisure.audio[0].state === 'suspended');
    check(true, 'Sound pause suspends real AudioContext');
    for (let i = 0; i < 12; i++) {
      await page.locator('#play-toggle').click();
      await page.waitForFunction(() => __leisure.audio[0].state === 'running');
      await page.locator('#play-toggle').click();
      await page.waitForFunction(() => __leisure.audio[0].state === 'suspended');
    }
    check(await page.evaluate(() => __leisure.audio.length === 1), 'Repeated playback reuses one context');
    await page.locator('#play-toggle').click();
    await page.waitForFunction(() => __leisure.audio[0].state === 'running');
    await hidden(true);
    await page.waitForFunction(() => __leisure.audio[0].state === 'suspended');
    await hidden(false);
    check(await page.locator('#play-toggle').getAttribute('aria-pressed') === 'false', 'Sound hidden/return remains paused');
    check(await page.evaluate(() => __leisure.live.size === 0), 'Sound has no perpetual visual loop');

    const mobile = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    const phone = await mobile.newPage();
    phone.on('pageerror', error => errors.push(error.message));
    await phone.goto(origin + '/games/garden/index.html');
    await phone.locator('[data-item="flower"]').tap(); await phone.locator('.garden-cell').nth(2).tap();
    check(await phone.evaluate(() => JSON.parse(localStorage.getItem('ltto.garden.v1')).items.some(item => item.x === 2 && item.y === 0 && item.type === 'flower')), 'Garden touch places chosen object');
    await phone.goto(origin + '/games/sand/index.html');
    await phone.locator('#pause').tap();
    await phone.locator('[data-material="3"]').tap();
    const beforeTouch = await phone.locator('#sand-canvas').evaluate(canvas => canvas.toDataURL());
    await phone.locator('#sand-canvas').tap({ position: { x: 40, y: 35 } });
    await phone.waitForFunction(before => document.getElementById('sand-canvas').toDataURL() !== before, beforeTouch, { timeout: 1000 });
    check(await phone.locator('#sand-canvas').evaluate(canvas => canvas.toDataURL()) !== beforeTouch, 'Sand touch paints material');
    await mobile.close();
    check(errors.length === 0, `No page errors: ${errors.join('; ')}`);
  } finally { await context.close(); await browser.close(); }
  console.log(JSON.stringify({ checks, errors }));
}
run().catch(error => { console.error(error); process.exitCode = 1; });
