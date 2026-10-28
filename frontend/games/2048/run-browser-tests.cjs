"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

(async () => {
    const browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const root = path.resolve(__dirname, "../..");
    const errors = [];
    const requests = [];
    const mime = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml" };
    await context.route("http://127.0.0.1:8264/**", async (route) => {
        const url = new URL(route.request().url());
        const file = path.resolve(root, `.${decodeURIComponent(url.pathname)}`);
        if (!file.startsWith(root + path.sep)) return route.fulfill({ status: 403 });
        if (!fs.existsSync(file)) return route.fulfill({ status: 404, body: "not found" });
        await route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: mime[path.extname(file)] || "application/octet-stream" });
    });
    await context.addInitScript(() => {
        window.__activity = { timeouts: 0, intervals: 0, frames: 0, listeners: 0 };
        for (const [name, key] of [["setTimeout", "timeouts"], ["setInterval", "intervals"], ["requestAnimationFrame", "frames"]]) {
            const original = window[name];
            window[name] = function (...args) { window.__activity[key] += 1; return original.apply(this, args); };
        }
        const add = EventTarget.prototype.addEventListener;
        EventTarget.prototype.addEventListener = function (...args) { window.__activity.listeners += 1; return add.apply(this, args); };
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.setDefaultNavigationTimeout(10000);
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (request) => requests.push(request.url()));
    const run = eval(`(${fs.readFileSync(path.join(__dirname, "browser.test.js"), "utf8")})`);
    try {
        const passed = await run(page);
        await page.emulateMedia({ reducedMotion: "reduce" });
        const baseline = await page.evaluate(() => ({ ...window.__activity, nodes: document.querySelectorAll("*").length }));
        for (let index = 0; index < 25; index += 1) {
            await page.locator("#restart-button").click();
            await page.locator("#confirm-restart").click();
            await page.keyboard.press("ArrowLeft");
            await page.keyboard.press("ArrowDown");
        }
        const afterRestarts = await page.evaluate(() => ({ ...window.__activity, nodes: document.querySelectorAll("*").length }));
        if (baseline.listeners !== afterRestarts.listeners || baseline.nodes !== afterRestarts.nodes) throw new Error("重开后监听器或节点增加");
        if (afterRestarts.intervals || afterRestarts.frames) throw new Error("意外渲染循环");
        passed.push("25次重开节点/监听器稳定");
        const requestCount = requests.length;
        await page.waitForTimeout(1000);
        if (requests.length !== requestCount) throw new Error("静止期间发起网络请求");
        const idleActivity = await page.evaluate(() => ({ ...window.__activity, animations: document.getAnimations().length }));
        if (idleActivity.animations) throw new Error("静止仍有动画");
        passed.push("静止无计时器/动画/网络请求");

        await page.evaluate(() => {
            localStorage.setItem("ltto.arcade.2048.save", JSON.stringify({ version: 1, state: {
                board: [[2, 4, 16, 64], [4, 16, 128, 512], [2, 8, 64, 1024], [0, 0, 2, 8]],
                score: 3048, won: false, continued: false, over: false,
            }, undo: null }));
            localStorage.setItem("ltto.arcade.2048.best", "5120");
        });
        await page.reload();
        await page.locator("#resume-button").click();
        await page.locator(".game-title").click();
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.screenshot({ path: path.join(__dirname, "desktop.png"), fullPage: true });
        await page.setViewportSize({ width: 375, height: 812 });
        await page.screenshot({ path: path.join(__dirname, "mobile.png"), fullPage: true });
        const mobile = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
        await mobile.route("http://127.0.0.1:8264/**", async (route) => {
            const file = path.resolve(root, `.${new URL(route.request().url()).pathname}`);
            await route.fulfill({ status: 200, body: fs.readFileSync(file), contentType: mime[path.extname(file)] || "application/octet-stream" });
        });
        const touchPage = await mobile.newPage();
        await touchPage.goto("http://127.0.0.1:8264/games/2048/index.html");
        await touchPage.evaluate(() => {
            localStorage.setItem("ltto.arcade.2048.save", JSON.stringify({ version: 1, state: {
                board: [[0, 2, 4, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
                score: 0, won: false, continued: false, over: false,
            }, undo: null }));
        });
        await touchPage.reload();
        await touchPage.locator("#resume-button").click();
        const box = await touchPage.locator("#board").boundingBox();
        const client = await mobile.newCDPSession(touchPage);
        await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + box.width * 0.8, y: box.y + box.height / 2 }] });
        await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: box.x + box.width * 0.2, y: box.y + box.height / 2 }] });
        await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        if (!(await touchPage.evaluate(() => JSON.parse(localStorage.getItem("ltto.arcade.2048.save")).state.board[0][0] === 2))) throw new Error("真触摸滑动失败");
        passed.push("手机真实触摸事件滑动");
        await mobile.close();

        await page.addInitScript(() => {
            Storage.prototype.getItem = () => { throw new DOMException("blocked", "SecurityError"); };
            Storage.prototype.setItem = () => { throw new DOMException("blocked", "QuotaExceededError"); };
        });
        await page.reload();
        await page.keyboard.press("ArrowLeft");
        await page.keyboard.press("ArrowDown");
        if (!(await page.locator("#storage-status").innerText()).includes("仍可游玩")) throw new Error("存储禁用提示缺失");
        if (await page.locator(".tile:not([data-value='0'])").count() < 2) throw new Error("存储禁用时不能玩");
        passed.push("存储禁用继续游玩");
        if (errors.length) throw new Error(errors.join("\n"));
        const result = { passed, errors, baseline, afterRestarts, idleActivity, resources: [...new Set(requests)] };
        fs.writeFileSync(path.join(__dirname, "validation.json"), JSON.stringify(result, null, 2).replace(/\n/g, "\r\n") + "\r\n");
        console.log(JSON.stringify(result, null, 2));
    } finally { await browser.close(); }
})().catch((error) => { console.error(error); process.exitCode = 1; });
