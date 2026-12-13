'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const modulePath = path.join(__dirname, '../frontend/games/garden/core.js');
const Garden = fs.existsSync(modulePath) ? require(modulePath) : {};
const NOW = 1800000000000;
const empty = () => ({ version: 1, items: [] });
const plant = (overrides = {}) => ({ type: 'mint', x: 0, y: 0, plantedAt: NOW, waterings: 0, ...overrides });
const serialize = items => JSON.stringify({ version: 1, items });

test('a new garden is furnished, bounded, and saveable', () => {
  assert.equal(typeof Garden.createGarden, 'function');
  const garden = Garden.createGarden(NOW);
  assert.ok(garden.items.length >= 12);
  assert.ok(garden.items.length <= Garden.MAX_ITEMS);
  assert.deepEqual(Garden.parseSave(JSON.stringify(garden), NOW), garden);
  assert.equal(new Set(garden.items.map(item => `${item.x},${item.y}`)).size, garden.items.length);
});

test('timestamp growth survives long absences without decay or runaway stages', () => {
  assert.equal(typeof Garden.growthStage, 'function');
  assert.equal(Garden.growthStage(plant(), NOW), 0);
  assert.equal(Garden.growthStage(plant(), NOW + Garden.GROWTH_MS), 1);
  assert.equal(Garden.growthStage(plant(), NOW + Garden.GROWTH_MS * 2000), 2);
  assert.equal(Garden.growthStage(plant(), NOW - 10000), 0);
});

test('watering grows plants immediately, stops at maturity, and ignores furniture', () => {
  assert.equal(typeof Garden.act, 'function');
  const garden = { version: 1, items: [plant(), plant({ type: 'chair', x: 1 })] };
  assert.equal(Garden.act(garden, { mode: 'water', x: 0, y: 0 }, NOW).code, 'watered');
  assert.equal(Garden.growthStage(garden.items[0], NOW), 1);
  assert.equal(Garden.act(garden, { mode: 'water', x: 0, y: 0 }, NOW).code, 'watered');
  assert.equal(Garden.growthStage(garden.items[0], NOW), 2);
  assert.equal(Garden.act(garden, { mode: 'water', x: 0, y: 0 }, NOW).changed, false);
  assert.equal(Garden.act(garden, { mode: 'water', x: 1, y: 0 }, NOW).changed, false);
});

test('placing rejects invalid cells, occupied cells, unknown types, and locked mementos', () => {
  assert.equal(typeof Garden.act, 'function');
  const garden = empty();
  for (const action of [
    { mode: 'place', x: -1, y: 0, itemType: 'mint' },
    { mode: 'place', x: 0, y: 6, itemType: 'mint' },
    { mode: 'place', x: 1.5, y: 0, itemType: 'mint' },
    { mode: 'place', x: 0, y: 0, itemType: '__proto__' },
    { mode: 'place', x: 0, y: 0, itemType: 'lamp' }
  ]) assert.equal(Garden.act(garden, action, NOW).changed, false);
  assert.equal(garden.items.length, 0);
  assert.equal(Garden.act(garden, { mode: 'place', x: 0, y: 0, itemType: 'flower' }, NOW).code, 'placed');
  assert.equal(Garden.act(garden, { mode: 'place', x: 0, y: 0, itemType: 'chair' }, NOW).code, 'occupied');
  assert.equal(garden.items[0].type, 'flower');
});

test('the object cap leaves space and removing an object makes room again', () => {
  assert.equal(typeof Garden.act, 'function');
  const garden = empty();
  for (let i = 0; i < Garden.MAX_ITEMS; i++) {
    assert.equal(Garden.act(garden, { mode: 'place', x: i % 8, y: Math.floor(i / 8), itemType: 'stone' }, NOW).changed, true);
  }
  assert.equal(Garden.act(garden, { mode: 'place', x: 0, y: 5, itemType: 'mint' }, NOW).code, 'full');
  assert.equal(Garden.act(garden, { mode: 'remove', x: 0, y: 0 }, NOW).changed, true);
  assert.equal(Garden.act(garden, { mode: 'place', x: 0, y: 5, itemType: 'mint' }, NOW).changed, true);
});

