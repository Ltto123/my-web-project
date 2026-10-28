export const LANES = Object.freeze([-2.4, 0, 2.4]);
export const FINISH_DISTANCE = 1200;
export const MAX_ENTITIES = 64;

const PLAYER_Z = 4;
const GRAVITY = 16;
const JUMP_VELOCITY = 8;

/** Deterministic game rules. Rendering, audio and input live outside this class. */
export class RideGame {
  constructor({ random = Math.random, onEvent = () => {}, mode = 'easy' } = {}) {
    this.random = random;
    this.onEvent = onEvent;
    this.mode = mode === 'challenge' ? 'challenge' : 'easy';
    this.entities = [];
    this._pool = Array.from({length: MAX_ENTITIES}, () => ({active:false}));
    this._events = [];
    this._nextId = 1;
    this._stepEvents = null;
    this._reset();
    this.phase = 'ready';
  }

  _reset() {
    this.distance = 0;
    this.fish = 0;
    this.lives = 3;
    this.speed = this.mode === 'challenge' ? 14 : 12;
    this.laneIndex = 1;
    this.x = 0;
    this.y = 0;
    this.entities.length = 0;
    for (const entity of this._pool) entity.active = false;
    this.elapsed = 0;
    this.invulnerable = 0;
    this._velocityY = 0;
    this._nextSpawnAt = 0;
    this._safeLane = 1;
  }

  _emit(type, detail = {}) {
    const event = { type, distance: this.distance, fish: this.fish, lives: this.lives, ...detail };
    if (this._stepEvents) this._stepEvents.push(event);
    this.onEvent(event);
    return event;
  }

  start(mode = this.mode) {
    this.mode = mode === 'challenge' ? 'challenge' : 'easy';
    this._reset();
    this.phase = 'playing';
    return this._emit('start');
  }

  prepare() {
    this._reset();
    this.phase = 'ready';
  }

  pause() {
    if (this.phase !== 'playing') return false;
    this.phase = 'paused';
    this._emit('pause');
    return true;
  }

  resume() {
    if (this.phase !== 'paused') return false;
    this.phase = 'playing';
    this._emit('resume');
    return true;
  }

  move(direction) {
    if (this.phase !== 'playing' || !Number.isFinite(direction) || direction === 0) return false;
    const nextLane = Math.max(0, Math.min(LANES.length - 1, this.laneIndex + Math.sign(direction)));
    if (nextLane === this.laneIndex) return false;
    this.laneIndex = nextLane;
    return true;
  }

  jump() {
    if (this.phase !== 'playing' || this.y > 0 || this._velocityY > 0) return false;
    this._velocityY = JUMP_VELOCITY;
    return true;
  }

  _roll() {
    const value = this.random();
    return Number.isFinite(value) ? Math.max(0, Math.min(0.999999999, value)) : 0.5;
  }

  _addEntity(kind, lane, z, risk = false) {
    const entity = this._pool.find(item => !item.active);
    if (!entity) return;
    Object.assign(entity, { id: this._nextId++, kind, lane, x: LANES[lane], z, active: true, passed: false, risk, reward:risk ? 3 : 1 });
    this.entities.push(entity);
  }

  _spawnRow() {
    // 安全鱼线相邻行最多移动一条车道；按最高速度保留至少 1.65 秒换道时间。
    const safeLane = Math.max(0, Math.min(2, this._safeLane + Math.floor(this._roll() * 3) - 1));
    this._safeLane = safeLane;
    const otherLanes = [0, 1, 2].filter(lane => lane !== safeLane);
    const firstObstacle = Math.floor(this._roll() * otherLanes.length);
    const addObstacle = lane => {
      const kind = this._roll() < 0.55 ? 'cone' : 'crate';
      this._addEntity(kind, lane, -80);
      if (kind === 'cone' && this.distance > 100 && this._roll() < .6) this._addEntity('fish', lane, -80, true);
    };
    addObstacle(otherLanes[firstObstacle]);
    if (this.distance > 140 && this._roll() < (this.mode === 'challenge' ? .7 : .32)) {
      addObstacle(otherLanes[1 - firstObstacle]);
    }
    for (let index = 0; index < 3; index += 1) this._addEntity('fish', safeLane, -80 - index * 3.5);
    this._nextSpawnAt = this.distance + (this.mode === 'challenge' ? 28 : 22) * 1.65 + this._roll() * 4;
  }

  step(dt) {
    if (this.phase !== 'playing' || !Number.isFinite(dt) || dt <= 0) return [];
    const delta = Math.min(dt, 0.05);
    const events = this._events;
    events.length = 0;
    this._stepEvents = events;
    const previousX = this.x;
    const previousY = this.y;

    this.elapsed += delta;
    this.invulnerable = Math.max(0, this.invulnerable - delta);
    if (this.mode === 'challenge') {
      const target = Math.min(28, 14 + 2 * Math.floor(this.distance / 300));
      this.speed = Math.min(target, this.speed + .6 * delta);
    } else this.speed = Math.min(22, 12 + this.distance / FINISH_DISTANCE * 10);
    const travelled = this.mode === 'easy' ? Math.min(this.speed * delta, FINISH_DISTANCE - this.distance) : this.speed * delta;
    this.distance += travelled;
    this.x += (LANES[this.laneIndex] - this.x) * (1 - Math.exp(-10 * delta));

    if (this.y > 0 || this._velocityY > 0) {
      this.y += this._velocityY * delta - 0.5 * GRAVITY * delta * delta;
      this._velocityY -= GRAVITY * delta;
      if (this.y <= 0) {
        this.y = 0;
        this._velocityY = 0;
      }
    }

    for (const entity of this.entities) {
      if (!entity.active) continue;
      const previousZ = entity.z;
      entity.z += travelled;
      if (entity.passed || previousZ > PLAYER_Z || entity.z < PLAYER_Z) continue;
      entity.passed = true;

      // Interpolate at the crossing so frame rate cannot change a close dodge.
      const crossing = travelled > 0 ? Math.max(0, Math.min(1, (PLAYER_Z - previousZ) / travelled)) : 0;
      const crossingX = previousX + (this.x - previousX) * crossing;
      const crossingY = previousY + (this.y - previousY) * crossing;
      if (Math.abs(entity.x - crossingX) >= 0.9) continue;

      if (entity.kind === 'fish') {
        if (entity.risk && crossingY <= .85) continue;
        entity.active = false;
        this.fish += entity.reward || 1;
        this._emit('fish', { id: entity.id, x: entity.x, z: entity.z });
      } else if ((entity.kind === 'crate' || crossingY <= 0.85) && this.invulnerable <= 0) {
        entity.active = false;
        this.lives = Math.max(0, this.lives - 1);
        this.invulnerable = 1.6;
        this._emit('hit', { id: entity.id, kind: entity.kind });
        if (this.lives === 0) {
          this.phase = 'over';
          this._emit('over');
          break;
        }
      }
    }

    // 原地压紧并归还池对象，不在每帧创建数组。
    let count = 0;
    for (const entity of this.entities) {
      if (entity.active && entity.z < 18) this.entities[count++] = entity;
      else entity.active = false;
    }
    this.entities.length = count;
    if (this.phase === 'playing' && this.mode === 'easy' && this.distance >= FINISH_DISTANCE) {
      this.distance = FINISH_DISTANCE;
      this.phase = 'won';
      this._emit('win');
    } else if (this.phase === 'playing' && this.elapsed >= 3 && this.distance >= this._nextSpawnAt) {
      this._spawnRow();
    }
    this._stepEvents = null;
    return events;
  }
}
