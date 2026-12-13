// 离线读取九款游戏的运行资源。阻止外部请求，不写入真实存档。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const root = path.resolve(__dirname, '../frontend');
const origin = 'http://127.0.0.1:8991';
const slugs = ['minesweeper','pelican','2048','snake','breakout','stack','garden','sand','sound'];

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
    args: ['--no-proxy-server','--disable-background-networking']
  });
  try {
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) { errors.push('external request'); return route.abort(); }
      const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
        errors.push(url.pathname);
        return route.fulfill({status:404});
      }
      return route.fulfill({path:file});
    });
    for (const slug of slugs) {
      await page.goto(origin + '/games/' + slug + '/index.html');
      for (const width of [320,390,1280]) {
        await page.setViewportSize({ width, height: 840 });
        const problems = await page.evaluate(async () => {
          const issues = new Set();
          const doc = document.documentElement;
          const computed = node => getComputedStyle(node);
          const sample = document.createElement('span');
          document.body.append(sample);
          function family(name) {
            if (!computed(sample).getPropertyValue(name)) issues.add('missing ' + name);
            sample.style.fontFamily = 'var(' + name + ')';
            return computed(sample).fontFamily;
          }
          const body = family('--paper-body'), heading = family('--paper-heading');
          sample.remove();
          for (const mode of ['plain','poetic']) {
            UIcopy.apply(mode,false);
            for (const appearance of ['art','spring','summer','autumn','winter']) {
              doc.dataset.appearance = appearance;
              await new Promise(requestAnimationFrame);
              if (doc.scrollWidth > innerWidth+1) issues.add(mode + ' overflow ' + (doc.scrollWidth-innerWidth));
              for (const el of document.querySelectorAll('body,h1,h2,h3,button:not(.ms-cell),select,summary,input[type=search],.arcade-description,.arcade-brand,.garden-item-label,.sound-preset strong')) {
                if (!el.getClientRects().length) continue;
                const title = el.matches('h1,h2,h3,.garden-item-label,.sound-preset strong');
                const style = computed(el);
                const id = el.localName + '.' + el.className;
                if (style.fontFamily !== (title ? heading : body)) issues.add(id + ' font ' + style.fontFamily);
                if (title && Number(style.fontWeight) < 600) issues.add(id + ' thin heading');
                if (el.matches('button, h1, h2, h3') && el.clientWidth && el.scrollWidth > el.clientWidth+2) issues.add(id + ' overflow ' + (el.scrollWidth-el.clientWidth));
              }
            }
          }
          return Array.from(issues);
        });
        if (problems.length) errors.push({ slug,width,problems });
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Arcade typography passed: 9 games × 3 widths × 2 copy modes × 5 appearances.');
  } finally { await browser.close(); }
}
run().catch(error=>{ console.error(error); process.exitCode=1; });
