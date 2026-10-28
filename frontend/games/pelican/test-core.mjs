import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// Works without imposing a package.json on this buildless project.
const source = await readFile(new URL('./game-core.js', import.meta.url), 'utf8');
const { RideGame, LANES, FINISH_DISTANCE } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const tests = [];
const test = (name, run) => tests.push({ name, run });
const makeGame = () => new RideGame({ random: () => 0.5 });
const tick = (game, seconds) => {
  for (let left = seconds; left > 1e-9; left -= 0.02) game.step(Math.min(left, 0.02));
};
const atPlayer = (game, kind, offset = 0) => {
  game.entities.push({ id: 1000 + game.entities.length, kind, lane: 1, x: offset, z: 3.8, active: true });
};

test('ready state rejects gameplay inputs; lane bounds and interpolation are respected', () => {
  const game = makeGame();
  assert.equal(game.phase, 'ready');
  assert.equal(game.move(-1), false);
  assert.equal(game.jump(), false);
  assert.deepEqual(game.step(0.02), []);
  game.start();
  for (let index = 0; index < 10; index++) game.move(-1);
  assert.equal(game.laneIndex, 0);
  tick(game, 1);
  assert.ok(Math.abs(game.x - LANES[0]) < 0.001);
  for (let index = 0; index < 10; index++) game.move(1);
  assert.equal(game.laneIndex, 2);
  tick(game, 1);
  assert.ok(Math.abs(game.x - LANES[2]) < 0.001);
});

test('pause freezes all simulation values; resume continues the same ride', () => {
  const game = makeGame();
  game.start();
  game.jump();
  tick(game, 0.2);
  assert.equal(game.pause(), true);
  const snapshot = JSON.stringify(game);
  tick(game, 2);
  game.move(1);
  game.jump();
  assert.equal(JSON.stringify(game), snapshot);
  assert.equal(game.resume(), true);
  game.step(0.02);
  assert.ok(game.elapsed > 0.2);
});

test('fish are collected once and emit matching callback/returned events', () => {
  const callbacks = [];
  const game = new RideGame({ random: () => 0.5, onEvent: event => callbacks.push(event) });
  game.start();
  atPlayer(game, 'fish');
  const events = game.step(0.05);
  assert.equal(game.fish, 1);
  assert.equal(events[0].type, 'fish');
  assert.equal(events[0], callbacks[1]);
  game.step(0.05);
  assert.equal(game.fish, 1);
  assert.equal(game.entities.length, 0);
});

test('collisions consume one heart; invulnerability prevents stacked damage', () => {
  const game = makeGame();
  game.start();
  atPlayer(game, 'cone');
  atPlayer(game, 'crate');
  const events = game.step(0.05);
  assert.equal(game.lives, 2);
  assert.equal(events.filter(event => event.type === 'hit').length, 1);
  atPlayer(game, 'cone');
  game.step(0.05);
  assert.equal(game.lives, 2);
  tick(game, 1.6);
  atPlayer(game, 'crate');
  game.step(0.05);
  assert.equal(game.lives, 1);
  tick(game, 1.6);
  atPlayer(game, 'cone');
  assert.deepEqual(game.step(0.05).map(event => event.type), ['hit', 'over']);
  assert.equal(game.phase, 'over');
  const stoppedDistance = game.distance;
  tick(game, 1);
  assert.equal(game.distance, stoppedDistance);
});

test('jump lasts one second, clears low cones and still collects fish', () => {
  const game = makeGame();
  game.start();
  assert.equal(game.jump(), true);
  assert.equal(game.jump(), false);
  tick(game, 0.5);
  assert.ok(Math.abs(game.y - 2) < 0.001);
  atPlayer(game, 'cone');
  atPlayer(game, 'fish');
  game.step(0.02);
  assert.equal(game.lives, 3);
  assert.equal(game.fish, 1);
  tick(game, 0.5);
  assert.equal(game.y, 0);
  assert.equal(game.jump(), true);
});

test('nearby obstacles in a different lane are avoided', () => {
  const game = makeGame();
  game.start();
  atPlayer(game, 'cone', 2.4);
  game.step(0.05);
  assert.equal(game.lives, 3);
});

test('initial three seconds are safe; generated rows leave a clear lane and stay spaced', () => {
  let state = 12345;
  const game = new RideGame({ random: () => ((state = (state * 16807) % 2147483647) - 1) / 2147483646 });
  game.start();
  tick(game, 2.98);
  assert.equal(game.entities.length, 0);
  game.step(0.02);
  assert.ok(game.entities.length >= 4);
  const rows = [];
  let maximumId = 0;
  for (let step = 0; step < 2800; step++) {
    game.invulnerable = 10;
    game.step(0.02);
    const freshObstacles = game.entities.filter(entity => entity.id > maximumId && entity.kind !== 'fish');
    if (freshObstacles.length) {
      assert.ok(freshObstacles.length <= 2);
      assert.equal(new Set(freshObstacles.map(entity => entity.lane)).size, freshObstacles.length);
      if (rows.length) assert.ok(game.distance - rows.at(-1) >= 14);
      rows.push(game.distance);
    }
    maximumId = Math.max(maximumId, ...game.entities.map(entity => entity.id));
  }
  assert.ok(rows.length > 15);
});

