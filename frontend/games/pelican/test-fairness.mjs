import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// 独立于渲染器的确定性路线验证；无需安装依赖或运行服务器。
const source = await readFile(new URL('./game-core.js', import.meta.url), 'utf8');
const { RideGame } = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

const SEEDS = 100;
const DT = 0.02;
const DURATION = 5 * 60;
let minimumDistance = Infinity;
let maximumEntities = 0;

for (let initial = 1; initial <= SEEDS; initial++) {
  let seed = initial;
  const game = new RideGame({
    mode: 'challenge',
    random: () => ((seed = seed * 16807 % 2147483647) - 1) / 2147483646,
  });
  game.start();

  for (let frame = 0; frame < DURATION / DT; frame++) {
    // 只观察前方普通鱼线；不借助无敌状态、内部安全车道或跳跃绕过障碍。
    let nearestFish = null;
    for (const entity of game.entities) {
      if (entity.kind !== 'fish' || entity.risk || entity.z >= 4) continue;
      if (!nearestFish || entity.z > nearestFish.z) nearestFish = entity;
    }
    if (nearestFish && nearestFish.z > -25 && game.laneIndex !== nearestFish.lane) {
      game.move(Math.sign(nearestFish.lane - game.laneIndex));
    }
    game.step(DT);
    maximumEntities = Math.max(maximumEntities, game.entities.length);
    assert.equal(game.phase, 'playing', `seed ${initial}: ended at ${game.distance.toFixed(2)} m`);
    assert.equal(game.lives, 3, `seed ${initial}: safe fish trail lost a heart at ${game.distance.toFixed(2)} m`);
    assert.ok(game.speed <= 28, `seed ${initial}: exceeded speed cap`);
    assert.ok(game.entities.length <= 64, `seed ${initial}: exceeded entity cap`);
  }
  assert.ok(game.distance > 1200, `seed ${initial}: challenge stopped at easy-mode finish`);
  minimumDistance = Math.min(minimumDistance, game.distance);
}

console.log(`PASS ${SEEDS} seeds × ${DURATION} seconds: safe fish-trail follower retains all 3 hearts`);
console.log(`Minimum distance: ${Math.floor(minimumDistance)} m; maximum active entities: ${maximumEntities}`);
