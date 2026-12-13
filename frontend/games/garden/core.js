/* 小院规则与存档：无 DOM、网络、计时器。 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GardenCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const WIDTH = 8;
  const HEIGHT = 6;
  const MAX_ITEMS = 40;
  const GROWTH_MS = 30 * 60 * 1000;
  const STORAGE_KEY = 'ltto.garden.v1';
  const TYPES = Object.freeze({
    mint: { label: '薄荷', plant: true },
    flower: { label: '小花', plant: true },
    tree: { label: '小树', plant: true },
    chair: { label: '木椅' },
    table: { label: '茶桌' },
    stone: { label: '石径' },
    lamp: { label: '纪念灯', unlock: 'lamp' },
    coast: { label: '海岸纪念物', unlock: 'coast' }
  });
  const validType = type => typeof type === 'string' && Object.hasOwn(TYPES, type);
  const validCell = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT;
  const validTime = value => Number.isSafeInteger(value) && value >= 0;
  const time = now => validTime(now) ? now : Date.now();
  const result = (code, changed = false) => ({ code, changed });

  function createGarden(now = Date.now()) {
    const plantedAt = Math.max(0, time(now) - GROWTH_MS * 2);
    const layout = [
      ['tree', 0, 0], ['flower', 1, 0], ['flower', 6, 0], ['tree', 7, 0],
      ['mint', 0, 1], ['mint', 1, 1], ['flower', 6, 1],
      ['stone', 3, 0], ['stone', 3, 1], ['stone', 3, 2], ['stone', 3, 3], ['stone', 3, 4], ['stone', 3, 5],
      ['table', 5, 2], ['chair', 5, 3], ['chair', 6, 2],
      ['flower', 0, 4], ['mint', 1, 4], ['tree', 7, 4], ['flower', 6, 5]
    ];
    return { version: 1, items: layout.map(([type, x, y]) => ({ type, x, y, plantedAt, waterings: 0 })) };
  }

  function growthStage(item, now = Date.now()) {
    if (!item || !validType(item.type) || !TYPES[item.type].plant) return 2;
    return Math.min(2, Math.floor(Math.max(0, time(now) - item.plantedAt) / GROWTH_MS) + item.waterings);
  }

  function getUnlocks(arcade) {
    const hasRecord = id => {
      try { return Boolean(arcade && arcade.getBest(id)); }
      catch (_) { return false; }
    };
    return { lamp: hasRecord('minesweeper'), coast: hasRecord('pelican') };
  }

  function act(state, action, now = Date.now(), unlocks = {}) {
    if (!action || !validCell(action.x, action.y)) return result('invalid');
    const index = state.items.findIndex(item => item.x === action.x && item.y === action.y);
    if (action.mode === 'remove') {
      if (index === -1) return result('empty');
      state.items.splice(index, 1);
      return result('removed', true);
    }
    if (action.mode === 'water') {
      if (index === -1) return result('empty');
      const item = state.items[index];
      if (!TYPES[item.type].plant) return result('not-plant');
      if (growthStage(item, now) === 2) return result('grown');
      item.waterings += 1;
      return result('watered', true);
    }
    if (action.mode !== 'place' || !validType(action.itemType)) return result('invalid');
    const definition = TYPES[action.itemType];
    if (definition.unlock && unlocks[definition.unlock] !== true) return result('locked');
    if (index !== -1) return result('occupied');
    if (state.items.length >= MAX_ITEMS) return result('full');
    state.items.push({ type: action.itemType, x: action.x, y: action.y, plantedAt: time(now), waterings: 0 });
    return result('placed', true);
  }

  function parseSave(raw, now = Date.now()) {
    if (typeof raw !== 'string' || raw.length > 16384) return null;
    try {
      const data = JSON.parse(raw);
      if (!data || data.version !== 1 || !Array.isArray(data.items) || data.items.length > MAX_ITEMS) return null;
      const seen = new Set();
      const items = [];
      for (const item of data.items) {
        if (!item || !validType(item.type) || !validCell(item.x, item.y) || !validTime(item.plantedAt) ||
          !Number.isInteger(item.waterings) || item.waterings < 0 || item.waterings > 2) return null;
        const key = `${item.x},${item.y}`;
        if (seen.has(key)) return null;
        seen.add(key);
        // 只复制允许的字段；设备时钟回拨时从现在重新开始自然成长。
        items.push({ type: item.type, x: item.x, y: item.y, plantedAt: Math.min(item.plantedAt, time(now)), waterings: item.waterings });
      }
      return { version: 1, items };
    } catch (_) { return null; }
  }

  function openGarden({ storage = null, now = Date.now() } = {}) {
    let state = createGarden(now);
    let status = storage ? 'new' : 'memory';
    let notice = '';
    function refresh(at = Date.now(), initial = false) {
      // 写入失败后可能已有尚未保存的操作，不能用旧磁盘快照覆盖内存。
      if (status === 'memory') return state;
      try {
        const raw = storage.getItem(STORAGE_KEY);
        if (raw === null) {
          state = createGarden(at);
          status = 'new';
          notice = initial ? '' : 'cleared';
        } else {
          const loaded = parseSave(raw, at);
          if (loaded) {
            state = loaded;
            status = 'saved';
            if (notice !== 'recovered') notice = '';
          } else {
            // 外部坏存档不覆盖当前有效布置；下一次主动操作可保存有效版本。
            status = initial ? 'recovered' : 'invalid';
            notice = status;
          }
        }
      } catch (_) { status = 'memory'; }
      return state;
    }
    function save(next) {
      state = next;
      if (status === 'memory') return false;
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(state));
        status = 'saved';
        if (notice === 'cleared') notice = '';
        return true;
      } catch (_) { status = 'memory'; return false; }
    }
    refresh(now, true);
    return {
      get state() { return state; },
      get status() { return status; },
      get notice() { return notice; },
      refresh,
      save,
      act(action, at = Date.now(), unlocks = {}) {
        // storage 事件可能尚未送达，操作前也读取最新快照再应用单次动作。
        refresh(at);
        const previous = state.items.find(item => item.x === action?.x && item.y === action?.y);
        const outcome = act(state, action, at, unlocks);
        if (outcome.changed) save(state);
        return { ...outcome, itemType: previous?.type || action?.itemType };
      },
      reset(at = Date.now()) {
        refresh(at);
        save(createGarden(at));
        return state;
      }
    };
  }

  return { WIDTH, HEIGHT, MAX_ITEMS, GROWTH_MS, STORAGE_KEY, TYPES, createGarden, growthStage, getUnlocks, act, parseSave, openGarden };
});
