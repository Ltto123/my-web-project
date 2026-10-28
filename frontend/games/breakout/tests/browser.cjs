'use strict';
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../../..');
const contentTypes = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const server = http.createServer((request, response) => {
    const name = path.resolve(root, '.' + new URL(request.url, 'http://localhost').pathname);
    if (!name.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
    fs.readFile(name, (error, data) => {
        if (error) { response.writeHead(404).end(); return; }
        response.writeHead(200, { 'Content-Type': contentTypes[path.extname(name)] || 'application/octet-stream' });
        response.end(data);
    });
});

function instrument() {
    const pending = new Set();
    window.__metrics = { frames: 0, maxPending: 0, pending, listeners: 0 };
    const request = window.requestAnimationFrame.bind(window);
    const cancel = window.cancelAnimationFrame.bind(window);
    window.requestAnimationFrame = callback => {
        const id = request(time => { pending.delete(id); window.__metrics.frames++; callback(time); });
        pending.add(id); window.__metrics.maxPending = Math.max(window.__metrics.maxPending, pending.size); return id;
    };
    window.cancelAnimationFrame = id => { pending.delete(id); cancel(id); };
    const listen = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (...args) { window.__metrics.listeners++; return listen.apply(this, args); };
    // 测试专用截获构造函数，生产页面不暴露可变状态。
    Object.defineProperty(window, 'BreakoutCore', { configurable: true, set(api) {
        const Original = api.Game;
        api.Game = class extends Original { constructor(...args) { super(...args); window.__game = this; } };
        Object.defineProperty(window, 'BreakoutCore', { value: api, writable: true, configurable: true });
    } });
}

(async () => {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = `http://127.0.0.1:${server.address().port}/games/breakout/index.html`;
    const browser = await chromium.launch({ headless: true, channel: 'chrome' });
    const contexts = [];
    const report = { checks: [], errors: [], requests: [] };
    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
        context.setDefaultTimeout(6000);
        contexts.push(context);
        await context.addInitScript(instrument);
        const page = await context.newPage();
        page.on('pageerror', error => report.errors.push(error.message));
        page.on('request', request => report.requests.push(new URL(request.url()).pathname));
        await page.goto(address); await page.waitForLoadState('networkidle');
        assert.equal(await page.locator('#score').textContent(), '0');
        assert.equal(await page.locator('#board').getAttribute('width'), '720');
        assert.equal(await page.evaluate(() => window.__metrics.pending.size), 0);
        await page.locator('#board').focus();
        await page.keyboard.press('ArrowRight');
        assert.ok(await page.evaluate(() => window.__game.paddle.x > 240));
        await page.screenshot({ path: path.join(__dirname, 'desktop.png'), fullPage: true });
        await page.locator('#action').hover();
        await page.waitForTimeout(180);
        assert.ok(await page.locator('#action').evaluate(element => {
            const style = getComputedStyle(element);
            return style.color !== style.backgroundColor;
        }), '主按钮悬停时文字不能与背景同色');
        await page.locator('#action').click();
        await page.waitForTimeout(350);
        assert.equal(await page.evaluate(() => window.__game.status), 'playing');
        assert.ok(await page.evaluate(() => window.__metrics.frames > 5));
        await page.locator('#pause').click();
        const paused = await page.evaluate(() => JSON.stringify(window.__game.balls));
        const frames = await page.evaluate(() => window.__metrics.frames);
        await page.waitForTimeout(200);
        assert.equal(await page.evaluate(() => window.__metrics.frames), frames);
        assert.equal(await page.evaluate(() => window.__metrics.pending.size), 0);
        assert.equal(await page.evaluate(() => JSON.stringify(window.__game.balls)), paused);
        report.checks.push('桌面发球、键盘与暂停零动画帧');

        await page.locator('#action').click();
        await page.waitForTimeout(100);
        await page.evaluate(() => window.dispatchEvent(new Event('blur')));
        assert.equal(await page.evaluate(() => window.__game.status), 'paused');
        assert.equal(await page.evaluate(() => window.__metrics.pending.size), 0);
        await page.locator('#action').click();
        await page.evaluate(() => {
            window.__hidden = true;
            Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__hidden });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        assert.equal(await page.evaluate(() => window.__game.status), 'paused');
        await page.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
        assert.equal(await page.evaluate(() => window.__game.status), 'paused');
        report.checks.push('失焦与切后台停止，回来不自动发球');

        const listeners = await page.evaluate(() => window.__metrics.listeners);
        for (let i = 0; i < 30; i++) await page.locator('#restart').click();
        assert.equal(await page.evaluate(() => window.__metrics.listeners), listeners);
        assert.equal(await page.evaluate(() => window.__metrics.pending.size), 0);
        await page.locator('#action').click(); await page.waitForTimeout(100);
        assert.equal(await page.evaluate(() => window.__metrics.maxPending), 1);
        report.checks.push('连续30次重开，监听器不增长且最多一条动画链');

        await page.evaluate(() => {
            const game = window.__game;
            game.score = 230; game.lives = 1;
            for (const ball of game.balls) { ball.active = true; ball.y = 700; }
        });
        await page.waitForFunction(() => window.__game.status === 'lost');
        assert.equal(await page.locator('#best').textContent(), '230');
        assert.equal(await page.evaluate(() => localStorage.getItem('ltto.arcade.breakout.best')), '230');
        await page.reload(); await page.waitForLoadState('networkidle');
        assert.equal(await page.locator('#best').textContent(), '230');
        assert.equal(await page.locator('#score').textContent(), '0');
        await page.locator('#action').click();
        await page.evaluate(() => {
            const game = window.__game;
            game.level = 3; game.score = 500;
            game.bricks = [{ x: 200, y: 200, w: 80, h: 20, active: true, row: 0, drop: null }];
            Object.assign(game.balls[0], { x: 240, y: 240, vx: 0, vy: -300, active: true });
        });
        await page.waitForFunction(() => window.__game.status === 'won');
        assert.equal(await page.locator('#best').textContent(), '610');
        assert.equal(await page.evaluate(() => window.Arcade.getBest('breakout', 'classic').value), 610);
        assert.equal(await page.evaluate(() => window.__metrics.pending.size), 0);
        await page.locator('#action').click();
        assert.equal(await page.evaluate(() => window.__game.status), 'ready');
        report.checks.push('失败/胜利、刷新纪录保持、公共纪录、再玩一局');

        const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
        mobile.setDefaultTimeout(6000);
        contexts.push(mobile); await mobile.addInitScript(instrument);
        const phone = await mobile.newPage();
        phone.on('pageerror', error => report.errors.push(error.message));
        await phone.goto(address); await phone.waitForLoadState('networkidle');
        assert.equal(await phone.locator('#board').getAttribute('width'), '600');
        assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await phone.screenshot({ path: path.join(__dirname, 'mobile.png'), fullPage: true });
        await phone.locator('#action').tap();
        await phone.waitForFunction(() => window.__game.status === 'playing');
        const bounds = await phone.locator('#board').boundingBox();
        const cdp = await mobile.newCDPSession(phone);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bounds.x + 50, y: bounds.y + bounds.height - 50 }] });
        await phone.waitForTimeout(80);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: bounds.x + bounds.width - 50, y: bounds.y + bounds.height - 50 }] });
        await phone.waitForTimeout(80);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        // 为两个独立手势保留真实抬指间隔，避免Chromium把极速CDP事件串并为一次手势。
        await phone.waitForTimeout(250);
        assert.ok(await phone.evaluate(() => window.__game.paddle.x > 350));
        await phone.locator('#pause').tap();
        await phone.waitForFunction(() => window.__game.status === 'paused');
        assert.equal(await phone.evaluate(() => window.__metrics.pending.size), 0);
        await phone.locator('#mute').tap();
        assert.equal(await phone.locator('#mute').getAttribute('aria-pressed'), 'false');
        await phone.locator('#action').tap(); await phone.waitForTimeout(120);
        await phone.locator('#mute').tap();
        assert.equal(await phone.locator('#mute').getAttribute('aria-pressed'), 'true');
        report.checks.push('390px触控拖动、无横向溢出、移动端DPR上限1.25、静音切换');

        const denied = await browser.newContext({ viewport: { width: 1024, height: 768 } });
        contexts.push(denied); await denied.addInitScript(instrument);
        await denied.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); });
        const privatePage = await denied.newPage();
        privatePage.on('pageerror', error => report.errors.push(error.message));
        await privatePage.goto(address); await privatePage.waitForLoadState('networkidle');
        assert.match(await privatePage.locator('#storage-note').textContent(), /存储不可用/);
        await privatePage.locator('#action').click();
        await privatePage.evaluate(() => {
            const game = window.__game; game.score = 120; game.lives = 1; game.balls[0].y = 700;
            window.Arcade = { recordBest() { throw new Error('unavailable'); } };
        });
        await privatePage.waitForFunction(() => window.__game.status === 'lost');
        assert.equal(await privatePage.locator('#best').textContent(), '120');
        report.checks.push('禁用存储及公共纪录抛错时仍可玩和结算');
        assert.deepEqual(report.errors, []);
        assert.ok(report.requests.every(url => url.startsWith('/games/breakout/') || ['/arcade.css', '/arcade.js', '/favicon.svg'].includes(url)));
        report.resources = [...new Set(report.requests)];
        delete report.requests;
        console.log(JSON.stringify(report, null, 2));
        fs.writeFileSync(path.join(__dirname, 'browser-results.json'), JSON.stringify(report, null, 2) + '\r\n');
    } finally {
        for (const context of contexts) await context.close();
        await browser.close(); server.close();
    }
})().catch(error => { console.error(error); server.close(); process.exitCode = 1; });