test('mementos use record existence, including a zero pelican score', () => {
  assert.equal(typeof Garden.getUnlocks, 'function');
  const unlocks = Garden.getUnlocks({ getBest: id => id === 'pelican' ? { value: 0 } : { value: 34 } });
  assert.deepEqual(unlocks, { lamp: true, coast: true });
  const garden = empty();
  assert.equal(Garden.act(garden, { mode: 'place', x: 0, y: 0, itemType: 'lamp' }, NOW, unlocks).changed, true);
  assert.equal(Garden.act(garden, { mode: 'place', x: 1, y: 0, itemType: 'coast' }, NOW, unlocks).changed, true);
  assert.deepEqual(Garden.getUnlocks(null), { lamp: false, coast: false });
  assert.deepEqual(Garden.getUnlocks({ getBest() { throw new Error('blocked'); } }), { lamp: false, coast: false });
});

test('save loading rejects corrupt, oversized, duplicate, or out-of-bounds content', () => {
  assert.equal(typeof Garden.parseSave, 'function');
  const invalid = [
    '{', 'null', '[]', ' '.repeat(20000),
    JSON.stringify({ version: 2, items: [] }),
    serialize([plant({ x: 8 })]), serialize([plant({ y: -1 })]),
    serialize([plant({ type: '<img onerror=alert(1)>' })]),
    serialize([plant({ type: '__proto__' })]),
    serialize([plant({ plantedAt: -1 })]), serialize([plant({ plantedAt: 'yesterday' })]),
    serialize([plant({ waterings: 3 })]), serialize([plant({ waterings: 0.5 })]),
    serialize([plant(), plant()]),
    serialize(Array.from({ length: 41 }, (_, i) => plant({ x: i % 8, y: Math.floor(i / 8) })))
  ];
  for (const raw of invalid) assert.equal(Garden.parseSave(raw, NOW), null, raw.slice(0, 80));
});

test('save loading strips unknown fields and clamps future timestamps after a clock change', () => {
  assert.equal(typeof Garden.parseSave, 'function');
  const raw = JSON.stringify({ version: 1, items: [plant({ plantedAt: NOW + 1000000, injected: 'ignored' })], surprise: '<script>' });
  assert.deepEqual(Garden.parseSave(raw, NOW), { version: 1, items: [plant()] });
});

test('a valid empty garden stays empty after reload', () => {
  assert.equal(typeof Garden.openGarden, 'function');
  const storage = { getItem: () => JSON.stringify(empty()), setItem() {} };
  const session = Garden.openGarden({ storage, now: NOW });
  assert.deepEqual(session.state, empty());
  assert.equal(session.status, 'saved');
});

test('storage failure preserves playable state and reports memory-only mode', () => {
  assert.equal(typeof Garden.openGarden, 'function');
  const session = Garden.openGarden({ storage: { getItem() { throw new Error('denied'); } }, now: NOW });
  assert.equal(session.status, 'memory');
  assert.ok(session.state.items.length > 0);
  assert.equal(Garden.act(session.state, { mode: 'remove', x: session.state.items[0].x, y: session.state.items[0].y }, NOW).changed, true);
  assert.equal(session.save(session.state), false);
});

test('quota failure is detected on save and no unrelated storage key is touched', () => {
  assert.equal(typeof Garden.openGarden, 'function');
  const touched = [];
  const session = Garden.openGarden({ storage: { getItem(key) { touched.push(key); return null; }, setItem(key) { touched.push(key); throw new Error('quota'); } }, now: NOW });
  assert.equal(session.save(session.state), false);
  assert.equal(session.status, 'memory');
  assert.ok(touched.every(key => key === 'ltto.garden.v1'));
});

test('corrupted save starts a safe default garden with a recovery notice', () => {
  assert.equal(typeof Garden.openGarden, 'function');
  const session = Garden.openGarden({ storage: { getItem: () => '{bad', setItem() {} }, now: NOW });
  assert.equal(session.status, 'recovered');
  assert.deepEqual(session.state, Garden.createGarden(NOW));
});

function sharedStorage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    clear: () => values.clear()
  };
}

