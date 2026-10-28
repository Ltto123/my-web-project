'use strict';
// 需安装 Playwright，使用现有前端静态服务；不访问线上或创建业务数据。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const http = require('node:http');
let URL = process.env.SNAKE_TEST_URL;
const executablePath = process.env.SNAKE_CHROMIUM;
const filter = process.env.SNAKE_TEST_FILTER ? new RegExp(process.env.SNAKE_TEST_FILTER) : null;
const fixture = overrides => ({ v: 1, size: 20, mode: 'classic', speed: 'normal', body: [210, 209, 208], direction: 'right', queue: [], food: 211, score: 0, status: 'paused', ...overrides });

(async () => {
  let server;
  if (!URL) {
    const root = path.resolve(__dirname, '../../..');
    server = http.createServer(async (request, response) => {
      const relative = decodeURIComponent(request.url.split('?')[0]);
      const file = path.resolve(root, '.' + relative);
      if (!file.startsWith(root + path.sep)) { response.writeHead(403); response.end(); return; }
      try {
        const body = await fs.readFile(file);
        response.setHeader('Content-Type', { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' }[path.extname(file)] || 'application/octet-stream');
        response.end(body);
      } catch (_) { response.writeHead(404); response.end(); }
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    URL = 'http://127.0.0.1:' + server.address().port + '/games/snake/index.html';
  }
  let browser;
  const errors = [], requests = [];
  const results = [];
  try {
    browser = await chromium.launch({ headless: true, timeout: 20000, ...(executablePath ? { executablePath } : {}) });
    const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(8000);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => requests.push(request.url()));
    const installFixture = () => {
      const raw = sessionStorage.getItem('snake.test.seed');
      if (raw !== null) {
        sessionStorage.removeItem('snake.test.seed');
        localStorage.setItem('ltto.arcade.snake.game.v1', raw);
      }
    };
    await page.addInitScript(installFixture);
    await page.clock.install();
    await page.clock.pauseAt(new Date());
    await page.goto(URL);
    await page.waitForLoadState('networkidle');
    const read = id => page.locator('#' + id).textContent();
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('ltto.arcade.snake.game.v1')));
    const seed = async data => {
      await page.evaluate(value => sessionStorage.setItem('snake.test.seed', JSON.stringify(value)), data);
      await page.reload();
    };
    const run = async (name, fn) => { if (filter && !filter.test(name)) return; await fn(); results.push(name); console.log('PASS', name); };
    await run('desktop layout, font, DPR and keyboard focus', async () => {
      assert.equal(await read('toggle'), '开始游戏');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(await page.locator('#board').evaluate(el => el.width <= Math.ceil(el.getBoundingClientRect().width * 1.5)), true);
      assert.match(await page.locator('body').evaluate(el => getComputedStyle(el).fontFamily), /Times New Roman/);
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.tagName), 'A');
      await page.screenshot({ path: path.join(__dirname, 'desktop.png'), fullPage: true });
    });
    await run('two inputs in one tick turn on successive ticks', async () => {
      await seed(fixture({ food: 399 }));
      await page.locator('#toggle').click();
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowLeft');
      await page.clock.runFor(120);
      await page.clock.runFor(120);
      await page.keyboard.press('p');
      assert.equal((await saved()).body[0], 189);
      assert.equal((await saved()).direction, 'left');
      assert.equal(await read('toggle'), '继续游戏');
    });
    await run('pause is stationary and resume starts a fresh step', async () => {
      const before = await saved();
      await page.clock.runFor(5000);
      assert.deepEqual(await saved(), before);
      await page.locator('#toggle').click();
      await page.clock.runFor(120);
      await page.keyboard.press('p');
      assert.equal((await saved()).body[0], before.body[0] - 1);
    });
    await run('eat, record, reload and separate difficulty records', async () => {
      await seed(fixture());
      await page.locator('#toggle').click();
      await page.clock.runFor(120);
      assert.equal(await read('score'), '1');
      assert.equal(await read('best'), '1');
      await page.keyboard.press('p');
      await page.reload();
      assert.equal(await read('score'), '1');
      assert.equal(await read('toggle'), '继续游戏');
      await page.locator('#speed').selectOption('fast');
      assert.equal(await read('best'), '0');
      assert.equal(await read('score'), '0');
    });
    await run('wall loss, restart and full board win', async () => {
      await seed(fixture({ body: [0, 1, 2], direction: 'left', food: 399 }));
      await page.locator('#toggle').click();
      await page.clock.runFor(120);
      assert.equal(await read('overlay-title'), '碰到边缘了');
      assert.equal(await saved(), null);
      await page.locator('#restart').click();
      assert.equal(await read('toggle'), '开始游戏');
      const body = [];
      for (let y = 0; y < 20; y++) {
        if (y % 2 === 0) for (let x = 0; x < 20; x++) body.push(y * 20 + x);
        else for (let x = 19; x >= 0; x--) body.push(y * 20 + x);
      }
      body.shift();
      await seed(fixture({ body, score: 396, direction: 'left', food: 0 }));
      await page.locator('#toggle').click();
      await page.clock.runFor(120);
      assert.equal(await read('overlay-title'), '整张棋盘，都是你的');
      assert.equal(await read('score'), '397');
      assert.equal(await saved(), null);
    });
    await run('wrap mode crosses all edges without extra timers on restart', async () => {
      await seed(fixture({ mode: 'wrap', speed: 'fast', body: [0, 1, 2], direction: 'left', food: 399 }));
      await page.locator('#toggle').click();
      await page.clock.runFor(80);
      await page.keyboard.press('p');
      assert.equal((await saved()).body[0], 19);
      await page.evaluate(() => {
        window.snakeTestSteps = 0;
        const original = SnakeCore.SnakeGame.prototype.step;
        SnakeCore.SnakeGame.prototype.step = function () { window.snakeTestSteps++; return original.call(this); };
      });
      for (let n = 0; n < 40; n++) {
        // 稳定时钟下的压力测试直接触发已单独验证过的按钮。
        await page.evaluate(() => { document.getElementById('restart').click(); document.getElementById('toggle').click(); });
        await page.clock.runFor(80);
      }
      assert.equal(await page.evaluate(() => window.snakeTestSteps), 40);
      await page.keyboard.press('p');
      await page.clock.runFor(10000);
      assert.equal(await page.evaluate(() => window.snakeTestSteps), 40);
    });
    await run('background and blur pause with no automatic resume', async () => {
      await page.locator('#toggle').click();
      await page.evaluate(() => window.dispatchEvent(new Event('blur')));
      assert.equal(await read('toggle'), '继续游戏');
      await page.locator('#toggle').click();
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      const before = await saved();
      await page.clock.runFor(10000);
      assert.deepEqual(await saved(), before);
      await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
      assert.equal(await read('toggle'), '继续游戏');
    });
    await run('malformed and oversized saves recover to ready', async () => {
      await seed({ ...fixture(), body: [210, 210, 208] });
      assert.equal(await read('toggle'), '开始游戏');
      await page.evaluate(() => sessionStorage.setItem('snake.test.seed', 'x'.repeat(20000)));
      await page.reload();
      assert.equal(await read('toggle'), '开始游戏');
    });
    await run('storage disabled still supports complete games', async () => {
      const blocked = await browser.newPage();
      await blocked.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('blocked', 'SecurityError'); } });
      });
      await blocked.goto(URL);
      await blocked.locator('#toggle').click();
      assert.equal(await blocked.locator('#toggle').textContent(), '暂停');
      assert.match(await blocked.locator('#storage-note').textContent(), /仍可正常游玩/);
      await blocked.locator('#toggle').click();
      await blocked.close();
    });
    await run('mobile 390px controls, swipe, DPR and page scrolling', async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
      const mobile = await context.newPage();
      mobile.setDefaultTimeout(8000);
      await mobile.emulateMedia({ reducedMotion: 'reduce' });
      await mobile.addInitScript(installFixture);
      mobile.on('pageerror', error => errors.push(error.message));
      await mobile.clock.install();
      await mobile.clock.pauseAt(new Date());
      await mobile.goto(URL);
      await mobile.evaluate(data => sessionStorage.setItem('snake.test.seed', JSON.stringify(data)), fixture({ food: 399 }));
      await mobile.reload();
      assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      assert.equal(await mobile.locator('#board').evaluate(el => el.width === Math.round(el.getBoundingClientRect().width)), true);
      await mobile.locator('#toggle').tap();
      await mobile.locator('[data-direction=up]').tap();
      await mobile.clock.runFor(120);
      await mobile.locator('#toggle').tap();
      assert.equal(await mobile.evaluate(() => JSON.parse(localStorage.getItem('ltto.arcade.snake.game.v1')).body[0]), 190);
      await mobile.locator('#toggle').tap();
      const box = await mobile.locator('#board').boundingBox();
      const cdp = await context.newCDPSession(mobile);
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await mobile.evaluate(() => {
        window.snakeTouchTrace = [];
        for (const method of ['turn', 'step']) {
          const original = SnakeCore.SnakeGame.prototype[method];
          SnakeCore.SnakeGame.prototype[method] = function (...args) {
            const result = original.apply(this, args);
            window.snakeTouchTrace.push({ method, args, result, queue: [...this.queue], status: this.status, direction: this.direction });
            return result;
          };
        }
      });
      const scrollBefore = await mobile.evaluate(() => scrollY);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      // 手势持续至少一帧；零时长 CDP 滑动会让 Chromium 抑制下一次点击。
      await mobile.waitForTimeout(40);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x - 60, y }] });
      await mobile.waitForTimeout(40);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await mobile.clock.runFor(120);
      assert.equal(await mobile.evaluate(() => scrollY), scrollBefore);
      assert.equal(await mobile.evaluate(() => window.snakeTouchTrace.some(entry => entry.method === 'turn' && entry.args[0] === 'left' && entry.result === true)), true);
      await mobile.locator('#toggle').tap();
      await mobile.getByRole('button', { name: '继续游戏', exact: true }).waitFor();
      assert.equal(await mobile.evaluate(() => JSON.parse(localStorage.getItem('ltto.arcade.snake.game.v1')).direction), 'left');
      await mobile.screenshot({ path: path.join(__dirname, 'mobile.png'), fullPage: true });
      const height = await mobile.evaluate(() => document.documentElement.scrollHeight);
      assert.ok(height > 844);
      await mobile.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      assert.ok(await mobile.evaluate(() => scrollY) > 0);
      assert.equal(await mobile.locator('body').evaluate(el => getComputedStyle(el).touchAction), 'auto');
      await mobile.setViewportSize({ width: 320, height: 700 });
      assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await context.close();
    });
    await run('mobile real clock swipe then pause tap', async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 });
      const mobile = await context.newPage();
      mobile.setDefaultTimeout(8000);
      mobile.on('pageerror', error => errors.push(error.message));
      await mobile.goto(URL);
      await mobile.locator('#mode').selectOption('wrap');
      await mobile.locator('#speed').selectOption('slow');
      await mobile.locator('#toggle').tap();
      const box = await mobile.locator('#board').boundingBox();
      const cdp = await context.newCDPSession(mobile);
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await mobile.waitForTimeout(40);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y - 60 }] });
      await mobile.waitForTimeout(40);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await mobile.waitForTimeout(220);
      await mobile.locator('#toggle').tap();
      await mobile.getByRole('button', { name: '继续游戏', exact: true }).waitFor();
      assert.equal(await mobile.evaluate(() => JSON.parse(localStorage.getItem('ltto.arcade.snake.game.v1')).direction), 'up');
      await context.close();
    });
    assert.deepEqual(errors, []);
    assert.ok(requests.every(url => url.startsWith(new globalThis.URL(URL).origin + '/')));
    assert.ok(requests.every(url => !/\/api\/|websocket/i.test(url)));
    console.log(JSON.stringify({ groups: results.length, pageErrors: errors.length, uniqueResources: [...new Set(requests)].length, results }, null, 2));
  } finally { if (browser) await browser.close(); if (server) server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