test('high stacked crates cannot be jumped; a lane change is required', () => {
  const game = makeGame(); game.start(); game.jump(); tick(game, .5);
  atPlayer(game, 'crate'); game.step(.02);
  assert.equal(game.lives, 2);
});

test('risk fish require a jump and reward three fish, ordinary fish reward one', () => {
  for (const jumping of [false, true]) {
    const game = makeGame(); game.start();
    if (jumping) { game.jump(); tick(game, .5); }
    game.entities.push({id:999,kind:'fish',lane:1,x:0,z:3.8,active:true,risk:true,reward:3});
    game.step(.02); assert.equal(game.fish, jumping ? 3 : 0);
  }
});

test('challenge continues beyond 1200m and accelerates smoothly to a finite cap', () => {
  const game = new RideGame({mode:'challenge',random:()=>.5}); game.start();
  game.distance = 1199.99; game.step(.05);
  assert.equal(game.phase,'playing'); assert.ok(game.distance > 1200);
  game.distance = 100000;
  for (let i=0;i<1000;i++) { const old=game.speed; game.invulnerable=5; game.step(.02); assert.ok(game.speed-old<=.012001); }
  assert.ok(game.speed<=28); assert.ok(game.speed>22);
});

test('long challenge reuses bounded entity objects and leaves a route with reaction time', () => {
  let seed=9; const game=new RideGame({mode:'challenge',random:()=>((seed=seed*16807%2147483647)-1)/2147483646});
  game.start(); const seen=new Set(); let maxId=0, lastRow=-100, lastSafe=1, rows=0;
  for(let i=0;i<60000;i++) {
    game.invulnerable=5; game.step(.02);
    for(const entity of game.entities) seen.add(entity);
    assert.ok(game.entities.length<=64);
    const fresh=game.entities.filter(e=>e.id>maxId);
    if(fresh.length) {
      const obstacles=fresh.filter(e=>e.kind!=='fish');
      const lane=fresh.find(e=>e.kind==='fish'&&!e.risk).lane;
      assert.ok(!obstacles.some(e=>e.lane===lane));
      assert.ok(Math.abs(lane-lastSafe)<=1);
      assert.ok((game.distance-lastRow)/28>=1.65);
      for(const e of fresh.filter(e=>e.risk)) assert.ok(obstacles.some(o=>o.kind==='cone'&&o.lane===e.lane&&o.z===e.z));
      lastRow=game.distance;lastSafe=lane;rows++;
    }
    for(const e of game.entities) maxId=Math.max(maxId,e.id);
  }
  assert.ok(rows>500); assert.ok(seen.size<=64,`allocated ${seen.size} entities`);
});

test('finish emits victory once and freezes the completed ride', () => {
  const game = makeGame();
  game.start();
  game.distance = FINISH_DISTANCE - 0.1;
  assert.deepEqual(game.step(0.05).map(event => event.type), ['win']);
  assert.equal(game.phase, 'won');
  assert.equal(game.distance, FINISH_DISTANCE);
  assert.deepEqual(game.step(0.05), []);
  assert.equal(game.jump(), false);
});

test('restart clears score, hearts, motion and entities', () => {
  const game = makeGame();
  game.start();
  atPlayer(game, 'fish');
  atPlayer(game, 'cone');
  game.step(0.05);
  game.move(1);
  game.jump();
  game.pause();
  game.start();
  assert.equal(game.phase, 'playing');
  assert.equal(game.fish, 0);
  assert.equal(game.lives, 3);
  assert.equal(game.distance, 0);
  assert.equal(game.speed, 12);
  assert.equal(game.laneIndex, 1);
  assert.equal(game.x, 0);
  assert.equal(game.y, 0);
  assert.equal(game.elapsed, 0);
  assert.equal(game.invulnerable, 0);
  assert.deepEqual(game.entities, []);
});

test('return to route picker removes the ended ride and rejects inputs', () => {
  const game=makeGame();game.start();tick(game,4);game.move(1);game.jump();tick(game,.2);
  assert.ok(game.entities.length>0);game.prepare();
  assert.equal(game.phase,'ready');assert.equal(game.entities.length,0);
  assert.equal(game.x,0);assert.equal(game.y,0);assert.equal(game.distance,0);assert.equal(game.move(1),false);
});

test('invalid time steps cannot corrupt state; long frames are bounded', () => {
  const game = makeGame();
  game.start();
  for (const invalid of [NaN, Infinity, -1, 0]) assert.deepEqual(game.step(invalid), []);
  assert.equal(game.distance, 0);
  game.step(5);
  assert.ok(game.distance <= 0.6 + Number.EPSILON);
  assert.equal(game.elapsed, 0.05);
});

let failures = 0;
for (const { name, run } of tests) {
  try {
    run();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures++;
    console.error(`FAIL ${name}\n${error.stack}`);
  }
}
if (failures) process.exitCode = 1;
else console.log(`All ${tests.length} game-core tests passed.`);
