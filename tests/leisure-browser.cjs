/* 本地静态预览回归；独立浏览器配置，不改用户存档，不访问公网。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const bundled = path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || bundled);
const origin = process.env.LEISURE_ORIGIN || 'http://127.0.0.1:8765';
const output = process.env.LEISURE_OUTPUT || path.join(os.tmpdir(), 'ltto-leisure-preview');
const themes = ['art', 'spring', 'summer', 'autumn', 'winter'];
const slugs = ['garden', 'sand', 'sound', 'tree'];
const checks = [];
const check = (value, label) => { assert.ok(value, label); checks.push(label); };
fs.mkdirSync(output, { recursive: true });

function instrument() {
  const requested = window.requestAnimationFrame.bind(window);
  const cancelled = window.cancelAnimationFrame.bind(window);
  const live = new Set();
  const diagnostics = window.__leisure = { frames: 0, live, audio: [] };
  window.requestAnimationFrame = callback => {
    const id = requested(time => { live.delete(id); diagnostics.frames++; callback(time); });
    live.add(id);
    return id;
  };
  window.cancelAnimationFrame = id => { live.delete(id); cancelled(id); };
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (Audio) {
    class TrackedAudio extends Audio {
      constructor(...args) { super(...args); diagnostics.audio.push(this); }
    }
    window.AudioContext = TrackedAudio;
    if (window.webkitAudioContext) window.webkitAudioContext = TrackedAudio;
  }
}

async function layout(page, label) {
  const state = await page.evaluate(() => {
    const css = getComputedStyle(document.body);
    const rect = document.querySelector('h1')?.getBoundingClientRect();
    return {
      overflow: document.documentElement.scrollWidth - innerWidth,
      titleWidth: rect?.width, title: document.querySelector('h1')?.textContent,
      background: css.backgroundColor, foreground: css.color,
      appearance: document.documentElement.dataset.appearance,
      tone: document.documentElement.dataset.tone,
      audio: window.__leisure.audio.length,
      primary: [...document.querySelectorAll('.arcade-button--primary')].filter(button => !button.disabled && button.getClientRects().length).map(button => {
        const style = getComputedStyle(button);
        return { color: style.color, background: style.backgroundColor };
      }),
      canvases: [...document.querySelectorAll('canvas')].map(canvas => ({ width: canvas.width, height: canvas.height })),
    };
  });
  check(state.overflow <= 1, `${label}: no horizontal overflow (${state.overflow})`);
  check(state.titleWidth > 0 && state.title, `${label}: heading visible`);
  check(state.background !== state.foreground, `${label}: body foreground differs from background`);
  const luminance = color => {
    const values = color.match(/[\d.]+/g)?.slice(0, 3).map(Number);
    assert.ok(values?.length === 3, `Expected computed RGB: ${color}`);
    const rgb = values.map(v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; });
    return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
  };
  const contrast = (a, b) => { const aa = luminance(a), bb = luminance(b); return (Math.max(aa, bb) + .05) / (Math.min(aa, bb) + .05); };
  check(contrast(state.foreground, state.background) >= 4.5, `${label}: body text contrast meets AA`);
  check(state.primary.every(button => contrast(button.color, button.background) >= 4.5), `${label}: primary button contrast meets AA`);
  check(state.audio === 0, `${label}: no audio context before consent`);
  check(state.canvases.every(c => c.width <= 2400 && c.height <= 1600), `${label}: bounded canvas buffers`);
  return state;
}

async function run() {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
    args: ['--no-proxy-server'],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 920 }, reducedMotion: 'reduce' });
  const errors = [], missing = [], external = [], requested = [];
  await context.addInitScript(instrument);
  await context.route('**/*', route => {
    const url = route.request().url();
    if (!url.startsWith(origin + '/') && !url.startsWith('data:') && !url.startsWith('blob:')) {
      external.push(url); return route.abort();
    }
    return route.continue();
  });
  context.on('page', page => {
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) missing.push(response.url()); });
    page.on('request', request => requested.push(request.url()));
  });
  try {
    const page = await context.newPage();
    await page.goto(origin + '/lab');
    await page.waitForLoadState('networkidle');
    check(await page.locator('[data-game-card]').count() === 6 + slugs.length, 'Hub contains six games and four leisure entries');
    await page.locator('[data-filter="leisure"]').click();
    check(await page.locator('[data-game-card]:visible').count() === slugs.length, 'Leisure filter shows four entries');
    check(await page.locator('[data-game-card]:visible').first().getAttribute('href') === 'games/tree/index.html', 'Wish tree leads the leisure section');
    check(await page.locator('#filter-status').textContent() === '共 4 处休闲空间', 'Leisure filter uses accurate count');
    check(!requested.some(url => /\/games\//.test(url)), 'Hub does not preload any games or sound');
    await page.locator('#game-directory').scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(output, 'leisure-hub.png') });
    await page.getByRole('button', { name: '全部', exact: true }).click();
    check(await page.locator('#filter-status').textContent() === '6 款游戏 · 4 处休闲空间', 'All entries have an accurate count');
    if (process.argv.includes('--hub-only')) return;

    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 920 });
      for (const appearance of themes) for (const tone of ['light', 'dark']) {
        await page.evaluate(({ appearance, tone }) => {
          localStorage.setItem('blog_appearance', appearance);
          localStorage.setItem('dark_mode_active', String(tone === 'dark'));
        }, { appearance, tone });
        await page.goto(origin + '/lab');
        await page.waitForLoadState('networkidle');
        await page.locator('[data-filter="leisure"]').click();
        check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `Hub/${appearance}/${tone}/${width}: no horizontal overflow`);
        check(await page.locator('[data-game-card]:visible').count() === slugs.length, `Hub/${appearance}/${tone}/${width}: leisure entries visible`);
        for (const slug of slugs) {
          await page.goto(`${origin}/games/${slug}/index.html`);
          await page.waitForLoadState('networkidle');
          const label = `${slug}/${appearance}/${tone}/${width}`;
          const state = await layout(page, label);
          check(state.appearance === appearance && state.tone === tone, `${label}: saved theme applied`);
          if ((appearance === 'art' && tone === 'dark') || (appearance === 'spring' && tone === 'light')) {
            await page.screenshot({ path: path.join(output, `${slug}-${appearance}-${tone}-${width}.png`), fullPage: true });
          }
        }
      }
      console.log(`THEMES ${width}px complete`);
    }
    await page.goto(origin + '/games/garden/index.html');
    const sibling = await context.newPage();
    await sibling.goto(origin + '/games/sound/index.html');
    await sibling.evaluate(() => { localStorage.setItem('blog_appearance', 'summer'); localStorage.setItem('dark_mode_active', 'false'); });
    await page.waitForFunction(() => document.documentElement.dataset.appearance === 'summer' && document.documentElement.dataset.tone === 'light');
    check(true, 'Open leisure page synchronizes cross-tab theme and tone');
    await sibling.close();
    await page.goto(origin + '/lab');
    check(await page.locator('#recent-games a').count() === 3, 'Recent visits include leisure pages');
    check(await page.locator('#recent-games a[href="games/tree/index.html"]').innerText().then(text => text.includes('心愿圣诞树')), 'Recently played includes the wish tree');
    check(await page.locator('#recent-games').innerText().then(text => text.includes('像素小院') && text.includes('声音调配台')), 'Recent visit labels use leisure titles');
    await page.close();

    const blocked = await browser.newContext();
    await blocked.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Disabled', 'SecurityError'); } });
    });
    const blockedPage = await blocked.newPage();
    blockedPage.on('pageerror', error => errors.push(error.message));
    for (const slug of slugs) {
      await blockedPage.goto(`${origin}/games/${slug}/index.html`);
      await blockedPage.waitForLoadState('networkidle');
      check(await blockedPage.locator('h1').isVisible(), `${slug}: storage-disabled startup works`);
    }
    await blocked.close();
  } finally {
    await context.close();
    await browser.close();
    fs.writeFileSync(path.join(output, 'browser-results.json'), JSON.stringify({ checks, errors, missing, external }, null, 2));
    check(errors.length === 0, `No page errors: ${errors.join('; ')}`);
    check(missing.length === 0, `No missing assets: ${missing.join('; ')}`);
    check(external.length === 0, `No external requests: ${external.join('; ')}`);
    console.log(JSON.stringify({ checks: checks.length, errors, missing, external, output }));
  }
}
module.exports = { instrument };
if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
