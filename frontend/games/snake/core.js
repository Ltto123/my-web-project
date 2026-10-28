(function (root) {
  'use strict';
  const SPEEDS = Object.freeze({ slow: 180, normal: 120, fast: 80 });
  const DIRECTIONS = Object.freeze({ right: [1, 0], down: [0, 1], left: [-1, 0], up: [0, -1] });
  const validDirection = value => Object.hasOwn(DIRECTIONS, value);
  const validSpeed = value => Object.hasOwn(SPEEDS, value);
  function canTurn(from, to) {
    if (!validDirection(to)) return false;
    const a = DIRECTIONS[from], b = DIRECTIONS[to];
    return a[0] * b[0] + a[1] * b[1] === 0;
  }
  function nextCell(cell, direction, size, wrap) {
    const vector = DIRECTIONS[direction];
    let x = cell % size + vector[0], y = Math.floor(cell / size) + vector[1];
    if (wrap) { x = (x + size) % size; y = (y + size) % size; }
    else if (x < 0 || y < 0 || x >= size || y >= size) return -1;
    return x + y * size;
  }

  class SnakeGame {
    constructor({ size = 20, mode = 'classic', speed = 'normal', random = Math.random } = {}) {
      this.size = Number.isInteger(size) && size >= 4 && size <= 30 ? size : 20;
      this.mode = mode === 'wrap' ? 'wrap' : 'classic';
      this.speed = validSpeed(speed) ? speed : 'normal';
      this.random = random;
      const center = Math.floor(this.size / 2) * (this.size + 1);
      this.body = [center, center - 1, center - 2];
      this.occupied = new Uint8Array(this.size * this.size);
      for (const cell of this.body) this.occupied[cell] = 1;
      this.direction = 'right';
      this.queue = [];
      this.score = 0;
      this.status = 'ready';
      this.reason = '';
      this.food = this.placeFood();
    }

    placeFood() {
      const free = this.occupied.length - this.body.length;
      if (free === 0) return null;
      // 遍历空格而非重复抽签，接近满盘时也保证终止。
      const sample = Number(this.random());
      let target = Math.floor((Number.isFinite(sample) ? Math.max(0, Math.min(sample, 0.999999999)) : 0) * free);
      for (let cell = 0; cell < this.occupied.length; cell++) {
        if (!this.occupied[cell] && target-- === 0) return cell;
      }
      return null;
    }

    start() {
      if (this.status === 'ready' || this.status === 'paused') this.status = 'running';
    }
    pause() {
      if (this.status === 'running') this.status = 'paused';
      this.queue.length = 0;
    }
    turn(direction) {
      if (this.status !== 'running' || this.queue.length >= 2) return false;
      const previous = this.queue.length ? this.queue[this.queue.length - 1] : this.direction;
      if (!canTurn(previous, direction)) return false;
      this.queue.push(direction);
      return true;
    }
    step() {
      if (this.status !== 'running') return 'idle';
      if (this.queue.length) this.direction = this.queue.shift();
      const next = nextCell(this.body[0], this.direction, this.size, this.mode === 'wrap');
      const eating = next === this.food;
      const tail = this.body[this.body.length - 1];
      if (next < 0 || (this.occupied[next] && (eating || next !== tail))) {
        this.status = 'lost';
        this.reason = next < 0 ? 'wall' : 'self';
        this.queue.length = 0;
        return 'lost';
      }
      // 尾巴在同一步腾出位置，先清除尾格再占用新头格。
      if (!eating) { this.occupied[this.body.pop()] = 0; }
      this.body.unshift(next);
      this.occupied[next] = 1;
      if (!eating) return 'move';
      this.score++;
      this.food = this.placeFood();
      if (this.food === null) { this.status = 'won'; this.queue.length = 0; return 'won'; }
      return 'eat';
    }

    snapshot() {
      return { v: 1, size: this.size, mode: this.mode, speed: this.speed, body: this.body.slice(),
        direction: this.direction, queue: this.queue.slice(), food: this.food, score: this.score, status: this.status };
    }

    static restore(data, { size = 20, random = Math.random } = {}) {
      if (!data || typeof data !== 'object' || Array.isArray(data) || data.v !== 1 || data.size !== size ||
          !Number.isInteger(size) || size < 4 || size > 30 || !['classic', 'wrap'].includes(data.mode) ||
          !validSpeed(data.speed) || !validDirection(data.direction) ||
          !['ready', 'running', 'paused'].includes(data.status) || !Array.isArray(data.body) ||
          data.body.length < 3 || data.body.length >= size * size || data.score !== data.body.length - 3 ||
          !Array.isArray(data.queue) || data.queue.length > 2) return null;
      const occupied = new Uint8Array(size * size);
      for (let i = 0; i < data.body.length; i++) {
        const cell = data.body[i];
        if (!Number.isInteger(cell) || cell < 0 || cell >= occupied.length || occupied[cell]) return null;
        occupied[cell] = 1;
        if (i) {
          const previous = data.body[i - 1];
          if (!Object.keys(DIRECTIONS).some(direction => nextCell(cell, direction, size, data.mode === 'wrap') === previous)) return null;
        }
      }
      if (nextCell(data.body[1], data.direction, size, data.mode === 'wrap') !== data.body[0] ||
          !Number.isInteger(data.food) || data.food < 0 || data.food >= occupied.length || occupied[data.food]) return null;
      let previous = data.direction;
      for (const direction of data.queue) { if (!canTurn(previous, direction)) return null; previous = direction; }
      const game = new SnakeGame({ size, mode: data.mode, speed: data.speed, random });
      game.body = data.body.slice();
      game.occupied = occupied;
      game.direction = data.direction;
      // 恢复必须手动继续；过时的预输入不会在恢复后立即转向。
      game.queue.length = 0;
      game.food = data.food;
      game.score = data.score;
      game.status = 'paused';
      return game;
    }
  }
  const api = { SnakeGame, SPEEDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SnakeCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