test('two stale sessions preserve alternating placement, removal, and watering without storage events', () => {
  const storage = sharedStorage();
  const first = Garden.openGarden({ storage, now: NOW });
  first.save(first.state);
  const second = Garden.openGarden({ storage, now: NOW });
  assert.equal(typeof first.act, 'function');
  assert.equal(first.act({ mode: 'place', x: 2, y: 0, itemType: 'flower' }, NOW).code, 'placed');
  assert.equal(second.act({ mode: 'place', x: 4, y: 0, itemType: 'chair' }, NOW).code, 'placed');
  assert.equal(second.state.items.find(item => item.x === 2 && item.y === 0).type, 'flower');
  assert.equal(first.act({ mode: 'remove', x: 4, y: 0 }, NOW).code, 'removed');
  assert.equal(second.act({ mode: 'water', x: 2, y: 0 }, NOW).code, 'watered');
  assert.equal(second.state.items.find(item => item.x === 2 && item.y === 0).waterings, 1);
  assert.equal(second.state.items.some(item => item.x === 4 && item.y === 0), false);
  assert.deepEqual(first.refresh(NOW), second.state);
});

test('reset in one session is observed before the other session changes its stale garden', () => {
  const storage = sharedStorage();
  const first = Garden.openGarden({ storage, now: NOW });
  first.save(first.state);
  const second = Garden.openGarden({ storage, now: NOW });
  assert.equal(typeof first.reset, 'function');
  first.act({ mode: 'place', x: 2, y: 0, itemType: 'flower' }, NOW);
  second.act({ mode: 'place', x: 4, y: 0, itemType: 'chair' }, NOW);
  assert.deepEqual(first.reset(NOW), Garden.createGarden(NOW));
  second.act({ mode: 'place', x: 4, y: 0, itemType: 'mint' }, NOW);
  assert.equal(second.state.items.some(item => item.x === 2 && item.y === 0), false);
  assert.equal(second.state.items.find(item => item.x === 4 && item.y === 0).type, 'mint');
  assert.deepEqual(first.refresh(NOW), second.state);
});

test('refresh follows storage clear without writing and later edits start from the initial layout', () => {
  const storage = sharedStorage();
  const session = Garden.openGarden({ storage, now: NOW });
  assert.equal(typeof session.refresh, 'function');
  session.act({ mode: 'place', x: 2, y: 0, itemType: 'flower' }, NOW);
  storage.clear();
  assert.deepEqual(session.refresh(NOW), Garden.createGarden(NOW));
  assert.equal(session.notice, 'cleared');
  assert.equal(storage.getItem(Garden.STORAGE_KEY), null);
  session.act({ mode: 'place', x: 4, y: 0, itemType: 'chair' }, NOW);
  assert.equal(session.state.items.some(item => item.x === 2 && item.y === 0), false);
  assert.ok(Garden.parseSave(storage.getItem(Garden.STORAGE_KEY), NOW));
});

test('invalid external updates retain the last valid layout and are reported until repaired', () => {
  const storage = sharedStorage();
  const session = Garden.openGarden({ storage, now: NOW });
  assert.equal(typeof session.refresh, 'function');
  session.act({ mode: 'place', x: 2, y: 0, itemType: 'flower' }, NOW);
  const valid = JSON.parse(JSON.stringify(session.state));
  storage.setItem(Garden.STORAGE_KEY, '{malformed');
  assert.deepEqual(session.refresh(NOW), valid);
  assert.equal(session.status, 'invalid');
  assert.equal(session.notice, 'invalid');
  assert.equal(storage.getItem(Garden.STORAGE_KEY), '{malformed');
  session.act({ mode: 'place', x: 4, y: 0, itemType: 'chair' }, NOW);
  assert.equal(session.state.items.find(item => item.x === 2 && item.y === 0).type, 'flower');
  assert.ok(Garden.parseSave(storage.getItem(Garden.STORAGE_KEY), NOW));
  session.refresh(NOW);
  assert.equal(session.status, 'saved');
  assert.equal(session.notice, '');
});

test('refresh cannot overwrite in-memory play after quota or read access fails', () => {
  let blocked = false;
  const storage = {
    getItem() { if (blocked) throw new Error('denied'); return JSON.stringify(Garden.createGarden(NOW)); },
    setItem() { throw new Error('quota'); }
  };
  const session = Garden.openGarden({ storage, now: NOW });
  assert.equal(typeof session.refresh, 'function');
  session.act({ mode: 'place', x: 2, y: 0, itemType: 'flower' }, NOW);
  assert.equal(session.status, 'memory');
  blocked = true;
  session.refresh(NOW);
  session.act({ mode: 'place', x: 4, y: 0, itemType: 'chair' }, NOW);
  assert.equal(session.state.items.find(item => item.x === 2 && item.y === 0).type, 'flower');
  assert.equal(session.state.items.find(item => item.x === 4 && item.y === 0).type, 'chair');
});
