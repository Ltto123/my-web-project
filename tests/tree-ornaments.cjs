/* 在独立浏览器内验证像素图集；TREE_SHEET 可选保存预览图。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const bundled = path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || (fs.existsSync(bundled) ? bundled : 'playwright'));

(async () => {
  const preferred = path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || (fs.existsSync(preferred) ? preferred : undefined) });
  try {
    const page = await browser.newPage();
    await page.setContent('<style>body{margin:0}canvas{display:block}</style><canvas></canvas>');
    await page.addScriptTag({ path: path.join(__dirname, '../frontend/games/tree/ornaments.js') });
    const all = await page.evaluate(() => {
      const { items, draw } = window.TreeOrnaments;
      const canvas = document.querySelector('canvas');
      canvas.width = 12 * 90; canvas.height = Math.ceil(items.length / 12) * 90;
      const sheet = canvas.getContext('2d');
      const small = document.createElement('canvas');
      small.width = small.height = 40;
      const ctx = small.getContext('2d', { willReadFrequently: true });
      if (draw(ctx, 'missing', 20, 20, 40)) throw Error('unknown sprite');
      return items.map(({ id, name, category }, n) => {
        ctx.clearRect(0, 0, 40, 40);
        draw(ctx, id, 20, 20, 40);
        const bytes = ctx.getImageData(0, 0, 40, 40).data;
        const palette = new Set();
        let count = 0;
        for (let i = 0; i < bytes.length; i += 4) {
          if (!bytes[i + 3]) continue;
          const col = i / 4 % 40;
          if (bytes[i + 3] !== 255 || col === 0 || col === 39 || i < 160 || i >= bytes.length - 160) throw Error(id + ' bleeds');
          count++;
          palette.add(bytes[i] * 65536 + bytes[i + 1] * 256 + bytes[i + 2]);
        }
        if (!ctx.imageSmoothingEnabled) throw Error('context leaked state');
        const image = small.toDataURL();
        ctx.clearRect(0, 0, 40, 40);
        ctx.imageSmoothingEnabled = false;
        draw(ctx, id, 20, 20, 40);
        if (ctx.imageSmoothingEnabled || small.toDataURL() !== image) throw Error(id + ' cache mismatch');
        ctx.imageSmoothingEnabled = true;
        const x = n % 12 * 90, y = Math.floor(n / 12) * 90;
        sheet.fillStyle = (n + Math.floor(n / 12)) % 2 ? '#fff1d4' : '#123b31';
        sheet.fillRect(x, y, 90, 90);
        draw(sheet, id, x + 45, y + 45, 80);
        return { id, name, category, count, colors: palette.size, image };
      });
    });
    if (process.env.TREE_SHEET) await page.locator('canvas').screenshot({ path: process.env.TREE_SHEET });
    for (const key of ['id', 'name', 'image']) assert.equal(new Set(all.map(x => x[key])).size, all.length, key);
    for (const icon of all) {
      assert.ok(icon.count > 240 && icon.count < 1400 && icon.colors >= 5, icon.id);
      assert.ok(icon.category && /^[a-z0-9-]+$/.test(icon.id));
    }
    console.log(all.length + ' unique ornaments rendered');
    assert.ok(all.length >= 80);
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
