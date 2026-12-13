const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const corePath = path.join(__dirname, '../frontend/games/sand/core.js');
function core() {
  assert.ok(fs.existsSync(corePath), 'sand simulation core must exist');
  return require(corePath);
}
function count(world, material) {
  return world.cells.reduce((total, cell) => total + Number(cell === material), 0);
}

test('sand falls without creating or losing material', () => {
  const { createWorld, MATERIAL: M } = core();
  const world = createWorld(12, 12);
  world.paint(6, 1, M.SAND, 2);
  const original = count(world, M.SAND);
  for (let i = 0; i < 30; i++) world.step();
  assert.equal(count(world, M.SAND), original);
  assert.equal(world.get(6, 11), M.SAND);
  assert.equal(world.get(6, 1), M.EMPTY);
});

test('an unbroken stone floor blocks falling sand and water', () => {
  const { createWorld, MATERIAL: M } = core();
  const world = createWorld(16, 16);
  for (let x = 0; x < world.width; x++) world.put(x, 8, M.WALL);
  world.paint(4, 1, M.SAND, 2);
  world.paint(11, 1, M.WATER, 2);
  for (let i = 0; i < 50; i++) world.step();
  assert.equal(count(world, M.WALL), 16);
  for (let y = 9; y < 16; y++) for (let x = 0; x < 16; x++) assert.equal(world.get(x, y), M.EMPTY);
});

test('sand sinks through water while conserving both materials', () => {
  const { createWorld, MATERIAL: M } = core();
  const world = createWorld(8, 8);
  for (let x = 0; x < 8; x++) world.put(x, 4, M.WALL);
  world.put(2, 3, M.WALL);
  world.put(4, 3, M.WALL);
  world.put(3, 2, M.SAND);
  world.put(3, 3, M.WATER);
  world.step();
  assert.equal(count(world, M.SAND), 1);
  assert.equal(count(world, M.WATER), 1);
  assert.equal(world.get(3, 3), M.SAND);
  assert.equal(world.get(3, 2), M.WATER);
});

test('water extinguishes adjacent fire and survives', () => {
  const { createWorld, MATERIAL: M } = core();
  const world = createWorld(10, 10);
  world.put(4, 8, M.FIRE);
  world.put(5, 8, M.WATER);
  world.step();
  assert.equal(count(world, M.FIRE), 0);
  assert.equal(count(world, M.WATER), 1);
});

test('a seed watered on a ledge grows a finite plant', () => {
  const { createWorld, MATERIAL: M } = core();
  const world = createWorld(16, 16);
  for (let x = 0; x < world.width; x++) world.put(x, 14, M.WALL);
  world.put(7, 13, M.SEED);
  world.put(8, 13, M.WATER);
  for (let i = 0; i < 40; i++) world.step();
  assert.ok(count(world, M.PLANT) >= 3);
  assert.ok(count(world, M.PLANT) <= 12);
  assert.equal(count(world, M.SEED), 0);
  assert.equal(world.step(), false, 'grown plant must eventually settle');
});

test('fire burns out without an endless animation', () => {
  const { createWorld, MATERIAL: M } = core();
  const world = createWorld(12, 12);
  world.paint(6, 6, M.FIRE, 2);
  for (let i = 0; i < 100; i++) world.step();
  assert.equal(count(world, M.FIRE), 0);
  assert.equal(world.step(), false);
});

test('out-of-range input cannot wrap rows, grow arrays, or corrupt the grid', () => {
  const { createWorld, MATERIAL: M } = core();
  const world = createWorld(10, 10);
  for (const [x, y] of [[-1, 2], [10, 2], [3, -1], [3, 10], [NaN, 1], [Infinity, 1]]) {
    assert.equal(world.put(x, y, M.SAND), false);
  }
  world.paint(0, 0, M.WALL, 4);
  assert.equal(world.get(9, 0), M.EMPTY);
  assert.equal(world.get(9, 1), M.EMPTY);
  assert.equal(world.cells.length, 100);
  assert.ok(world.cells instanceof Uint8Array);
  assert.throws(() => createWorld(161, 100), RangeError);
  assert.throws(() => createWorld(160, 101), RangeError);
  assert.throws(() => createWorld(0, 10), RangeError);
});

test('water fills a basin then reaches a stable state', () => {
  const { createWorld, MATERIAL: M } = core();
  const world = createWorld(30, 20);
  world.paint(15, 2, M.WATER, 4);
  const original = count(world, M.WATER);
  let settled = false;
  for (let i = 0; i < 500; i++) if (!world.step()) { settled = true; break; }
  assert.ok(settled, 'water must allow the frame loop to sleep');
  assert.equal(count(world, M.WATER), original);
  assert.equal(world.step(), false);
});

test('eraser and clear remove material, and each sample remains bounded', () => {
  const { createWorld, MATERIAL: M } = core();
  const world = createWorld();
  for (const name of ['oasis', 'hourglass', 'rain']) {
    world.loadScene(name);
    assert.ok(count(world, M.WALL) > 0);
    assert.equal(world.cells.length, world.width * world.height);
    for (let i = 0; i < 400; i++) world.step();
    assert.ok(world.cells.every(value => value >= M.EMPTY && value <= M.PLANT));
    assert.equal(world.step(), false, `${name} must settle`);
  }
  world.clear();
  world.paint(12, 12, M.SAND, 2);
  world.paint(12, 12, M.EMPTY, 2);
  assert.equal(count(world, M.SAND), 0);
  assert.equal(world.step(), false);
});

test('frame clock limits updates, drops background time, and sleeps when settled', () => {
  const { createFrameClock } = core();
  assert.equal(typeof createFrameClock, 'function', 'simulation needs a bounded frame clock');
  const clock = createFrameClock(30);
  clock.wake();
  assert.equal(clock.due(0), true);
  assert.equal(clock.due(16), false);
  assert.equal(clock.due(34), true);
  assert.equal(clock.due(50), false);
  clock.sleep();
  assert.equal(clock.due(5000), false);
  clock.wake();
  assert.equal(clock.due(9000), true);
  assert.equal(clock.due(9001), false, 'returning must not catch up missed frames');
  clock.sleep();
  assert.equal(clock.awake, false);
});
