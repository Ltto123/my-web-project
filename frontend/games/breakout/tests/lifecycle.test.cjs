'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const core = require('../core.js');
const storage = require('../storage.js');

// 使用真实物理、存储和页面脚本；仅替代浏览器的 DOM、绘图、时钟及音频设备。
function pageHarness({ delaySuspend = false } = {}) {
    let game, audio, nextFrame = 0;
    const frames = new Map();
    const elements = new Map();
    const targets = [];
    const saved = new Map();
    const drawing = new Proxy({}, {
        get(target, key) { return target[key] || (() => {}); },
        set(target, key, value) { target[key] = value; return true; }
    });
    function eventTarget(properties = {}) {
        const handlers = new Map();
        const target = Object.assign(properties, {
            addEventListener(type, callback) {
                if (!handlers.has(type)) handlers.set(type, []);
                handlers.get(type).push(callback);
            },
            dispatch(type, event = {}) {
                for (const callback of handlers.get(type) || []) callback(event);
            },
            listenerCount() { return [...handlers.values()].reduce((total, callbacks) => total + callbacks.length, 0); }
        });
        targets.push(target);
        return target;
    }
    function element(id) {
        if (!elements.has(id)) {
            elements.set(id, eventTarget({
                id, textContent: '', hidden: false, disabled: false,
                tagName: id === 'board' ? 'CANVAS' : 'BUTTON',
                classList: { toggle() {} },
                getContext() { return drawing; },
                setAttribute() {}, focus() {}, setPointerCapture() {},
                getBoundingClientRect() { return { left: 0, width: 480 }; }
            }));
        }
        return elements.get(id);
    }
    class AudioDevice {
        constructor() {
            this.state = 'running';
            this.currentTime = 0;
            this.pendingResumes = [];
            this.pendingSuspends = [];
            audio = this;
        }
        suspend() {
            if (delaySuspend) return new Promise(resolve => this.pendingSuspends.push(() => { this.state = 'suspended'; resolve(); }));
            this.state = 'suspended'; return Promise.resolve();
        }
        resume() {
            // 可延迟音频设备恢复，用于复现切后台时恢复承诺尚未兑现的竞态。
            return new Promise(resolve => this.pendingResumes.push(() => { this.state = 'running'; resolve(); }));
        }
        flushResumes() {
            const pending = this.pendingResumes.splice(0);
            for (const resolve of pending) resolve();
        }
        flushSuspends() {
            const pending = this.pendingSuspends.splice(0);
            for (const resolve of pending) resolve();
        }
        createOscillator() {
            return { frequency: { setValueAtTime() {} }, connect() {}, disconnect() {}, start() {}, stop() {}, onended: null };
        }
        createGain() {
            return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {}, disconnect() {} };
        }
    }
    const document = eventTarget({ hidden: false, documentElement: {}, getElementById: element });
    const window = eventTarget({
        BreakoutCore: { ...core, Game: class extends core.Game { constructor() { super(); game = this; } } },
        BreakoutStorage: { createStore: () => storage.createStore(() => ({
            getItem: key => saved.get(key) ?? null,
            setItem: (key, value) => saved.set(key, value)
        })) },
        devicePixelRatio: 1,
        matchMedia: () => ({ matches: false }),
        AudioContext: AudioDevice
    });
    const context = vm.createContext({
        window, document, console,
        getComputedStyle: () => ({ getPropertyValue: () => '#000' }),
        requestAnimationFrame: callback => { frames.set(++nextFrame, callback); return nextFrame; },
        cancelAnimationFrame: id => frames.delete(id)
    });
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../game.js'), 'utf8'), context);
    return {
        get game() { return game; }, get audio() { return audio; },
        get pendingFrames() { return frames.size; },
        get listeners() { return targets.reduce((total, target) => total + target.listenerCount(), 0); },
        click(id) { assert.equal(element(id).disabled, false); element(id).dispatch('click'); },
        frame(timestamp) {
            const pending = [...frames];
            frames.clear();
            for (const [, callback] of pending) callback(timestamp);
        },
        hide() { document.hidden = true; document.dispatch('visibilitychange'); },
        key(code, repeat = false) {
            const event = { code, repeat, target: element('board'), prevented: false, preventDefault() { this.prevented = true; } };
            window.dispatch('keydown', event);
            return event;
        }
    };
}

test('待发球状态暂停再恢复不创建或运行音频，也不启动动画', () => {
    const page = pageHarness();
    page.click('mute');
    page.click('pause');
    page.click('action');
    assert.equal(page.game.status, 'ready');
    assert.equal(page.pendingFrames, 0);
    assert.ok(!page.audio || page.audio.state !== 'running');
});

test('进入下一关停在待发球状态时音频保持暂停', () => {
    const page = pageHarness();
    page.click('mute');
    page.click('action');
    assert.equal(page.audio.state, 'running');
    page.click('pause');
    page.game.status = 'level-cleared';
    page.click('action');
    page.audio.flushResumes();
    assert.equal(page.game.status, 'ready');
    assert.equal(page.pendingFrames, 0);
    assert.notEqual(page.audio.state, 'running');
});

for (const interruption of ['pause', 'hidden', 'mute']) {
    test('音频恢复迟兑现后仍服从 ' + interruption + ' 状态', async () => {
        const page = pageHarness();
        page.click('mute');
        page.click('action');
        page.click('pause');
        page.click('action');
        assert.ok(page.audio.pendingResumes.length > 0);
        if (interruption === 'hidden') page.hide();
        else page.click(interruption);
        page.audio.flushResumes();
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(page.audio.state, 'suspended');
        if (interruption !== 'mute') {
            assert.equal(page.game.status, 'paused');
            assert.equal(page.pendingFrames, 0);
        }
    });
}

test('连续重开100次不增加监听器或动画循环，切后台取消剩余帧', () => {
    const page = pageHarness();
    const listeners = page.listeners;
    for (let count = 0; count < 100; count++) {
        page.click('restart');
        assert.equal(page.pendingFrames, 0);
        page.click('action');
        assert.equal(page.pendingFrames, 1);
        page.frame(1000 + count * 20);
        assert.equal(page.pendingFrames, 1);
        assert.equal(page.listeners, listeners);
    }
    page.hide();
    assert.equal(page.pendingFrames, 0);
    assert.equal(page.game.status, 'paused');
});

test('按住空格时每个重复事件均阻止页面滚动，且只发球一次', () => {
    const page = pageHarness();
    assert.equal(page.key('Space').prevented, true);
    for (let count = 0; count < 20; count++) assert.equal(page.key('Space', true).prevented, true);
    assert.equal(page.game.status, 'playing');
    assert.equal(page.pendingFrames, 1);
});

test('暂停音频迟兑现但用户已继续时，应恢复当前游戏音频', async () => {
    const page = pageHarness({ delaySuspend: true });
    page.click('mute');
    page.click('action');
    page.click('pause');
    assert.ok(page.audio.pendingSuspends.length > 0);
    page.click('action');
    assert.equal(page.game.status, 'playing');
    // 先兑现之前的恢复，再让旧暂停完成，模拟音频设备线程晚于界面操作。
    page.audio.flushResumes();
    await Promise.resolve();
    page.audio.flushSuspends();
    await Promise.resolve();
    await Promise.resolve();
    assert.ok(page.audio.pendingResumes.length > 0, '旧暂停兑现后必须按最新游玩意图重新恢复音频');
    page.audio.flushResumes();
    await Promise.resolve();
    assert.equal(page.audio.state, 'running');
    assert.equal(page.game.status, 'playing');
    assert.equal(page.pendingFrames, 1);
});
