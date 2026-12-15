/* 小院的活动层独立于摆件和存档。走路用格子寻路，绘制时才在相邻两格之间插值。 */
(() => {
  'use strict';
  const { WIDTH: cols, HEIGHT: rows, TYPES } = GardenCore;
  const count = cols * rows;
  const x = cell => (cell % cols) * 32 + 16;
  const y = cell => Math.floor(cell / cols) * 32 + 16;
  const distance = (a, b) => Math.abs(x(a) - x(b)) + Math.abs(y(a) - y(b));
  const neighbours = tile => [tile + 1, tile - 1, tile + cols, tile - cols];
  const pick = values => values[Math.floor(Math.random() * values.length)];

  // 石径可以通行，桌椅、植物和来串门的小猫需要绕开。
  function paths(start, free) {
    const routes = new Map([[start, []]]);
    const queue = [start];
    for (const tile of queue) {
      for (const next of neighbours(tile)) {
        if (free.has(next) && !routes.has(next) && distance(tile, next) === 32) {
          routes.set(next, routes.get(tile).concat(next));
          queue.push(next);
        }
      }
    }
    return routes;
  }

  // 少量固定颜色用于像素玩具和脚印，场地与季节细节取自博客色板。
  const ink = 'rgb(63 36 24)', honey = 'rgb(252 184 81)', cream = 'rgb(255 237 177)';
  const red = 'rgb(224 65 69)', sky = 'rgb(68 160 223)';
  function sprite(ctx, bitmap, shades, left, top, scale = 1) {
    bitmap.forEach((line, row) => {
      for (let col = 0; col < line.length; col++) {
        const shade = shades[line[col]];
        if (shade) {
          ctx.fillStyle = shade;
          ctx.fillRect(Math.round(left + col * scale), Math.round(top + row * scale), scale, scale);
        }
      }
    });
  }
  const heart = ['.##..##.', '#wwr#rr#', '#wrrrrr#', '#rrrrrr#', '.#rrrr#.', '..#rr#..', '...##...'];
  const bone = ['.##.....##.', '#ww#...#ww#', '#whh###whh#', '.#whhhhhw#.', '#whh###hhh#', '#hh#...#hh#', '.##.....##.'];
  const paw = ['...##..##...', '..#wh##wh#..', '..#hh##hh#..', '##.##..##.##', '#w#......#w#', '#h#.####.#h#', '.#.#wwhh#.#.', '..#whhhhh#..', '.#whhhhhhh#.', '.#hhhhhhhh#.', '..###..###..'];
  const shades = { '#': ink, h: honey, w: cream, r: red };
  function drawTools() {
    for (const icon of document.querySelectorAll('#dog-tools canvas')) {
      const ctx = icon.getContext('2d');
      if (!ctx) continue;
      switch (icon.parentElement.id) {
        case 'walk-tool': sprite(ctx, paw, shades, 0, 2, 4); break;
        case 'fetch-tool': TreePet.ball(ctx, 24, 24, 42, -.5); break;
        case 'treat-tool':
          ctx.translate(24, 24); ctx.rotate(-.42);
          sprite(ctx, bone, shades, -22, -14, 4); break;
        case 'cuddle-tool': sprite(ctx, heart, shades, 4, 6, 5); break;
      }
    }
  }

  function start(canvas, updateCell, tell) {
    const ctx = canvas.getContext('2d');
    if (!ctx || !window.TreePet?.ball) return null;
    drawTools();
    const restButton = document.getElementById('garden-rest');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const w = cols * 32, h = rows * 32;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.imageSmoothingEnabled = false;
    let color, guest, free = new Set(), plants = [];
    let cell = 28, facing = -1, mood = 'idle', destination = null;
    let route = [], returnTrip = [], pace = 0, arrival = '', timer;
    let elapsed = 0, time = 0, nextWalk = 1600, lastFrame = 0;
    let visible = false, resting = false, splash, footprints = [];
    canvas.dataset.mood = mood;

    function pose(action, hold) {
      mood = action;
      elapsed = 0;
      canvas.dataset.mood = mood;
      nextWalk = time + hold;
    }
    function stand(tile) {
      const from = cell;
      cell = tile;
      canvas.dataset.cell = tile;
      if (from !== tile) updateCell(from, tile);
    }
    function stop() {
      route = []; returnTrip = []; destination = null; footprints = [];
    }
    function greet(target, action) {
      if (target != null) facing = Math.sign(x(target) - x(cell)) || facing;
      pose(action, 1800);
    }
    function move(steps, action, end, target) {
      route = steps;
      pace = action === 'walk' ? 310 : 160;
      destination = target;
      arrival = end;
      facing = Math.sign(x(route[0]) - x(cell)) || facing;
      pose(action, Infinity);
    }
    function walkAlone() {
      const routes = paths(cell, free);
      const near = Array.from(routes.keys()).filter(tile => tile !== cell && routes.get(tile).length <= 5);
      if (!near.length || Math.random() < .23) {
        pose(pick(['sleep', 'beg', 'sniff']), 2300);
        return;
      }
      const fragrant = near.filter(tile => plants.some(p => distance(p, tile) === 32));
      const tile = pick(fragrant.length && Math.random() < .6 ? fragrant : near);
      const flower = plants.find(p => distance(p, tile) === 32);
      move(routes.get(tile), 'walk', flower == null ? 'idle' : 'sniff', flower);
    }
    function advance(dt) {
      time += dt;
      elapsed += dt;
      if (!route.length) {
        if (time >= nextWalk) {
          if (mood === 'idle') walkAlone();
          else pose('idle', 2200 + Math.random() * 2700);
        }
        return;
      }
      facing = Math.sign(x(route[0]) - x(cell)) || facing;
      if (elapsed < pace) return;
      elapsed -= pace;
      footprints.push({ cell, at: time });
      if (footprints.length > 4) footprints.shift();
      stand(route.shift());
      if (route.length) return;
      if (mood === 'run') {
        move(returnTrip, 'fetch', 'happy', null);
        returnTrip = [];
      } else {
        if (mood === 'fetch') tell('球叼回来啦！再选一个地方扔球吧。');
        greet(destination, arrival);
        destination = null;
      }
    }

    function play(action, target) {
      resting = false;
      restButton.textContent = '歇一会';
      // 在路上改向时，按当前最近的格子重新找路，点击正在移动的小狗也能摸头。
      if (route.length && elapsed >= pace / 2) stand(route[0]);
      stop();
      const routes = paths(cell, free);
      if (action === 'cuddle' || action === 'treat' || target === cell) {
        const feed = action === 'treat';
        pose(feed ? 'eat' : 'happy', 1950);
        tell(feed ? '咔嚓！小狗把饼干吃得干干净净。' : '摸摸头，小狗高兴地直摇尾巴。');
      } else if (action === 'fetch') {
        if (!routes.has(target)) {
          pose('beg', 1300);
          tell('球扔到空地或石径上吧，要留一条能跑过去的路。');
        } else if (reduced.matches) {
          pose('fetch', 1000);
          tell('球叼回来了！再点一处空地扔球。');
        } else {
          const trip = routes.get(target);
          returnTrip = [cell, ...trip.slice(0, -1)].reverse();
          move(trip, 'run', 'fetch', target);
          elapsed = -235;
          tell('小狗追球去了！');
        }
      } else {
        // 点花或点猫时停在相邻的一格。若目标被围住，不跳过障碍物。
        const stopAt = free.has(target) ? target : Array.from(routes.keys()).find(tile => distance(target, tile) === 32);
        if (!routes.has(stopAt)) {
          pose('beg', 1300);
          tell('这条路被挡住了，试试旁边的空地吧。');
        } else {
          const cat = target === guest, plant = plants.includes(target);
          const action = cat ? 'beg' : plant ? 'sniff' : 'happy';
          if (reduced.matches || cell === stopAt) {
            stand(stopAt);
            greet(target, action);
          } else move(routes.get(stopAt), 'walk', action, target);
          tell(cat ? '小狗轻轻坐在小猫旁边，等它睡醒。' : plant ? '凑近闻一闻，鼻尖沾上了花粉。' :
            '点另一块空地继续散步，或者带它去闻闻花。');
        }
      }
      refresh();
    }

    function weather() {
      const theme = document.documentElement.dataset.appearance;
      const night = document.documentElement.dataset.tone === 'dark';
      // 随风的小雪、落叶和花瓣。夏夜换成萤火虫。
      ctx.save();
      for (let i = 0; i < 8; i++) {
        const a = time * .00072 + 47 * i;
        const px = Math.round((29 + 83 * i + Math.sin(a) * 13) % w);
        const py = Math.round((47 * i + time * (.006 + i * .0008)) % h);
        ctx.globalAlpha = .54 + .34 * Math.sin(a);
        if (night || theme === 'summer') {
          ctx.fillStyle = color.gold;
          ctx.fillRect(px, py, 3, 3);
          ctx.globalAlpha = .16;
          ctx.fillRect(px - 2, py - 2, 7, 7);
        } else {
          ctx.fillStyle = theme === 'winter' ? 'white' : i % 2 ? color.petal : color.gold;
          ctx.fillRect(px, py, 3, 2);
          ctx.fillRect(px + Math.round(Math.cos(a) * 1.5), py + 2, 2, 1);
        }
      }
      ctx.restore();
      if (!plants.length || night || theme === 'winter') return;
      const p = plants[Math.floor(time / 7000) % plants.length];
      const bx = Math.round(x(p) + Math.sin(time * .0017) * 11);
      const by = Math.max(5, Math.round(y(p) - 12 + Math.sin(time * .0034) * 5));
      const flap = Math.round(2 + Math.sin(time * .018));
      ctx.fillStyle = color.deep;
      ctx.fillRect(bx, by - 1, 1, 4);
      for (const side of [-1, 1]) {
        ctx.fillStyle = color.petal;
        ctx.fillRect(bx + side, by - 3, flap * side, 3);
        ctx.fillStyle = color.gold;
        ctx.fillRect(bx + side, by, 2 * side, 2);
      }
    }
    function effects() {
      if (!splash || time - splash.at > 920) return;
      const p = (time - splash.at) / 920;
      ctx.save();
      ctx.globalAlpha = 1 - p * p;
      for (let i = -3; i <= 3; i++) {
        const px = x(splash.cell) + Math.round(i * (2 + 3 * p));
        const py = y(splash.cell) + Math.round(Math.abs(i) * 2 + (splash.water ? -14 + p * 21 : -13 * Math.sin(p * Math.PI)));
        ctx.fillStyle = splash.water ? sky : i % 2 ? color.leaf : color.gold;
        ctx.fillRect(px, py, 3, 3);
        ctx.fillStyle = cream;
        ctx.fillRect(px + 1, py - 1, 1, 2);
      }
      ctx.restore();
    }
    function draw() {
      ctx.clearRect(0, 0, w, h);
      weather();
      effects();
      const p = route.length ? Math.max(0, Math.min(1, elapsed / pace)) : 0;
      const next = route[0] ?? cell;
      const px = x(cell) + (x(next) - x(cell)) * p;
      const py = y(cell) + (y(next) - y(cell)) * p;
      ctx.save();
      ctx.fillStyle = color.deep;
      for (const step of footprints) {
        ctx.globalAlpha = .4 * Math.max(0, 1 - (time - step.at) / 920);
        const mx = x(step.cell), my = y(step.cell);
        ctx.fillRect(mx - 2, my + 4, 5, 3);
        for (const i of [-3, 0, 3]) ctx.fillRect(mx + i, my, 2, 2);
      }
      ctx.globalAlpha = .24;
      ctx.fillStyle = ink;
      ctx.fillRect(px - 11, py + 11, 22, 3);
      ctx.restore();
      if (route.length && mood !== 'fetch') {
        const landing = route[route.length - 1];
        if (mood === 'run') {
          const age = (returnTrip.length - route.length) * pace + elapsed + 235;
          const t = Math.min(1, age / Math.min(610, 210 + 70 * returnTrip.length));
          const from = returnTrip[returnTrip.length - 1];
          const lift = Math.min(26, Math.min(y(from), y(landing)) - 6);
          TreePet.ball(ctx, x(from) + (x(landing) - x(from)) * t,
            y(from) + (y(landing) - y(from)) * t - lift * 4 * t * (1 - t), 10, t * 7);
        } else if (arrival === 'happy') {
          ctx.fillStyle = color.deep;
          ctx.fillRect(x(landing) - 4, y(landing) - 1, 9, 3);
          ctx.fillRect(x(landing) - 1, y(landing) - 4, 3, 9);
        }
      }
      const frameTime = reduced.matches || resting ? 190 : mood === 'idle' || route.length ? time : elapsed + 65;
      TreePet.draw(ctx, Math.round(px), Math.round(py), route.length ? 27 : 30,
        frameTime, elapsed < 0 ? 'beg' : mood, facing);
      if (mood === 'beg' && guest >= 0 && distance(cell, guest) === 32) {
        sprite(ctx, heart, shades, (px + x(guest)) / 2 - 4, Math.max(1, (py + y(guest)) / 2 - 16));
      }
    }

    function refresh() {
      clearTimeout(timer);
      if (!color || !visible || document.hidden) {
        lastFrame = 0;
        return;
      }
      const now = performance.now();
      const still = reduced.matches || resting;
      if (!still && lastFrame) advance(Math.min(150, now - lastFrame));
      lastFrame = still ? 0 : now;
      draw();
      const active = route.length || mood !== 'idle' || (splash && time - splash.at < 920);
      if (!still) timer = setTimeout(refresh, active ? 55 : 125);
    }
    function update(items, cat, colors) {
      guest = cat;
      color = colors;
      free = new Set(Array.from({ length: count }, (_, i) => i));
      plants = [];
      for (const item of items) {
        const index = item.y * cols + item.x;
        if (item.type !== 'stone') free.delete(index);
        if (TYPES[item.type].plant) plants.push(index);
      }
      free.delete(guest);
      // 旧存档或新摆件有时把出生格四面围死。只挪小狗，保留用户布置。
      const hasExit = at => neighbours(at).some(i => free.has(i) && distance(i, at) === 32);
      const trapped = !free.has(cell) || !hasExit(cell);
      if (trapped || route.some(i => !free.has(i)) || returnTrip.some(i => !free.has(i))) {
        stop();
        if (trapped) {
          const nearest = Array.from(free).sort((a, b) => distance(a, cell) - distance(b, cell));
          stand(nearest.find(hasExit) ?? nearest[0]);
        }
        pose(resting ? 'sleep' : 'idle', 1500);
      }
      canvas.dataset.cell = cell;
      refresh();
    }
    function react(action, tile) {
      if (reduced.matches || resting) return;
      splash = { at: time, cell: tile, water: action === 'watered' };
      if (!route.length && distance(tile, cell) <= 64) greet(tile, action === 'watered' ? 'happy' : 'sniff');
      refresh();
    }
    function quiet() {
      stop();
      splash = null;
      pose(resting ? 'sleep' : 'idle', 1800);
      refresh();
    }
    restButton.hidden = false;
    restButton.addEventListener('click', () => {
      resting = !resting;
      restButton.textContent = resting ? '叫醒它' : '歇一会';
      quiet();
      tell(resting ? '小狗睡着了。点「叫醒它」或陪它玩就会醒来。' : '小狗醒啦！');
    });
    reduced.addEventListener('change', quiet);
    document.addEventListener('visibilitychange', refresh);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    }).observe(canvas);
    return { update, react, play, get cell() { return cell; } };
  }
  window.GardenLife = { start };
})();
