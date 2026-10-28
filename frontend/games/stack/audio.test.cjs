"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Core = require("./core.js");
const source = fs.readFileSync(path.join(__dirname, "game.js"), "utf8");

// AudioContext 的运行状态由音频线程异步更新；显式控制完成时机来复现竞态。
function environment() {
    let audio;
    const pendingAudio = [];
    const elements = new Map();
    const documentEvents = new Map();
    const drawing = new Proxy({}, {
        get(object, key) { return object[key] || (object[key] = () => {}); },
        set(object, key, value) { object[key] = value; return true; },
    });
    function element(id) {
        if (!elements.has(id)) elements.set(id, {
            dataset: {}, listeners: new Map(),
            getContext() { return drawing; },
            getBoundingClientRect() { return { width: 500, height: 600 }; },
            addEventListener(name, callback) { this.listeners.set(name, callback); },
            setAttribute() {},
            click() { this.listeners.get("click")?.(); },
        });
        return elements.get(id);
    }
    class AsyncAudioContext {
        constructor() { audio = this; this.state = "running"; this.currentTime = 0; }
        changeState(nextState) {
            return new Promise((resolve) => pendingAudio.push(() => {
                this.state = nextState;
                resolve();
            }));
        }
        suspend() { return this.changeState("suspended"); }
        resume() { return this.changeState("running"); }
    }
    const document = {
        hidden: false, documentElement: {}, getElementById: element,
        addEventListener(name, callback) { documentEvents.set(name, callback); },
    };
    const sandbox = {
        console, document, performance: { now: () => 1000 },
        getComputedStyle: () => ({ getPropertyValue: () => "#eeeeee" }),
        requestAnimationFrame: () => 1, cancelAnimationFrame() {},
        window: {
            StackCore: Core, AudioContext: AsyncAudioContext,
            localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
            matchMedia: () => ({ matches: false }), addEventListener() {},
        },
    };
    vm.runInNewContext(source, sandbox, { filename: "stack/game.js" });
    async function settleAudio() {
        // 等待 Promise 级联和所有已请求的音频切换，但拒绝无界调度。
        for (let turn = 0; turn < 40; turn += 1) {
            await Promise.resolve();
            const operation = pendingAudio.shift();
            if (operation) operation();
        }
        assert.equal(pendingAudio.length, 0, "audio transitions must finish in bounded steps");
    }
    return {
        element, settleAudio,
        audioState: () => audio?.state,
        gameState: () => element("field").dataset.status,
        async startAudibleGame() {
            element("mute").click();
            element("drop").click();
            await settleAudio();
            assert.equal(audio.state, "running");
        },
        hide() { document.hidden = true; documentEvents.get("visibilitychange")(); },
    };
}

test("rapid pause then resume leaves audio running after pending suspend resolves", async () => {
    const env = environment();
    await env.startAudibleGame();
    env.element("pause").click();
    env.element("pause").click();
    assert.equal(env.gameState(), "running");
    await env.settleAudio();
    assert.equal(env.audioState(), "running");
});

test("rapid mute then unmute leaves audio running after pending suspend resolves", async () => {
    const env = environment();
    await env.startAudibleGame();
    env.element("mute").click();
    env.element("mute").click();
    assert.equal(env.gameState(), "running");
    assert.equal(env.element("mute").textContent, "声音：开");
    await env.settleAudio();
    assert.equal(env.audioState(), "running");
});

test("hiding the page during a pending resume ultimately suspends audio", async () => {
    const env = environment();
    await env.startAudibleGame();
    env.element("pause").click();
    await env.settleAudio();
    assert.equal(env.audioState(), "suspended");
    env.element("pause").click();
    env.hide();
    await env.settleAudio();
    assert.equal(env.gameState(), "paused");
    assert.equal(env.audioState(), "suspended");
});

test("restart returns to ready and suspends an unmuted audio context", async () => {
    const env = environment();
    await env.startAudibleGame();
    env.element("restart").click();
    assert.equal(env.gameState(), "ready");
    await env.settleAudio();
    assert.equal(env.audioState(), "suspended");
});
