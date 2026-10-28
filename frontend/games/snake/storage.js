(function (root) {
  'use strict';
  const PREFIX = 'ltto.arcade.snake.';
  const MODES = ['classic', 'wrap'];
  const SPEEDS = ['slow', 'normal', 'fast'];
  const validMode = (mode, speed) => MODES.includes(mode) && SPEEDS.includes(speed);
  const validScore = value => Number.isInteger(value) && value >= 0 && value <= 397;

  class SnakeStore {
    constructor(storage) {
      this.storage = storage;
      this.available = !!storage;
      this.records = Object.create(null);
      const saved = this.read('best.v1', 1024);
      for (const mode of MODES) for (const speed of SPEEDS) {
        const key = mode + '.' + speed;
        this.records[key] = validScore(saved?.[key]) ? saved[key] : 0;
      }
      this.prefs = this.cleanPreferences(this.read('preferences.v1', 256));
    }

    read(key, limit) {
      let raw;
      try {
        raw = this.storage?.getItem(PREFIX + key);
      } catch (_) { this.available = false; return null; }
      if (!raw || raw.length > limit) return null;
      try {
        const result = JSON.parse(raw);
        return result && typeof result === 'object' && !Array.isArray(result) ? result : null;
      } catch (_) { return null; }
    }

    write(key, value) {
      try {
        if (!this.storage) { this.available = false; return; }
        this.storage.setItem(PREFIX + key, JSON.stringify(value));
      } catch (_) { this.available = false; }
    }

    best(mode, speed) { return validMode(mode, speed) ? this.records[mode + '.' + speed] : 0; }

    record(mode, speed, score) {
      if (!validMode(mode, speed)) return 0;
      const key = mode + '.' + speed;
      // 同一浏览器的另一个标签页可能刚刚刷新了纪录。
      const saved = this.read('best.v1', 1024);
      for (const m of MODES) for (const s of SPEEDS) {
        const k = m + '.' + s;
        if (validScore(saved?.[k])) this.records[k] = Math.max(this.records[k], saved[k]);
      }
      if (validScore(score) && score > this.records[key]) {
        this.records[key] = score;
        this.write('best.v1', this.records);
      }
      return this.records[key];
    }

    cleanPreferences(value) {
      return {
        mode: MODES.includes(value?.mode) ? value.mode : 'classic',
        speed: SPEEDS.includes(value?.speed) ? value.speed : 'normal',
        swipe: typeof value?.swipe === 'boolean' ? value.swipe : true
      };
    }
    preferences() { return { ...this.prefs }; }
    setPreferences(value) {
      this.prefs = this.cleanPreferences(value);
      this.write('preferences.v1', this.prefs);
    }
    readGame() { return this.read('game.v1', 8192); }
    saveGame(value) {
      // 棋盘最多 400 格；存档始终限制在 8 KiB 以内。
      try { if (JSON.stringify(value).length <= 8192) this.write('game.v1', value); }
      catch (_) { this.available = false; }
    }
    clearGame() {
      try { this.storage?.removeItem(PREFIX + 'game.v1'); }
      catch (_) { this.available = false; }
    }
  }
  const api = { SnakeStore };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SnakeStorage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
