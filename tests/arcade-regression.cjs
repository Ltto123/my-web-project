const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(__dirname, '../frontend/arcade.js');

test('arcade storage module exists', () => assert.ok(fs.existsSync(file), 'shared arcade storage is not implemented'));
if (fs.existsSync(file)) {
  const { createArcade, STORAGE_KEY } = require(file);
  const memory = () => {
    const values = new Map();
    return { get length() { return values.size; }, key: i => [...values.keys()][i] ?? null, getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v), removeItem: k => values.delete(k) };
  };
  test('best results are compared only within the same game and mode', () => {
    const storage = memory();
    const mines = createArcade({ storage, gameId: 'minesweeper', now: () => 100 });
    assert.equal(mines.recordBest({ value: 40, label: '40 秒', mode: 'easy', higherIsBetter: false }), true);
    assert.equal(mines.recordBest({ value: 50, label: '50 秒', mode: 'easy', higherIsBetter: false }), false);
    mines.recordBest({ value: 30, label: '30 秒', mode: 'easy', higherIsBetter: false });
    mines.recordBest({ value: 200, label: '200 秒', mode: 'hard', higherIsBetter: false });
    const snake = createArcade({ storage, gameId: 'snake', now: () => 101 });
    snake.recordBest({ value: 12, label: '12 分', mode: 'classic' });
    snake.recordBest({ value: 8, label: '8 分', mode: 'classic' });
    assert.equal(snake.getBest('minesweeper', 'easy').value, 30);
    assert.equal(snake.getBest('minesweeper', 'hard').value, 200);
    assert.equal(snake.getBest('snake', 'classic').value, 12);
  });
  test('recent games are unique and return most recent first', () => {
    const storage = memory();
    createArcade({ storage, gameId: 'snake', now: () => 1 }).markPlayed();
    createArcade({ storage, gameId: '2048', now: () => 2 }).markPlayed();
    const api = createArcade({ storage, gameId: 'snake', now: () => 3 });
    api.markPlayed();
    assert.deepEqual(api.getRecent().map(x => x.id), ['snake', '2048']);
  });
  test('leisure visits coexist with the six games without altering earned records', () => {
    const storage = memory();
    const mines = createArcade({ storage, gameId: 'minesweeper', now: () => 10 });
    mines.markPlayed();
    mines.recordBest({ value: 24, mode: 'easy', higherIsBetter: false });
    for (const [n, id] of ['garden', 'sand', 'sound', 'tree'].entries()) {
      const visit = createArcade({ storage, gameId: id, now: () => 20 + n });
      visit.markPlayed();
      visit.markPlayed();
    }
    assert.deepEqual(mines.getRecent().map(x => x.id), ['tree', 'sound', 'sand', 'garden', 'minesweeper']);
    assert.equal(mines.getBest('minesweeper', 'easy').value, 24);
    assert.equal(mines.getBest('garden'), null);
    assert.equal(mines.getBest('tree'), null);
    assert.equal(storage.length, 6);
  });
  test('unavailable storage still supports records in memory', () => {
    const storage = { getItem() { throw Error('blocked'); }, setItem() { throw Error('full'); } };
    const api = createArcade({ storage, gameId: 'stack' });
    api.markPlayed();
    assert.equal(api.recordBest({ value: 15, label: '15 层' }), true);
    assert.equal(api.getBest('stack').value, 15);
  });
  test('malformed, oversized and hostile saved data is ignored', () => {
    for (const raw of ['{bad', 'x'.repeat(40000), JSON.stringify({ version: 1, recent: [{ id: '__proto__', at: 1 }], records: [{ id: 'snake', mode: 'classic', value: '999', label: 'fake' }] })]) {
      const storage = memory();
      storage.setItem(STORAGE_KEY + '.best.snake.default.h.999', raw);
      storage.setItem(STORAGE_KEY + '.recent.snake', 'not-a-date');
      const api = createArcade({ storage, gameId: 'snake' });
      assert.deepEqual(api.getRecent(), []);
      assert.equal(api.getBest('snake'), null);
      assert.equal(api.recordBest({ value: Infinity, label: 'bad' }), false);
      assert.equal(api.recordBest({ value: -1, label: 'bad' }), false);
      assert.equal(api.recordBest({ value: 1, mode: '__proto__', label: 'bad' }), false);
      assert.equal(api.recordBest({ value: 5, label: '5 分' }), true);
    }
  });
  test('record and recent data returned to a caller cannot mutate saved state', () => {
    const api = createArcade({ storage: memory(), gameId: '2048' });
    api.markPlayed();
    api.recordBest({ value: 100, label: '100 分' });
    api.getBest('2048').value = 999;
    api.getRecent()[0].id = 'snake';
    assert.equal(api.getBest('2048').value, 100);
    assert.equal(api.getRecent()[0].id, '2048');
  });
  test('saved modes are bounded and repeated visits do not grow history', () => {
    const storage = memory();
    const api = createArcade({ storage, gameId: 'snake' });
    for (let n = 0; n < 500; n++) {
      api.markPlayed();
      api.recordBest({ value: n, label: String(n), mode: `mode${n}` });
    }
    assert.equal(api.getRecent().length, 1);
    assert.ok(storage.length <= 17);
    let bytes = 0;
    for (let n = 0; n < storage.length; n++) bytes += storage.getItem(storage.key(n)).length;
    assert.ok(bytes < 32768);
  });
  test('interleaved tabs preserve different games and the better same-mode score', () => {
    const storage = memory();
    const first = createArcade({ storage, gameId: 'snake', now: () => 1 });
    const second = createArcade({ storage, gameId: 'stack', now: () => 2 });
    const third = createArcade({ storage, gameId: 'snake', now: () => 3 });
    const set = storage.setItem;
    let interrupt = () => second.recordBest({ value: 20, label: '20 层' });
    storage.setItem = (key, value) => {
      if (interrupt) { const fn = interrupt; interrupt = null; fn(); }
      set(key, value);
    };
    first.recordBest({ value: 10, label: '10 分' });
    assert.equal(first.getBest('stack').value, 20);
    interrupt = () => third.recordBest({ value: 30, label: '30 分' });
    first.recordBest({ value: 15, label: '15 分' });
    assert.equal(first.getBest('snake').value, 30);
    assert.equal(first.getBest('stack').value, 20);
    interrupt = () => second.recordBest({ value: 25, label: '25 层' });
    first.markPlayed();
    assert.equal(first.getBest('stack').value, 25);
  });
  test('many improvements retain only the best immutable record', () => {
    const storage = memory();
    const api = createArcade({ storage, gameId: '2048' });
    for (let value = 0; value < 100; value++) api.recordBest({ value, label: String(value) });
    assert.equal(api.getBest().value, 99);
    assert.equal(storage.length, 1);
  });
  test('concurrent key-order changes cannot delete the winning record', () => {
    const storage = memory();
    const snake = createArcade({ storage, gameId: 'snake' });
    const stack = createArcade({ storage, gameId: 'stack' });
    snake.recordBest({ value: 10, label: '10 分' });
    stack.recordBest({ value: 20, label: '20 层' });
    const originalKey = storage.key;
    const snakeKey = Array.from({ length: storage.length }, (_, n) => originalKey(n)).find(key => key.includes('.snake.'));
    let repeated = true;
    storage.key = n => repeated ? snakeKey : originalKey(n);
    snake.getRecent();
    repeated = false;
    assert.equal(snake.getBest('snake').value, 10);
    assert.equal(snake.getBest('stack').value, 20);
  });
}
