/* 本地静态服务器启动后执行；Playwright 仅为测试依赖，不随页面加载。 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const URL = process.env.MINESWEEPER_URL || 'http://127.0.0.1:8121/games/minesweeper/index.html';
const SAVE_KEY = 'ltto.arcade.minesweeper.save.v1';
const BEST_KEY = 'ltto.arcade.minesweeper.best.v1';

(async () => {
    const browser = await chromium.launch({headless: true});
    const context = await browser.newContext({viewport: {width: 1280, height: 1000}});
    const page = await context.newPage();
    const errors = [];
    const requests = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`); });
    page.on('request', request => requests.push(request.url()));
    await page.addInitScript(() => {
        if (window.name.startsWith('minesweeper-test:')) {
            const fixture = JSON.parse(window.name.slice('minesweeper-test:'.length));
            for (const [key, value] of Object.entries(fixture)) localStorage.setItem(key, value);
            window.name = '';
        }
        const active = new Set();
        const originalSet = window.setInterval;
        const originalClear = window.clearInterval;
        window.setInterval = (...args) => { const id = originalSet(...args); active.add(id); return id; };
        window.clearInterval = id => { active.delete(id); originalClear(id); };
        window.__activeIntervals = active;
        window.__listenerCount = 0;
        const originalAdd = EventTarget.prototype.addEventListener;
        EventTarget.prototype.addEventListener = function (...args) { window.__listenerCount++; return originalAdd.apply(this, args); };
    });
    const cell = index => page.locator(`.ms-cell[data-index="${index}"]`);
    const saved = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), SAVE_KEY);
    const intervals = () => page.evaluate(() => __activeIntervals.size);
    const assertOutcome = async outcome => assert.equal(await page.locator('#status').getAttribute('data-outcome'), outcome);
    const seedLive = async (mode = 'easy', elapsedMs = 2600, nearWin = false) => {
        await page.evaluate(({key, mode, elapsedMs, nearWin}) => {
            const game = MinesweeperCore.createGame(mode);
            let seed = 101;
            MinesweeperCore.reveal(game, 0, () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296));
            if (nearWin) {
                const last = game.mines.findIndex((mine, index) => !mine && !game.revealed[index]);
                game.revealed = game.mines.map((mine, index) => !mine && index !== last);
            }
            window.name = 'minesweeper-test:' + JSON.stringify({[key]: MinesweeperCore.serialize(game, elapsedMs)});
        }, {key: SAVE_KEY, mode, elapsedMs, nearWin});
        await page.reload();
        await page.locator('#resume').click();
    };
    const checks = [];
    async function check(name, fn) { await fn(); checks.push(name); console.log(`PASS ${name}`); }
    try {
        await page.goto(URL, {waitUntil: 'networkidle'});
        await check('desktop: fresh board, local assets, first click, keyboard and flag mode', async () => {
            assert.equal(await page.locator('.ms-cell').count(), 81);
            assert.equal(await intervals(), 0);
            await cell(0).focus();
            await page.keyboard.press('ArrowRight');
            assert.equal(await page.evaluate(() => document.activeElement.dataset.index), '1');
            await page.keyboard.press('f');
            assert.match(await cell(1).getAttribute('aria-label'), /已插旗/);
            await page.keyboard.press('f');
            await page.keyboard.press('Space');
            await assertOutcome('playing');
            const state = await saved();
            assert.equal(state.first, 1);
            assert.equal(state.mines.length, 10);
            assert(!state.mines.some(index => [0, 1, 2, 9, 10, 11].includes(index)));
            assert.equal(await intervals(), 1);
            const covered = await page.locator('.ms-cell:not(.is-revealed)').first();
            await page.locator('#flag-mode').click();
            await covered.click();
            assert.match(await covered.getAttribute('aria-label'), /已插旗/);
            await covered.click();
            assert.doesNotMatch(await covered.getAttribute('aria-label'), /已插旗/);
            await page.locator('#flag-mode').click();
        });
        await check('timer: pause, visibility, blur, reload recovery and pagehide stop all intervals', async () => {
            await page.waitForTimeout(1100);
            await page.locator('#pause').click();
            assert.equal(await intervals(), 0);
            assert.equal(await page.locator('#board').evaluate(node => node.inert), true);
            const elapsed = await page.locator('#elapsed').textContent();
            await page.waitForTimeout(1100);
            assert.equal(await page.locator('#elapsed').textContent(), elapsed);
            const before = await saved();
            await page.reload();
            assert.equal(await page.locator('#pause-cover').isVisible(), true);
            assert.equal(await intervals(), 0);
            assert.deepEqual((await saved()).mines, before.mines);
            await page.locator('#resume').click();
            assert.equal(await intervals(), 1);
            await page.evaluate(() => window.dispatchEvent(new Event('blur')));
            assert.equal(await intervals(), 0);
            await page.locator('#resume').click();
            await page.evaluate(() => {
                Object.defineProperty(document, 'hidden', {value: true, configurable: true});
                document.dispatchEvent(new Event('visibilitychange'));
            });
            assert.equal(await intervals(), 0);
            await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
            assert.equal(await intervals(), 0);
            await page.locator('#resume').click();
            await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
            assert.equal(await intervals(), 0);
            await page.locator('#resume').click();
        });
        await check('restart: 50 cycles have one clock, stable node and listener counts', async () => {
            await page.selectOption('#difficulty', 'hard');
            const before = await page.evaluate(() => ({listeners: __listenerCount, nodes: document.querySelectorAll('*').length}));
            const duration = await page.evaluate(() => {
                const start = performance.now();
                for (let i = 0; i < 50; i++) {
                    document.getElementById('restart').click();
                    document.querySelector('.ms-cell').click();
                }
                return performance.now() - start;
            });
            assert.equal(await page.locator('.ms-cell').count(), 480);
            assert.equal(await intervals(), 1);
            const after = await page.evaluate(() => ({listeners: __listenerCount, nodes: document.querySelectorAll('*').length}));
            assert.deepEqual(after, before);
            console.log(JSON.stringify({restart50Ms: Math.round(duration), ...after}));
        });
        await check('loss: a mine ends play and removes resumable state; restart resets', async () => {
            const state = await saved();
            await cell(state.mines[0]).click();
            await assertOutcome('lost');
            assert.equal(await intervals(), 0);
            assert.equal(await page.evaluate(key => localStorage.getItem(key), SAVE_KEY), null);
            assert.equal(await page.locator('.is-mine').count(), 99);
            await page.locator('#restart').click();
            await assertOutcome('ready');
            assert.equal(await page.locator('.is-mine').count(), 0);
            assert.equal(await page.locator('#elapsed').textContent(), '00:00');
        });
        await check('win: per-difficulty best time, shared record and terminal board', async () => {
            for (const [mode, elapsed] of [['easy', 2600], ['medium', 5100], ['hard', 8100]]) {
                await seedLive(mode, elapsed, true);
                const state = await saved();
                const final = Array.from({length: mode === 'easy' ? 81 : mode === 'medium' ? 256 : 480}, (_, i) => i).find(index => !state.mines.includes(index) && !state.revealed.includes(index));
                await cell(final).click();
                await assertOutcome('won');
                assert.equal(await intervals(), 0);
                assert.equal(await page.evaluate(key => localStorage.getItem(key), SAVE_KEY), null);
                const shared = await page.evaluate(mode => window.Arcade.getBest('minesweeper', mode), mode);
                assert.equal(shared.mode, mode);
                assert.equal(shared.higherIsBetter, false);
                assert(shared.value >= elapsed / 1000 && shared.value < elapsed / 1000 + 5);
            }
            const bests = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), BEST_KEY);
            assert.deepEqual(Object.keys(bests).sort(), ['easy', 'hard', 'medium']);
            assert(bests.easy < bests.medium && bests.medium < bests.hard);
            await seedLive('easy', 26000, true);
            await page.evaluate(() => {
                for (const button of document.querySelectorAll('.ms-cell:not(.is-revealed)')) {
                    if (button.getAttribute('aria-label').includes('未打开')) {
                        const state = JSON.parse(localStorage.getItem('ltto.arcade.minesweeper.save.v1'));
                        if (state && !state.mines.includes(Number(button.dataset.index))) button.click();
                    }
                }
            });
            assert.equal((await page.evaluate(key => JSON.parse(localStorage.getItem(key)), BEST_KEY)).easy, bests.easy);
        });
        await check('cross-tab records: newer better times on disk survive a stale page win', async () => {
            await seedLive('easy', 2000, true);
            const state = await saved();
            const final = Array.from({length: 81}, (_, i) => i).find(index => !state.mines.includes(index) && !state.revealed.includes(index));
            // 模拟另一标签已更新存储，而当前页面仍持有较旧的纪录。
            await page.evaluate(key => localStorage.setItem(key, JSON.stringify({easy: 1000, hard: 1000})), BEST_KEY);
            await cell(final).click();
            const bests = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), BEST_KEY);
            assert.equal(bests.easy, 1000);
            assert.equal(bests.hard, 1000);
            await page.evaluate(key => {
                window.dispatchEvent(new StorageEvent('storage', {
                    key, newValue: JSON.stringify({easy: 500, medium: 750}), storageArea: localStorage
                }));
            }, BEST_KEY);
            const merged = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), BEST_KEY);
            assert.deepEqual(merged, {easy: 500, medium: 750, hard: 1000});
        });
        await check('chording: correct flags expand neighbors; incorrect flags can lose', async () => {
            await seedLive();
            const info = await page.evaluate(key => {
                const {game} = MinesweeperCore.restore(localStorage.getItem(key));
                const index = game.revealed.findIndex((opened, i) => opened && game.counts[i] > 0 && MinesweeperCore.neighbors(i, game.width, game.height).some(n => !game.mines[n] && !game.revealed[n]));
                return {index, mines: MinesweeperCore.neighbors(index, game.width, game.height).filter(n => game.mines[n]), before: game.revealed.filter(Boolean).length};
            }, SAVE_KEY);
            assert(info.index >= 0);
            for (const index of info.mines) await cell(index).click({button: 'right'});
            await cell(info.index).click();
            assert((await saved()).revealed.length > info.before);
            await seedLive();
            const wrong = await page.evaluate(key => {
                const {game} = MinesweeperCore.restore(localStorage.getItem(key));
                for (let index = 0; index < game.mines.length; index++) {
                    if (!game.revealed[index] || !game.counts[index]) continue;
                    const n = MinesweeperCore.neighbors(index, game.width, game.height);
                    const safe = n.find(i => !game.revealed[i] && !game.mines[i]);
                    const mines = n.filter(i => game.mines[i]);
                    if (safe !== undefined) return {index, flags: [safe, ...mines.slice(1)]};
                }
            }, SAVE_KEY);
            for (const index of wrong.flags) await cell(index).click({button: 'right'});
            await cell(wrong.index).click();
            await assertOutcome('lost');
        });
        await check('save guard: malformed, oversized, inconsistent boards and corrupt records are ignored', async () => {
            for (const raw of ['{', 'x'.repeat(12001), JSON.stringify({v: 1, mode: '__proto__'}), JSON.stringify({v: 1, mode: 'easy', status: 'playing', first: 0, mines: [0], revealed: [0], flags: [], elapsedMs: -1})]) {
                await page.evaluate(({key, raw, best}) => {
                    window.name = 'minesweeper-test:' + JSON.stringify({[key]: raw, [best]: '{'});
                }, {key: SAVE_KEY, raw, best: BEST_KEY});
                await page.reload();
                await assertOutcome('ready');
                assert.equal(await page.locator('.ms-cell').count(), 81);
                assert.equal(await intervals(), 0);
            }
        });
        await check('mobile: 320, 390 and 768 pixel layouts stay within viewport; hard board scrolls locally', async () => {
            for (const width of [320, 390, 768]) {
                await page.setViewportSize({width, height: 844});
                for (const mode of ['easy', 'medium', 'hard']) {
                    await page.selectOption('#difficulty', mode);
                    const dims = await page.evaluate(() => ({page: document.documentElement.scrollWidth, viewport: innerWidth, board: document.getElementById('board-scroll').scrollWidth, pane: document.getElementById('board-scroll').clientWidth}));
                    assert(dims.page <= dims.viewport, `${width}/${mode} page overflow: ${JSON.stringify(dims)}`);
                    if (mode === 'hard') assert(dims.board > dims.pane);
                }
            }
            const mobile = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2});
            const touchPage = await mobile.newPage();
            await touchPage.goto(URL);
            await touchPage.locator('#flag-mode').tap();
            await touchPage.locator('.ms-cell').first().tap();
            assert.equal(await touchPage.locator('.is-flagged').count(), 1);
            await touchPage.locator('.ms-cell').first().tap();
            await touchPage.locator('#flag-mode').tap();
            await touchPage.locator('.ms-cell').first().tap();
            assert.equal(await touchPage.locator('#status').getAttribute('data-outcome'), 'playing');
            await touchPage.screenshot({path: path.join(__dirname, 'preview-mobile.png'), fullPage: true});
            await mobile.close();
        });
        await check('storage unavailable: gameplay, pause and restart still work', async () => {
            const blockedContext = await browser.newContext();
            await blockedContext.addInitScript(() => {
                Object.defineProperty(window, 'localStorage', {get() { throw new DOMException('Blocked', 'SecurityError'); }});
            });
            const blocked = await blockedContext.newPage();
            const blockedErrors = [];
            blocked.on('pageerror', error => blockedErrors.push(error.message));
            await blocked.goto(URL);
            assert.match(await blocked.locator('#storage-status').textContent(), /存储不可用/);
            await blocked.locator('.ms-cell').first().click();
            assert.equal(await blocked.locator('#status').getAttribute('data-outcome'), 'playing');
            await blocked.locator('#pause').click();
            await blocked.locator('#resume').click();
            await blocked.locator('#restart').click();
            assert.equal(blockedErrors.length, 0);
            await blockedContext.close();
        });
        await page.setViewportSize({width: 1280, height: 1000});
        await page.selectOption('#difficulty', 'easy');
        await cell(40).click();
        await page.screenshot({path: path.join(__dirname, 'preview-desktop.png'), fullPage: true});
        await page.locator('#pause').click();
        const count = requests.length;
        await page.waitForTimeout(1200);
        assert.equal(requests.length, count, 'unexpected polling');
        assert.deepEqual(errors, []);
        const client = await context.newCDPSession(page);
        await client.send('Performance.enable');
        await client.send('HeapProfiler.collectGarbage');
        const performance = await client.send('Performance.getMetrics');
        const metrics = Object.fromEntries(performance.metrics.filter(item => ['JSHeapUsedSize', 'Nodes', 'JSEventListeners'].includes(item.name)).map(item => [item.name, item.value]));
        const result = {checks, errors, metrics, uniqueRequests: [...new Set(requests)], note: 'Metrics describe the local browser page, not server memory. Visibility/blur/pagehide handlers exercised with dispatched events.'};
        fs.writeFileSync(path.join(__dirname, 'browser-results.json'), JSON.stringify(result, null, 2).replace(/\n/g, '\r\n') + '\r\n');
        console.log(JSON.stringify(result, null, 2));
    } finally {
        await browser.close();
    }
})().catch(error => { console.error(error); process.exitCode = 1; });
