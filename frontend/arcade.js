/* 小游戏公共纪录：仅浏览器存储，无网络、计时器或持续渲染。 */
(function (root, factory) {
  const exports = factory();
  if (typeof module === 'object' && module.exports) module.exports = exports;
  if (root.document) {
    let storage;
    try { storage = root.localStorage; } catch (_) { storage = null; }
    root.Arcade = exports.createArcade({ storage, gameId: root.document.body?.dataset.game || '' });
    root.Arcade.markPlayed();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const STORAGE_KEY = 'ltto.arcade.meta.v2';
  const GAME_IDS = ['minesweeper', 'pelican', '2048', 'snake', 'breakout', 'stack', 'tree', 'garden', 'sand', 'sound'];
  const MAX_MODES = 16;
  const validId = id => GAME_IDS.includes(id);
  const validNumber = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
  const validMode = mode => typeof mode === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/i.test(mode);
  const fresh = () => ({ recent: [], records: [] });
  const recentKey = id => STORAGE_KEY + '.recent.' + id;
  // 分数属于键的一部分：不同标签页提交的不同纪录互不覆盖。
  const recordKey = item => STORAGE_KEY + '.best.' + item.id + '.' + item.mode + '.' + (item.higherIsBetter ? 'h' : 'l') + '.' + item.value;
  const better = (a, b) => a.higherIsBetter ? a.value > b.value : a.value < b.value;

  function parseRecord(raw, key) {
    if (typeof raw !== 'string' || raw.length > 512) return null;
    try {
      const item = JSON.parse(raw);
      if (!item || !validId(item.id) || !validMode(item.mode) || !validNumber(item.value) ||
          typeof item.label !== 'string' || typeof item.higherIsBetter !== 'boolean' || !validNumber(item.at) || recordKey(item) !== key) return null;
      return { id: item.id, mode: item.mode, value: item.value, label: item.label.slice(0, 48), higherIsBetter: item.higherIsBetter, at: item.at };
    } catch (_) { return null; }
  }

  function createArcade({ storage = null, gameId = '', now = Date.now } = {}) {
    let state = fresh();
    let memoryOnly = !storage;
    const timestamp = () => { const n = now(); return validNumber(n) ? n : Date.now(); };
    function persist(key, value) {
      if (memoryOnly) return;
      try { storage.setItem(key, value); }
      catch (_) { memoryOnly = true; }
    }
    function read() {
      if (memoryOnly) return state;
      try {
        const next = fresh();
        for (const id of GAME_IDS) {
          const raw = storage.getItem(recentKey(id));
          if (typeof raw !== 'string' || raw.length > 20) continue;
          const at = Number(raw);
          if (raw !== '' && validNumber(at)) next.recent.push({ id, at });
        }
        next.recent.sort((a, b) => b.at - a.at);
        const bests = new Map();
        const dominated = [];
        // 先拍摄键名列表，避免删除旧纪录时改变遍历顺序。
        const keys = new Set();
        for (let i = 0, n = storage.length; i < n; i++) {
          const key = storage.key(i);
          if (typeof key === 'string' && key.startsWith(STORAGE_KEY + '.best.')) keys.add(key);
        }
        for (const key of keys) {
          const item = parseRecord(storage.getItem(key), key);
          if (!item) continue;
          const group = item.id + ':' + item.mode + ':' + item.higherIsBetter;
          const previous = bests.get(group);
          if (!previous || better(item, previous)) {
            if (previous) dominated.push(recordKey(previous));
            bests.set(group, item);
          } else if (better(previous, item)) dominated.push(key);
        }
        next.records = [...bests.values()];
        state = next;
        // 只清理已经被同模式更好分数超越的键，不会删除并发产生的新纪录。
        for (const key of dominated) storage.removeItem(key);
      } catch (_) { memoryOnly = true; }
      return state;
    }
    read();
    return Object.freeze({
      markPlayed() {
        if (!validId(gameId)) return;
        read();
        const at = Math.max(timestamp(), state.recent.find(item => item.id === gameId)?.at || 0);
        state.recent = [{ id: gameId, at }, ...state.recent.filter(item => item.id !== gameId)].slice(0, GAME_IDS.length);
        persist(recentKey(gameId), String(at));
      },
      recordBest(result) {
        if (!validId(gameId) || !result || !validNumber(result.value)) return false;
        const { value, mode = 'default', higherIsBetter = true } = result;
        if (!validMode(mode) || typeof higherIsBetter !== 'boolean') return false;
        const label = typeof result.label === 'string' ? result.label.trim().slice(0, 48) : String(value);
        read();
        const existing = state.records.find(item => item.id === gameId && item.mode === mode);
        if (existing && (existing.higherIsBetter !== higherIsBetter || (higherIsBetter ? value <= existing.value : value >= existing.value))) return false;
        if (!existing && state.records.filter(item => item.id === gameId).length >= MAX_MODES) return false;
        const item = { id: gameId, mode, value, label, higherIsBetter, at: timestamp() };
        state.records = state.records.filter(record => record.id !== gameId || record.mode !== mode);
        state.records.push(item);
        persist(recordKey(item), JSON.stringify(item));
        read();
        return true;
      },
      getRecent() { return read().recent.map(item => ({ ...item })); },
      getBest(id = gameId, mode) {
        if (!validId(id)) return null;
        const records = read().records.filter(item => item.id === id && (mode === undefined || item.mode === mode));
        records.sort((a, b) => b.at - a.at);
        return records[0] ? { ...records[0] } : null;
      }
    });
  }
  return { createArcade, STORAGE_KEY, GAME_IDS };
});
