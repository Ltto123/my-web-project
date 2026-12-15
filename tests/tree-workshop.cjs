/* 独立离线测试，用浏览器生成几何图，验证裁剪、透明区域、成品尺寸和图片上限。 */
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const tree = path.join(__dirname, '../frontend/games/tree');
const preview = process.env.TREE_WORKSHOP_OUT;

async function main() {
    const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe'), headless: true });
    const errors = [], requests = [];
    try {
        const page = await browser.newPage({ viewport: { width: 1200, height: 880 } });
        page.on('pageerror', e => errors.push(e.message));
        await page.route(/^https?:/, route => { requests.push(route.request().url()); return route.abort(); });
        await page.setContent(`<style>
            body { --paper:#faf4e7;--panel:#fffdf8;--ink:#263b2f;--muted:#505e53;--accent:#1a6047;--line:#b1bfb0;--soft:#e5efe3;--on-accent:#fff; }
            body.utopia-site { --paper:var(--c-bg);--panel:var(--c-surface);--ink:var(--c-text);--muted:var(--c-text-2);--accent:var(--c-primary);--line:var(--c-border);--soft:var(--c-primary-light);--on-accent:var(--c-on-primary); }
            </style><dialog id="outer"><button id="open">制作</button></dialog>`);
        await page.addStyleTag({ path: path.join(tree, '../../seasons.css') });
        await page.addStyleTag({ path: path.join(tree, '../../paper.css') });
        await page.addStyleTag({ path: path.join(tree, 'workshop.css') });
        await page.addScriptTag({ path: path.join(tree, 'workshop.js') });
        await page.evaluate(() => {
            document.querySelector('#outer').showModal();
            document.querySelector('#open').onclick = () => TreeWorkshop.open({ onSave: data => { window.savedImage = data; } });
        });
        const dialog = page.locator('.tw-workshop');
        const input = dialog.locator('input[type=file]');
        const crop = dialog.locator('[data-crop]');
        const file = async (mimeType, noisy = false) => {
            const data = await page.evaluate(({ mimeType, noisy }) => {
                const image = document.createElement('canvas');
                image.width = 480; image.height = 280;
                const ctx = image.getContext('2d');
                ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 480, 280);
                ctx.strokeStyle = 'black'; ctx.lineWidth = 10; ctx.strokeRect(170, 60, 140, 170);
                ctx.fillStyle = 'red'; ctx.fillRect(190, 90, 20, 20);
                if (noisy) {
                    const raw = ctx.getImageData(0, 0, 480, 280);
                    for (let i = 0; i < raw.data.length; i++) if ((i + 1) % 4) raw.data[i] = Math.random() * 256;
                    ctx.putImageData(raw, 0, 0);
                }
                return image.toDataURL(mimeType).split(',')[1];
            }, { mimeType, noisy });
            await input.setInputFiles({ name: 'test.' + mimeType.split('/')[1], mimeType, buffer: Buffer.from(data, 'base64') });
            await page.waitForFunction(() => !document.querySelector('.tw-msg').textContent.includes('正在读取'));
            assert.equal(await dialog.locator('.tw-msg').textContent(), '');
        };
        await page.locator('#open').click();
        await dialog.waitFor();
        const huge = Buffer.alloc(48);
        huge.write('89504e470d0a1a0a0000000d49484452ffffffff0000ffff', 'hex');
        await input.setInputFiles({ name: 'big.png', mimeType: 'image/png', buffer: huge });
        await dialog.locator('.tw-msg').filter({ hasText: '2400 万' }).waitFor();
        await input.setInputFiles({ name: 'pretend.png', mimeType: 'image/png', buffer: Buffer.from('<svg/>') });
        await dialog.locator('.tw-msg').filter({ hasText: 'JPG' }).waitFor();
        await file('image/png');
        await dialog.locator('[data-cut]').check();
        await page.waitForFunction(() => document.querySelector('[data-crop]').getContext('2d').getImageData(20, 160, 1, 1).data[3] === 0);
        const sample = () => crop.evaluate(c => [...c.getContext('2d').getImageData(160, 160, 1, 1).data]);
        assert.deepEqual(await sample(), [255, 255, 255, 255], 'white pixels enclosed by a black outline should survive');
        await dialog.locator('[data-erase]').click();
        await crop.click();
        await dialog.locator('[data-undo]:enabled').waitFor();
        assert.equal((await sample())[3], 0);
        await dialog.locator('[data-undo]').click();
        await dialog.locator('[data-undo]:disabled').waitFor();
        assert.equal((await sample())[3], 255);
        const capture = () => crop.evaluate(c => c.toDataURL());
        const before = await capture();
        await crop.press('ArrowRight');
        await dialog.locator('[data-rotate]').click();
        await dialog.locator('[data-zoom]').press('ArrowRight');
        assert.notEqual(before, await capture());
        await dialog.locator('[data-reset]').click();
        await dialog.locator('[data-cut]').check();
        await dialog.locator('[value="pixel"]').click();
        for (const size of [32, 48, 64]) await dialog.locator('[value="' + size + '"]').click();
        for (const [width, height] of [[1200, 880], [390, 795], [320, 568], [740, 360]]) {
            await page.setViewportSize({ width, height });
            for (const appearance of ['art', 'spring', 'summer', 'autumn', 'winter']) for (const tone of ['light', 'dark']) {
                const results = await dialog.evaluate((d, { appearance, tone }) => {
                    document.body.className = appearance === 'art' ? '' : 'utopia-site';
                    Object.assign(document.documentElement.dataset, { appearance, tone });
                    const body = d.querySelector('.tw-body'), rect = d.querySelector('[data-save]').getBoundingClientRect();
                    return [body.scrollWidth - body.clientWidth, rect.bottom <= innerHeight + 1 && rect.top > 0];
                }, { appearance, tone });
                assert.ok(results[0] < 2 && results[1], appearance + ' ' + tone + ' ' + width + 'px layout ' + results);
                if (preview && appearance === 'summer' && tone === (width > 600 ? 'light' : 'dark')) {
                    await page.screenshot({ path: path.join(preview, 'tree-workshop-' + width + '.png') });
                }
            }
        }
        await page.setViewportSize({ width: 390, height: 800 });
        const save = async () => {
            await dialog.locator('[data-save]').click();
            await dialog.waitFor({ state: 'detached' });
            const data = await page.evaluate(async () => {
                const img = new Image();
                img.src = window.savedImage; await img.decode();
                const c = document.createElement('canvas'); c.getContext('2d').drawImage(img, 0, 0);
                return { type: img.src.split(';')[0], bytes: atob(img.src.split(',')[1]).length, w: img.width, h: img.height, alpha: c.getContext('2d').getImageData(0, 0, 1, 1).data[3] };
            });
            assert.ok(['data:image/webp', 'data:image/png'].includes(data.type));
            assert.ok(data.bytes < 49152 && data.w <= 256 && data.h <= 256 && data.alpha === 0);
            assert.equal(await page.locator('#outer[open]').count(), 1);
            console.log(data);
        };
        await save();
        for (const [format, style, trim] of [['image/jpeg', 'frame', 'none'], ['image/webp', 'sticker', 'loop']]) {
            await page.locator('#open').click();
            await file(format, true);
            await dialog.locator('[value="' + style + '"]').click();
            await dialog.locator('[value="' + trim + '"]').click();
            await save();
        }
        await page.locator('#open').click();
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached' });
        assert.equal(await page.locator('#outer[open]').count(), 1);
        assert.deepEqual(errors, []);
        assert.deepEqual(requests, []);
        console.log('PASS tree workshop');
    } finally {
        await browser.close();
    }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
