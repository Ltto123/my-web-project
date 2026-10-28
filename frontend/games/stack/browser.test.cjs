"use strict";
// 本地验证：NODE_PATH 指向现有 Playwright 包后运行；不下载依赖。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { chromium } = require("playwright");
const Core = require("./core.js");
const root = path.resolve(__dirname, "../..");
const SAVE_KEY = "ltto.arcade.stack.run.v1";
const BEST_KEY = "ltto.arcade.stack.best.v1";
const report = { checks: [], consoleErrors: [], network: [], metrics: {} };
const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    const file = path.resolve(root, "." + decodeURIComponent(url.pathname));
    if (!file.startsWith(root + path.sep)) { response.writeHead(403).end(); return; }
    fs.readFile(file, (error, data) => {
        if (error) { response.writeHead(404).end(); return; }
        response.setHeader("Content-Type", ({ ".html": "text/html; charset=utf-8", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml" })[path.extname(file)] || "application/octet-stream");
        response.end(data);
    });
});
function fixture() {
    // 明确的三层窄平台，恢复后再点击必定落空。
    const clean = Core.createGame(); Core.start(clean);
    clean.moving.x = 120; Core.drop(clean);
    for (let i = 0; i < 2; i += 1) { clean.moving.x = clean.layers.at(-1).x; Core.drop(clean); }
    clean.moving.x = clean.layers.at(-1).x + 145; clean.moving.direction = 1;
    return Core.serialize(clean);
}
async function instrument(page, { save = null, brokenStorage = false } = {}) {
    page.on("pageerror", (error) => report.consoleErrors.push(error.message));
    page.on("request", (request) => report.network.push(request.url()));
    await page.addInitScript(({ save, brokenStorage, saveKey }) => {
        const pending = new Set();
        const nativeRequest = window.requestAnimationFrame;
        const nativeCancel = window.cancelAnimationFrame;
        const metric = window.__stackMetrics = { frames: 0, maxPending: 0, pending: 0, listeners: 0, callbackTotalMs: 0, callbackMaxMs: 0 };
        window.requestAnimationFrame = (callback) => {
            let id = nativeRequest((time) => {
                pending.delete(id); metric.pending = pending.size; metric.frames++;
                const before = performance.now(); callback(time);
                const cost = performance.now() - before;
                metric.callbackTotalMs += cost; metric.callbackMaxMs = Math.max(metric.callbackMaxMs, cost);
            });
            pending.add(id); metric.pending = pending.size; metric.maxPending = Math.max(metric.maxPending, pending.size);
            return id;
        };
        window.cancelAnimationFrame = (id) => { pending.delete(id); metric.pending = pending.size; nativeCancel(id); };
        const originalListen = EventTarget.prototype.addEventListener;
        EventTarget.prototype.addEventListener = function (...args) { metric.listeners++; return originalListen.apply(this, args); };
        if (save !== null) localStorage.setItem(saveKey, save);
        if (brokenStorage) {
            for (const method of ["getItem", "setItem", "removeItem"]) Storage.prototype[method] = () => { throw new DOMException("blocked", "SecurityError"); };
        }
    }, { save, brokenStorage, saveKey: SAVE_KEY });
}
(async () => {
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const browser = await chromium.launch({ headless: true, channel: "chrome", args: ["--no-proxy-server"] });
    try {
        const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const page = await context.newPage(); await instrument(page);
        await page.goto(base + "/games/stack/index.html"); await page.waitForLoadState("networkidle");
        assert.equal(await page.locator("#field").getAttribute("data-status"), "ready");
        assert.equal(await page.evaluate(() => window.__stackMetrics.frames), 0);
        await page.screenshot({ path: path.join(__dirname, "desktop.png"), fullPage: true });
        await page.locator("#drop").click(); await page.waitForTimeout(100);
        assert.equal(await page.locator("#field").getAttribute("data-status"), "running");
        await page.locator("#pause").click();
        const pausedFrames = await page.evaluate(() => window.__stackMetrics.frames);
        await page.waitForTimeout(180);
        assert.equal(await page.evaluate(() => window.__stackMetrics.frames), pausedFrames);
        assert.equal(await page.evaluate(() => window.__stackMetrics.pending), 0);
        report.checks.push("initial idle and paused have zero frame requests; start/pause/resume");
        await page.locator("#pause").click(); await page.waitForTimeout(80);
        const requestCount = report.network.length;
        await page.waitForTimeout(600);
        assert.equal(report.network.length, requestCount);
        const client = await context.newCDPSession(page); await client.send("Performance.enable");
        const beforeRestart = (await client.send("Performance.getMetrics")).metrics;
        report.metrics.clientHeapBeforeRestartsBytes = beforeRestart.find((item) => item.name === "JSHeapUsedSize").value;
        const timing = await page.evaluate(() => window.__stackMetrics);
        report.metrics.averageAnimationCallbackMs = timing.callbackTotalMs / timing.frames;
        report.metrics.maxAnimationCallbackMs = timing.callbackMaxMs;
        const listeners = await page.evaluate(() => window.__stackMetrics.listeners);
        for (let i = 0; i < 20; i += 1) { await page.locator("#restart").click(); await page.locator("#drop").click(); }
        assert.equal(await page.evaluate(() => window.__stackMetrics.listeners), listeners);
        assert.equal(await page.evaluate(() => window.__stackMetrics.maxPending), 1);
        const afterRestart = (await client.send("Performance.getMetrics")).metrics;
        report.metrics.clientHeapAfterRestartsBytes = afterRestart.find((item) => item.name === "JSHeapUsedSize").value;
        report.checks.push("20 restarts retain one animation loop and unchanged listener count");
        await page.evaluate(() => window.dispatchEvent(new Event("blur")));
        assert.equal(await page.locator("#field").getAttribute("data-status"), "paused");
        await page.reload(); await page.waitForLoadState("networkidle");
        assert.equal(await page.locator("#field").getAttribute("data-status"), "paused");
        assert.equal(await page.evaluate(() => window.__stackMetrics.pending), 0);
        report.checks.push("blur and refresh restore only as paused");
        await page.locator("#drop").click();
        await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: true }); document.dispatchEvent(new Event("visibilitychange")); });
        assert.equal(await page.locator("#field").getAttribute("data-status"), "paused");
        await page.evaluate(() => { Object.defineProperty(document, "hidden", { configurable: true, value: false }); document.dispatchEvent(new Event("visibilitychange")); });
        assert.equal(await page.locator("#field").getAttribute("data-status"), "paused");
        report.checks.push("hidden document stops immediately; becoming visible requires manual resume");
        await page.locator("#mute").click();
        assert.equal(await page.locator("#mute").getAttribute("aria-pressed"), "false");
        await page.reload(); await page.waitForLoadState("networkidle");
        assert.equal(await page.locator("#mute").getAttribute("aria-pressed"), "false");
        report.checks.push("mute preference survives reload");
        await page.locator("#restart").click(); await page.locator("#tower").focus();
        await page.keyboard.press("Space"); await page.waitForTimeout(180); await page.keyboard.press("p");
        assert.equal(await page.locator("#field").getAttribute("data-status"), "paused");
        await page.keyboard.press("r"); assert.equal(await page.locator("#field").getAttribute("data-status"), "ready");
        report.checks.push("keyboard Space/P/R and canvas focus work");
        await page.locator("#drop").focus(); await page.keyboard.down("Enter"); await page.waitForTimeout(180);
        await page.keyboard.down("Enter"); await page.keyboard.up("Enter");
        assert.equal(await page.locator("#score").innerText(), "0");
        report.checks.push("holding Enter on the action button does not repeat drops");
        await page.locator("#pause").click();
        const narrow = await context.newPage(); await instrument(narrow, { save: fixture() });
        await narrow.goto(base + "/games/stack/index.html"); await narrow.waitForLoadState("networkidle");
        assert.equal(await narrow.locator("#score").innerText(), "3");
        await narrow.locator("#drop").click(); await narrow.waitForTimeout(180); await narrow.locator("#drop").click();
        assert.equal(await narrow.locator("#field").getAttribute("data-status"), "gameover");
        assert.equal(await narrow.evaluate((key) => localStorage.getItem(key), SAVE_KEY), null);
        assert.equal(await narrow.locator("#best").innerText(), "3");
        assert.equal(await narrow.evaluate(() => window.Arcade.getBest("stack", "classic").value), 3);
        assert.equal(await narrow.evaluate(() => window.__stackMetrics.pending), 0);
        report.checks.push("miss ends run, clears saved run, publishes personal record, and stops animation");
        await narrow.locator("#drop").click(); assert.equal(await narrow.locator("#score").innerText(), "0");
        report.checks.push("replay begins cleanly after game over");
        const mobileContext = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
        const mobile = await mobileContext.newPage(); await instrument(mobile);
        await mobile.goto(base + "/games/stack/index.html"); await mobile.waitForLoadState("networkidle");
        assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
        const canvasRatio = await mobile.locator("#tower").evaluate((el) => el.width / el.getBoundingClientRect().width);
        assert.ok(canvasRatio <= 1.51);
        await mobile.screenshot({ path: path.join(__dirname, "mobile.png"), fullPage: true });
        await mobile.locator("#tower").tap(); await mobile.waitForTimeout(180); await mobile.locator("#tower").tap();
        assert.equal(await mobile.locator("#score").innerText(), "1");
        await mobile.locator("#pause").tap(); assert.equal(await mobile.evaluate(() => window.__stackMetrics.pending), 0);
        report.checks.push("390px mobile: no overflow, touch drops once, DPR capped to 1.5, pause works");
        report.metrics.mobileCanvasRatio = canvasRatio;
        await mobile.setViewportSize({ width: 320, height: 568 });
        assert.equal(await mobile.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
        report.checks.push("320px viewport has no horizontal overflow");
        const blockedContext = await browser.newContext(); const blocked = await blockedContext.newPage();
        await instrument(blocked, { brokenStorage: true }); await blocked.goto(base + "/games/stack/index.html");
        await blocked.locator("#drop").click(); await blocked.waitForTimeout(180); await blocked.locator("#drop").click();
        assert.equal(await blocked.locator("#score").innerText(), "1");
        assert.match(await blocked.locator("#storage-note").innerText(), /不可用/);
        report.checks.push("blocked storage still allows playing and scoring");
        const broken = await blockedContext.newPage(); await instrument(broken, { save: "{" });
        await broken.goto(base + "/games/stack/index.html");
        assert.equal(await broken.locator("#field").getAttribute("data-status"), "ready");
        report.checks.push("corrupted saved JSON falls back to a new game");
        const tallState = Core.createGame(); Core.start(tallState);
        for (let i = 0; i < 48; i += 1) { tallState.moving.x = tallState.layers.at(-1).x; Core.drop(tallState); }
        const tall = await context.newPage(); await instrument(tall, { save: Core.serialize(tallState) });
        await tall.goto(base + "/games/stack/index.html"); await tall.waitForLoadState("networkidle");
        await tall.locator("#drop").click(); await tall.waitForTimeout(100);
        await tall.screenshot({ path: path.join(__dirname, "tower.png"), fullPage: true });
        await tall.locator("#pause").click();
        assert.equal(await tall.locator("#score").innerText(), "48");
        assert.equal((await tall.evaluate((key) => JSON.parse(localStorage.getItem(key)), SAVE_KEY)).layers.length, 20);
        report.checks.push("48-layer restored tower keeps at most 20 layers and renders camera correctly");
        assert.deepEqual(report.consoleErrors, []);
        assert.ok(report.network.every((url) => url.startsWith(base + "/")));
        report.metrics.uniqueResources = [...new Set(report.network.map((url) => url.replace(base, "")))];
        report.metrics.desktopLoopMaximum = await page.evaluate(() => window.__stackMetrics.maxPending);
        console.log(JSON.stringify(report, null, 2));
        fs.writeFileSync(path.join(__dirname, "browser-results.json"), JSON.stringify(report, null, 2).replace(/\n/g, "\r\n") + "\r\n");
    } finally { await browser.close(); server.close(); }
})().catch((error) => { console.error(error); server.close(); process.exitCode = 1; });
