(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SandCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const MATERIAL = Object.freeze({ EMPTY: 0, SAND: 1, WATER: 2, WALL: 3, FIRE: 4, SEED: 5, PLANT: 6 });
  const M = MATERIAL;

  function createWorld(width = 144, height = 90) {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 160 || height > 100) {
      throw new RangeError('World dimensions must be within 160 × 100.');
    }
    const cells = new Uint8Array(width * height);
    const energy = new Uint8Array(cells.length);
    const moved = new Uint8Array(cells.length);
    let turn = 0;

    function inside(x, y) {
      return Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < width && y < height;
    }
    function get(x, y) { return inside(x, y) ? cells[y * width + x] : M.WALL; }
    function put(x, y, type, life) {
      if (!inside(x, y) || !Number.isInteger(type) || type < M.EMPTY || type > M.PLANT) return false;
      const i = y * width + x;
      cells[i] = type;
      energy[i] = type === M.FIRE ? 22 : type === M.PLANT ? Math.min(10, Math.max(0, life || 0)) : 0;
      return true;
    }
    function paint(x, y, type, radius = 2) {
      if (!inside(x, y) || !Number.isInteger(type) || type < 0 || type > M.PLANT || !Number.isFinite(radius)) return 0;
      radius = Math.max(0, Math.min(12, Math.floor(radius)));
      let amount = 0;
      for (let py = Math.max(0, y - radius); py <= Math.min(height - 1, y + radius); py++) {
        for (let px = Math.max(0, x - radius); px <= Math.min(width - 1, x + radius); px++) {
          if ((px - x) ** 2 + (py - y) ** 2 > radius * radius) continue;
          const i = py * width + px;
          if (type === M.EMPTY || type === M.WALL || cells[i] === M.EMPTY) {
            if (cells[i] !== type) amount++;
            put(px, py, type);
          }
        }
      }
      return amount;
    }
    function clear() { cells.fill(0); energy.fill(0); moved.fill(0); turn = 0; }
    function neighbor(x, y, type) {
      if (y > 0 && cells[(y - 1) * width + x] === type) return (y - 1) * width + x;
      if (x > 0 && cells[y * width + x - 1] === type) return y * width + x - 1;
      if (x + 1 < width && cells[y * width + x + 1] === type) return y * width + x + 1;
      if (y + 1 < height && cells[(y + 1) * width + x] === type) return (y + 1) * width + x;
      return -1;
    }
    function swap(from, x, y) {
      const to = y * width + x;
      const material = cells[to];
      const life = energy[to];
      cells[to] = cells[from]; energy[to] = energy[from];
      cells[from] = material; energy[from] = life;
      moved[to] = 1; moved[from] = 1;
    }
    function canFall(x, y, type) {
      if (!inside(x, y)) return false;
      const target = cells[y * width + x];
      return target === M.EMPTY || (type === M.SAND && target === M.WATER);
    }
    function grow(i, x, y, direction) {
      if (!energy[i]) return false;
      for (let choice = 0; choice < 3; choice++) {
        const dx = choice === 0 ? (energy[i] % 3 === 0 ? direction : 0) : choice === 1 ? -direction : direction;
        const nx = x + dx;
        if (!inside(nx, y - 1) || get(nx, y - 1) !== M.EMPTY) continue;
        const child = (y - 1) * width + nx;
        cells[child] = M.PLANT; energy[child] = energy[i] - 1; moved[child] = 1;
        energy[i] = 0;
        return true;
      }
      // 没有生长空间时就休息，擦开空间后也不积累隐藏的生长任务。
      energy[i] = 0;
      return false;
    }
    function step() {
      let changed = false;
      moved.fill(0);
      turn++;
      // 先处理接触反应，避免扫描顺序让水先流走而错过灭火或浇灌。
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const i = y * width + x;
          const type = cells[i];
          if (type !== M.FIRE && type !== M.SEED && type !== M.PLANT) continue;
          const water = neighbor(x, y, M.WATER);
          if (water < 0) continue;
          if (type === M.FIRE) { cells[i] = M.EMPTY; energy[i] = 0; }
          else {
            cells[water] = M.EMPTY; energy[water] = 0;
            cells[i] = M.PLANT; energy[i] = Math.min(10, energy[i] + 7);
          }
          changed = true;
        }
      }
      for (let y = height - 1; y >= 0; y--) {
        const direction = (turn + y) % 2 ? 1 : -1;
        for (let column = 0; column < width; column++) {
          const x = direction > 0 ? column : width - 1 - column;
          const i = y * width + x;
          const type = cells[i];
          if (moved[i] || type === M.EMPTY || type === M.WALL) continue;
          if (type === M.PLANT) { if (grow(i, x, y, direction)) changed = true; continue; }
          if (type === M.FIRE) {
            const fuel = neighbor(x, y, M.PLANT);
            const seed = fuel < 0 ? neighbor(x, y, M.SEED) : -1;
            const target = fuel >= 0 ? fuel : seed;
            if (target >= 0) { cells[target] = M.FIRE; energy[target] = 16; moved[target] = 1; }
            if (energy[i] > 0) energy[i]--;
            if (!energy[i]) cells[i] = M.EMPTY;
            changed = true;
            continue;
          }
          if (canFall(x, y + 1, type)) { swap(i, x, y + 1); changed = true; continue; }
          if (canFall(x + direction, y + 1, type)) { swap(i, x + direction, y + 1); changed = true; continue; }
          if (canFall(x - direction, y + 1, type)) { swap(i, x - direction, y + 1); changed = true; continue; }
          if (type !== M.WATER || y + 1 >= height) continue;
          // 水寻找相邻低处；只沿下降路径移动，水面稳定后不会无休止左右抖动。
          let flowed = false;
          for (let side = 0; side < 2 && !flowed; side++) {
            const dx = side ? -direction : direction;
            for (let distance = 1; distance <= 10; distance++) {
              const nx = x + dx * distance;
              const path = get(nx, y);
              if (!inside(nx, y) || (path !== M.EMPTY && path !== M.WATER)) break;
              if (get(nx, y + 1) === M.EMPTY) {
                swap(i, nx, y + 1); changed = true; flowed = true; break;
              }
            }
          }
        }
      }
      return changed;
    }
    function loadScene(name) {
      clear();
      const px = fraction => Math.round(fraction * (width - 1));
      const py = fraction => Math.round(fraction * (height - 1));
      function line(x0, y0, x1, y1, material, radius = 0) {
        const length = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
        for (let n = 0; n <= length; n++) paint(Math.round(x0 + (x1 - x0) * n / length), Math.round(y0 + (y1 - y0) * n / length), material, radius);
      }
      line(0, height - 2, width - 1, height - 2, M.WALL, 1);
      if (name === 'hourglass') {
        line(px(.22), py(.18), px(.47), py(.48), M.WALL, 1);
        line(px(.78), py(.18), px(.53), py(.48), M.WALL, 1);
        line(px(.47), py(.5), px(.22), py(.82), M.WALL, 1);
        line(px(.53), py(.5), px(.78), py(.82), M.WALL, 1);
        line(px(.22), py(.83), px(.78), py(.83), M.WALL, 1);
        for (let y = py(.2); y < py(.43); y++) for (let x = px(.32); x < px(.68); x++) {
          if (get(x, y) === M.EMPTY && x > px(.22) + (y - py(.18)) && x < px(.78) - (y - py(.18))) put(x, y, M.SAND);
        }
      } else if (name === 'rain') {
        line(px(.08), py(.42), px(.45), py(.56), M.WALL, 1);
        line(px(.55), py(.64), px(.94), py(.5), M.WALL, 1);
        for (let x = px(.15); x < px(.9); x += Math.max(3, px(.08))) paint(x, py(.15), M.WATER, Math.max(1, px(.018)));
        for (let x = px(.25); x < px(.8); x += Math.max(4, px(.13))) put(x, height - 3, M.SEED);
        paint(px(.58), py(.84), M.WATER, Math.max(2, px(.045)));
      } else {
        for (let x = 0; x < width; x++) {
          const edge = Math.abs(x / width - .5) * 2;
          const ground = py(.84 - .15 * edge + .025 * Math.sin(x / 8));
          for (let y = ground; y < height - 2; y++) put(x, y, y < ground + 2 ? M.SAND : M.WALL);
        }
        for (let y = py(.76); y < py(.85); y++) for (let x = px(.32); x < px(.69); x++) if (get(x, y) === M.EMPTY) put(x, y, M.WATER);
        line(px(.12), py(.39), px(.36), py(.43), M.WALL, 1);
        line(px(.72), py(.34), px(.88), py(.3), M.WALL, 1);
        paint(px(.22), py(.23), M.SAND, Math.max(2, px(.035)));
        for (let x = px(.35); x < px(.68); x += Math.max(3, px(.055))) put(x, py(.75), M.SEED);
        for (let y = py(.52); y < py(.73); y++) put(px(.78), y, M.PLANT);
        line(px(.78), py(.57), px(.73), py(.52), M.PLANT);
        line(px(.78), py(.61), px(.84), py(.55), M.PLANT);
        paint(px(.55), py(.14), M.WATER, Math.max(2, px(.026)));
      }
      return name;
    }
    return Object.freeze({ width, height, cells, get, put, paint, clear, step, loadScene });
  }
  function createFrameClock(fps = 30) {
    const interval = 1000 / Math.max(1, Math.min(30, Number(fps) || 30));
    let awake = false;
    let previous = -Infinity;
    return Object.freeze({
      get awake() { return awake; },
      wake() { if (!awake) previous = -Infinity; awake = true; },
      sleep() { awake = false; previous = -Infinity; },
      due(now) {
        if (!awake || !Number.isFinite(now) || now - previous < interval) return false;
        previous = now;
        return true;
      }
    });
  }
  return Object.freeze({ MATERIAL, createWorld, createFrameClock });
});
