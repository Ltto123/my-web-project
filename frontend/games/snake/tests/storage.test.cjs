'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { SnakeStore } = require('../storage.js');

function memory() {
  const data = new Map();
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
}

test('records are separated by mode and speed and only improve', () => {
  const storage = memory();
  const store = new SnakeStore(storage);
  assert.equal(store.best('classic', 'slow'), 0);
  assert.equal(store.record('classic', 'slow', 12), 12);
  assert.equal(store.record('classic', 'slow', 8), 12);
  assert.equal(store.record('wrap', 'slow', 8), 8);
  assert.equal(store.best('classic', 'fast'), 0);
  assert.equal(new SnakeStore(storage).best('classic', 'slow'), 12);
  assert.ok([...storage.data.keys()].every(key => key.startsWith('ltto.arcade.snake.')));
});

test('broken, oversized and invalid records cannot break play', () => {
  const storage = memory();
  storage.setItem('ltto.arcade.snake.best.v1', '{bad');
  const recovered = new SnakeStore(storage);
  assert.equal(recovered.best('classic', 'normal'), 0);
  assert.equal(recovered.available, true, '损坏内容不代表浏览器禁止存储');
  storage.setItem('ltto.arcade.snake.best.v1', JSON.stringify({ 'classic.normal': 1e50, 'wrap.fast': -2, 'wrap.slow': '4' }));
  const store = new SnakeStore(storage);
  assert.equal(store.best('classic', 'normal'), 0);
  assert.equal(store.best('wrap', 'fast'), 0);
  assert.equal(store.best('wrap', 'slow'), 0);
  assert.equal(store.record('wrap', 'slow', NaN), 0);
  assert.equal(store.record('__proto__', 'normal', 10), 0);
  storage.setItem('ltto.arcade.snake.game.v1', 'x'.repeat(20000));
  assert.equal(store.readGame(), null);
});

test('unavailable storage retains records in memory and signals limited persistence', () => {
  const broken = { getItem() { throw Error('blocked'); }, setItem() { throw Error('quota'); }, removeItem() { throw Error('blocked'); } };
  const store = new SnakeStore(broken);
  assert.equal(store.record('wrap', 'fast', 9), 9);
  assert.equal(store.best('wrap', 'fast'), 9);
  assert.equal(store.available, false);
  assert.doesNotThrow(() => store.saveGame({ v: 1 }));
  assert.doesNotThrow(() => store.clearGame());
});

test('game save, read and removal tolerate malformed data', () => {
  const storage = memory();
  const store = new SnakeStore(storage);
  store.saveGame({ v: 1, body: [1, 2, 3] });
  assert.deepEqual(store.readGame(), { v: 1, body: [1, 2, 3] });
  store.clearGame();
  assert.equal(store.readGame(), null);
  storage.setItem('ltto.arcade.snake.game.v1', 'null');
  assert.equal(store.readGame(), null);
});

test('preferences accept only known values', () => {
  const storage = memory();
  const store = new SnakeStore(storage);
  assert.deepEqual(store.preferences(), { mode: 'classic', speed: 'normal', swipe: true });
  store.setPreferences({ mode: 'wrap', speed: 'fast', swipe: false });
  assert.deepEqual(new SnakeStore(storage).preferences(), { mode: 'wrap', speed: 'fast', swipe: false });
  store.setPreferences({ mode: '<script>', speed: 'infinity', swipe: 'no' });
  assert.deepEqual(store.preferences(), { mode: 'classic', speed: 'normal', swipe: true });
});
