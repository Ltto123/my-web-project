"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Core = require("./core.js");
const source = fs.readFileSync(path.join(__dirname, "game.js"), "utf8");

// 使用可控的真实时间和绘制回调调度，检验页面控制与规则模块之间的连接。
function environment({ blockedStorage = false, trackRecords = false, initialStorage = [] } = {}) {
    let now = 0;
    let currentState;
    let frameId = 0;
    const frames = new Map();
    const elements = new Map();
    const documentEvents = new Map();
    const windowEvents = new Map();
    const values = new Map(initialStorage);
    const publications = [];
    const context = new Proxy({}, {
        get(object, key) { return object[key] || (object[key] = () => {}); },
        set(object, key, value) { object[key] = value; return true; },
    });
    function element(id) {
        if (!elements.has(id)) elements.set(id, {
            id, dataset: {}, value: 0, disabled: false, textContent: "", innerHTML: "",
            listeners: new Map(),
            addEventListener(name, callback) { this.listeners.set(name, callback); },
            setAttribute() {},
            getContext() { return context; },
            getBoundingClientRect() { return { width: 500, height: 500 }; },
            closest() { return null; },
            click() { this.listeners.get("click")?.(); },
        });
        return elements.get(id);
    }
    const storage = {
        getItem(key) { if (blockedStorage) throw new Error("Storage denied"); return values.get(key) ?? null; },
        setItem(key, value) { if (blockedStorage) throw new Error("Storage denied"); values.set(key, value); },
        removeItem(key) { if (blockedStorage) throw new Error("Storage denied"); values.delete(key); },
    };
    const document = {
        hidden: false, documentElement: {}, getElementById: element,
        addEventListener(name, callback) { documentEvents.set(name, callback); },
    };
    const sandbox = {
        console, Math, Set, Array, Number, JSON, document,
        performance: { now: () => now },
        getComputedStyle: () => ({ getPropertyValue: () => "#eeeeee" }),
        requestAnimationFrame(callback) { frames.set(++frameId, callback); return frameId; },
        cancelAnimationFrame(id) { frames.delete(id); },
        window: {
            StackCore: { ...Core, createGame() { currentState = Core.createGame(); return currentState; } },
            Arcade: trackRecords ? { recordBest(result) { publications.push({ ...result }); } } : undefined,
            localStorage: storage,
            matchMedia: () => ({ matches: false }), devicePixelRatio: 1,
            addEventListener(name, callback) { windowEvents.set(name, callback); },
        },
    };
    vm.runInNewContext(source, sandbox, { filename: "stack/game.js" });
    return {
        element,
        state: () => currentState,
        publications,
        stored: (key) => values.get(key),
        pendingFrames: () => frames.size,
        setTime(value) { now = value; },
        tick(time) {
            now = time;
            const callbacks = [...frames.values()];
            frames.clear();
            for (const callback of callbacks) callback(time);
        },
        hide() { document.hidden = true; documentEvents.get("visibilitychange")(); },
        show() { document.hidden = false; documentEvents.get("visibilitychange")(); },
        blur() { windowEvents.get("blur")(); },
    };
}

for (const fps of [30, 40, 60, 120]) {
    test(`landing at the same real timestamp is perfect at ${fps} fps`, () => {
        const env = environment();
        env.element("drop").click();
        env.tick(0);
        const alignmentTime = 160 / 112 * 1000;
        for (let time = 1000 / fps; time < alignmentTime; time += 1000 / fps) env.tick(time);
        env.setTime(alignmentTime);
        env.element("drop").click();
        assert.equal(env.state().score, 1);
        assert.equal(env.state().layers.at(-1).width, 200);
        assert.equal(env.state().streak, 1);
    });
}

test("a delayed first drawing callback does not delay the motion clock", () => {
    const env = environment();
    env.element("drop").click();
    env.tick(50);
    assert.ok(Math.abs(env.state().moving.x - (-160 + 112 * 0.05)) < 1e-8);
});

test("pause and background stop all animation callbacks and preserve the run", () => {
    const env = environment();
    env.element("drop").click();
    env.tick(0);
    env.tick(100);
    env.element("pause").click();
    assert.equal(env.state().status, "paused");
    assert.equal(env.pendingFrames(), 0);
    const x = env.state().moving.x;
    env.tick(5000);
    assert.equal(env.state().moving.x, x);
    env.element("pause").click();
    assert.equal(env.pendingFrames(), 1);
    env.hide();
    assert.equal(env.state().status, "paused");
    assert.equal(env.pendingFrames(), 0);
    env.show();
    assert.equal(env.pendingFrames(), 0);
    assert.equal(env.state().status, "paused");
});

test("fifty restarts never accumulate animation loops", () => {
    const env = environment();
    for (let run = 0; run < 50; run += 1) {
        env.element("drop").click();
        assert.equal(env.pendingFrames(), 1);
        env.element("restart").click();
        assert.equal(env.pendingFrames(), 0);
        assert.equal(env.state().status, "ready");
        assert.equal(env.state().score, 0);
        assert.equal(env.state().layers.length, 1);
    }
});

test("denied browser storage still permits a complete input lifecycle", () => {
    const env = environment({ blockedStorage: true });
    env.element("drop").click();
    env.tick(0);
    env.tick(100);
    env.setTime(200);
    env.element("drop").click();
    assert.equal(env.state().score, 1);
    env.blur();
    assert.equal(env.state().status, "paused");
    assert.equal(env.pendingFrames(), 0);
    assert.match(env.element("storage-note").textContent, /存储不可用/);
});

test("a higher abandoned run stays the public best after a lower failed run", () => {
    const env = environment({ trackRecords: true });
    let now = 0;
    function advance(milliseconds) {
        const target = now + milliseconds;
        for (let time = now + 25; time < target; time += 25) env.tick(time);
        now = target;
        env.setTime(now);
    }
    env.element("drop").click();
    for (let level = 0; level < 3; level += 1) {
        advance(160 / Core.speedFor(level) * 1000);
        env.element("drop").click();
    }
    assert.equal(env.state().score, 3);
    assert.equal(env.publications.at(-1).value, 3);

    env.element("restart").click();
    env.element("drop").click();
    advance(200);
    env.element("drop").click();
    assert.equal(env.state().score, 1);
    advance(200);
    env.element("drop").click();
    assert.equal(env.state().status, "gameover");
    assert.equal(env.state().score, 1);
    assert.equal(env.element("best").textContent, "3");
    assert.equal(env.stored("ltto.arcade.stack.best.v1"), "3");
    assert.equal(env.publications.at(-1).value, 3);
    assert.equal(env.publications.at(-1).label, "3 层");
    assert.equal(env.publications.at(-1).mode, "classic");
});

test("opening an existing local best synchronizes the public record", () => {
    const env = environment({ trackRecords: true, initialStorage: [["ltto.arcade.stack.best.v1", "17"]] });
    assert.equal(env.element("best").textContent, "17");
    assert.equal(env.publications.at(-1).value, 17);
    assert.equal(env.publications.at(-1).label, "17 层");
});
