'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createStore } = require('../storage.js');
const BEST = 'ltto.arcade.breakout.best';
const MUTED = 'ltto.arcade.breakout.muted';

function memoryStorage(initial = {}) {
    const values = new Map(Object.entries(initial));
    return {
        getItem(key) { return values.has(key) ? values.get(key) : null; },
        setItem(key, value) { values.set(key, String(value)); },
        values
    };
}

test('空存储提供零纪录、默认静音且可用', () => {
    const store = createStore(() => memoryStorage());
    assert.deepEqual(store.load(), { best: 0, muted: true });
    assert.equal(store.available, true);
});

test('读取合法边界纪录以及明确的音量偏好', () => {
    for (const best of [0, 10, 1560]) {
        for (const muted of [true, false]) {
            const storage = memoryStorage({ [BEST]: String(best), [MUTED]: String(muted) });
            assert.deepEqual(createStore(() => storage).load(), { best, muted });
        }
    }
});

test('损坏、超长、越界或非整数纪录被忽略', () => {
    const bad = ['-1', '1561', 'NaN', 'Infinity', '1.5', '1e2', '0x10', ' 100 ', '',
        '9'.repeat(65), '{}', 'null', '__proto__', 'true', '１２', null, undefined, 100, {}];
    for (const value of bad) {
        const storage = memoryStorage({ [BEST]: value });
        assert.equal(createStore(() => storage).load().best, 0, String(value));
    }
});

test('静音值只接受两个布尔字符串，异常值默认静音', () => {
    for (const value of ['0', '1', 'False', ' true ', '{}', '', 'x'.repeat(1024), false, null]) {
        const storage = memoryStorage({ [MUTED]: value });
        assert.equal(createStore(() => storage).load().muted, true);
    }
});

test('保存个人最佳只增不减，使用独立命名空间', () => {
    const storage = memoryStorage({ other: 'keep' });
    const store = createStore(() => storage);
    assert.equal(store.saveBest(120), 120);
    assert.equal(store.saveBest(10), 120);
    assert.equal(store.saveBest(1560), 1560);
    assert.equal(storage.getItem(BEST), '1560');
    assert.equal(storage.getItem('other'), 'keep');
    assert.deepEqual(Array.from(storage.values.keys()).sort(), [BEST, 'other'].sort());
});

test('无效成绩不污染当前纪录', () => {
    const storage = memoryStorage({ [BEST]: '120' });
    const store = createStore(() => storage);
    store.load();
    for (const value of [-1, 1561, 1.5, NaN, Infinity, '130', null, undefined, {}]) {
        assert.equal(store.saveBest(value), 120);
    }
    assert.equal(store.load().best, 120);
    assert.equal(storage.getItem(BEST), '120');
});

test('保存成绩前读取其他标签页更好的纪录', () => {
    const storage = memoryStorage({ [BEST]: '100' });
    const first = createStore(() => storage);
    const second = createStore(() => storage);
    first.load();
    second.load();
    second.saveBest(500);
    assert.equal(first.saveBest(200), 500);
    assert.equal(storage.getItem(BEST), '500');
    assert.equal(first.load().best, 500);
});

test('另一标签页损坏或降低的值不会降低内存中的个人最佳', () => {
    const storage = memoryStorage();
    const store = createStore(() => storage);
    store.saveBest(500);
    storage.setItem(BEST, '{bad');
    assert.equal(store.saveBest(100), 500);
    storage.setItem(BEST, '10');
    assert.equal(store.load().best, 500);
});

test('provider 抛错时仍能在内存中保存纪录和静音偏好', () => {
    const store = createStore(() => { throw new Error('blocked'); });
    assert.deepEqual(store.load(), { best: 0, muted: true });
    assert.equal(store.available, false);
    assert.equal(store.saveBest(150), 150);
    store.saveMuted(false);
    assert.deepEqual(store.load(), { best: 150, muted: false });
    assert.equal(store.saveBest(100), 150);
});

test('getItem 被禁用仍可正常游玩与保存内存偏好', () => {
    const storage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
    const store = createStore(() => storage);
    assert.deepEqual(store.load(), { best: 0, muted: true });
    store.saveBest(300);
    store.saveMuted(false);
    assert.deepEqual(store.load(), { best: 300, muted: false });
    assert.equal(store.available, false);
});

test('写入配额耗尽时保留内存纪录和静音偏好', () => {
    const storage = memoryStorage({ [BEST]: '100', [MUTED]: 'true' });
    storage.setItem = () => { throw new Error('quota'); };
    const store = createStore(() => storage);
    store.load();
    assert.equal(store.saveBest(200), 200);
    store.saveMuted(false);
    assert.equal(store.available, false);
    assert.deepEqual(store.load(), { best: 200, muted: false });
    assert.equal(store.saveBest(10), 200);
});

test('保存静音只接受布尔值，且不会覆盖纪录', () => {
    const storage = memoryStorage({ [BEST]: '300' });
    const store = createStore(() => storage);
    store.saveMuted(false);
    assert.equal(storage.getItem(MUTED), 'false');
    assert.equal(store.load().best, 300);
    for (const value of ['true', 1, null, undefined, {}]) store.saveMuted(value);
    assert.equal(store.load().muted, false);
    store.saveMuted(true);
    assert.equal(storage.getItem(MUTED), 'true');
});

test('缺失浏览器 localStorage 的默认调用也能容错', () => {
    const store = createStore();
    const result = store.load();
    assert.equal(result.best, 0);
    assert.equal(result.muted, true);
    assert.equal(store.saveBest(100), 100);
});

test('load 返回独立快照，外部修改不会污染内存数据', () => {
    const store = createStore(() => { throw new Error('blocked'); });
    const snapshot = store.load();
    snapshot.best = 99999;
    snapshot.muted = false;
    assert.deepEqual(store.load(), { best: 0, muted: true });
});

test('UMD 模块能独立挂载到浏览器 window.BreakoutStorage', () => {
    const source = fs.readFileSync(require.resolve('../storage.js'), 'utf8');
    const storage = memoryStorage();
    const context = vm.createContext({ window: {}, localStorage: storage });
    vm.runInContext(source, context);
    assert.equal(typeof context.window.BreakoutStorage.createStore, 'function');
    const store = context.window.BreakoutStorage.createStore();
    store.saveBest(250);
    assert.equal(storage.getItem(BEST), '250');
});
