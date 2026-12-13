(() => {
  'use strict';
  const { SnakeGame, SPEEDS } = window.SnakeCore;
  const $ = id => document.getElementById(id);
  const canvas = $('board');
  const context = canvas.getContext('2d');
  const mode = $('mode'), speed = $('speed'), swipe = $('swipe');
  const toggle = $('toggle'), restart = $('restart');
  const status = $('status'), score = $('score'), best = $('best'), length = $('length');
  const overlay = $('overlay'), overlayTitle = $('overlay-title'), overlayNote = $('overlay-note');
  const directionButtons = [...document.querySelectorAll('[data-direction]')];
  const modeNames = { classic: '经典', wrap: '穿墙' };
  const speedNames = { slow: '慢速', normal: '标准', fast: '快速' };
  let storage;
  try { storage = window.localStorage; } catch (_) { storage = null; }
  const store = new window.SnakeStorage.SnakeStore(storage);
  const prefs = store.preferences();
  let game = SnakeGame.restore(store.readGame());
  const restored = !!game;
  if (!game) { game = new SnakeGame(prefs); store.clearGame(); }
  mode.value = game.mode;
  speed.value = game.speed;
  swipe.checked = prefs.swipe;
  let timer = null;
  let gesture = null;
  let colors;

  if (!context) {
    status.textContent = '当前浏览器无法绘制棋盘，请使用支持 Canvas 的浏览器。';
    toggle.disabled = restart.disabled = true;
    return;
  }

  function refreshColors() {
    const css = getComputedStyle(document.documentElement);
    colors = {
      body: css.getPropertyValue('--snake-body').trim(), head: css.getPropertyValue('--snake-head').trim(),
      food: css.getPropertyValue('--snake-food').trim(), leaf: css.getPropertyValue('--snake-food-leaf').trim(),
      eyes: css.getPropertyValue('--snake-eyes').trim()
    };
  }
  function draw() {
    const scale = canvas.width / game.size;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, game.size, game.size);
    for (let i = game.body.length - 1; i >= 0; i--) {
      const cell = game.body[i], x = cell % game.size, y = Math.floor(cell / game.size);
      context.fillStyle = i === 0 ? colors.head : colors.body;
      context.fillRect(x + 0.06, y + 0.06, 0.88, 0.88);
    }
    // 眼睛提示蛇头方向，不需要额外的图片资源。
    const x = game.body[0] % game.size, y = Math.floor(game.body[0] / game.size);
    const vertical = game.direction === 'up' || game.direction === 'down';
    const front = game.direction === 'up' || game.direction === 'left' ? 0.24 : 0.64;
    context.fillStyle = colors.eyes;
    for (const side of [0.25, 0.65]) context.fillRect(x + (vertical ? side : front), y + (vertical ? front : side), 0.13, 0.13);
    if (game.food !== null) {
      const fx = game.food % game.size + 0.5, fy = Math.floor(game.food / game.size) + 0.54;
      context.fillStyle = colors.food;
      context.beginPath(); context.arc(fx, fy, 0.30, 0, Math.PI * 2); context.fill();
      context.fillStyle = colors.leaf;
      context.fillRect(fx + 0.03, fy - 0.44, 0.10, 0.16);
    }
  }
  function resize() {
    const pixels = Math.round(canvas.getBoundingClientRect().width * Math.min(window.devicePixelRatio || 1, matchMedia('(pointer: coarse)').matches ? 1 : 1.5));
    if (pixels > 0 && canvas.width !== pixels) { canvas.width = pixels; canvas.height = pixels; }
    draw();
  }
  function storageNote() {
    $('storage-note').textContent = store.available
      ? '进度与最佳纪录保存在此浏览器；切到其他页面会自动暂停。'
      : '浏览器未允许保存：仍可正常游玩，本次纪录会暂存在当前页面。';
  }
  function save() {
    if (game.status === 'running' || game.status === 'paused') store.saveGame(game.snapshot());
    else store.clearGame();
    storageNote();
  }
  let lastMessage;
  function update(message) {
    const running = game.status === 'running';
    mode.disabled = speed.disabled = running;
    directionButtons.forEach(button => { button.disabled = !running; });
    toggle.textContent = running ? '暂停' : game.status === 'paused' ? '继续游戏' : game.status === 'ready' ? '开始游戏' : '再玩一局';
    score.textContent = game.score;
    best.textContent = store.best(game.mode, game.speed);
    length.textContent = '长度 ' + game.body.length + ' / 400';
    $('mode-badge').textContent = modeNames[game.mode] + ' · ' + speedNames[game.speed];
    canvas.parentElement.dataset.mode = game.mode;
    canvas.setAttribute('aria-label', '20乘20格贪吃蛇棋盘，本局已吃 ' + game.score + ' 颗食物');
    $('mode-help').textContent = game.mode === 'classic'
      ? '经典模式中，碰到边缘或自己的身体就结束。吃满棋盘即获胜。'
      : '穿墙模式中，越过边缘会从对面出现。仍需避开自己的身体，吃满棋盘即获胜。';
    overlay.hidden = running;
    const copy = {
      ready: [UIcopy.text('准备开始', '准备好拐弯了吗？'), UIcopy.text('点「开始游戏」后，用方向键或滑动转向。', '按「开始游戏」出发')],
      paused: [UIcopy.text('已暂停', '停一停，再继续'), '按「继续游戏」回到棋盘'],
      lost: [game.reason === 'wall' ? '碰到边缘了' : '碰到自己了', '这次吃到 ' + game.score + ' 颗，下局再来'],
      won: [UIcopy.text('已吃满棋盘，获胜！', '整张棋盘，都是你的'), '397 颗食物，满盘完成！']
    }[game.status];
    if (copy) { overlayTitle.textContent = copy[0]; overlayNote.textContent = copy[1]; }
    if (message) lastMessage = message;
    if (lastMessage) status.textContent = typeof lastMessage === 'function' ? lastMessage() : lastMessage;
    storageNote();
  }
  document.addEventListener('copy-changed', () => update());
  function stopTimer() {
    if (timer !== null) { clearTimeout(timer); timer = null; }
    gesture = null;
  }
  function publishBest() {
    store.record(game.mode, game.speed, game.score);
    // 公共脚本缺失或存储被禁用均不能影响游戏结束流程。
    try {
      window.Arcade?.recordBest({ value: game.score, label: game.score + ' 颗食物', mode: game.mode + '-' + game.speed, higherIsBetter: true });
    } catch (_) { /* 游戏内纪录仍然有效。 */ }
  }
  function schedule() {
    if (game.status === 'running' && timer === null) timer = setTimeout(tick, SPEEDS[game.speed]);
  }
  function tick() {
    timer = null;
    if (document.hidden) { pause('已切到后台，游戏自动暂停。'); return; }
    const result = game.step();
    if (result === 'eat') { store.record(game.mode, game.speed, game.score); save(); update(() => UIcopy.text('已吃到食物，长度增加一格。', '吃到一颗！继续给自己留条退路。')); }
    else if (result === 'lost' || result === 'won') {
      stopTimer(); publishBest(); save();
      update(result === 'won' ? '满盘胜利！这一局没有留下空格。' : '本局结束，吃到 ' + game.score + ' 颗食物。');
    }
    draw();
    schedule();
  }
  function pause(message = '已暂停，准备好后继续。') {
    stopTimer();
    if (game.status === 'running') {
      game.pause(); save(); update(message); draw();
    }
  }
  function reset(message = '新一局已准备好，按「开始游戏」出发。') {
    stopTimer();
    // 重开结束上一局；食物得分也已即时保留在游戏内。
    if (game.score > 0) publishBest();
    game = new SnakeGame({ mode: mode.value, speed: speed.value });
    store.setPreferences({ mode: mode.value, speed: speed.value, swipe: swipe.checked });
    save(); update(message); draw();
  }
  function startOrPause() {
    if (game.status === 'running') { pause(); return; }
    if (document.hidden) return;
    if (game.status === 'lost' || game.status === 'won') reset();
    stopTimer();
    game.start(); save(); update('正在前进。方向键、WASD 或触控转向。');
    canvas.focus({ preventScroll: true });
    schedule();
  }

  toggle.addEventListener('click', startOrPause);
  restart.addEventListener('click', () => reset());
  mode.addEventListener('change', () => reset('玩法已更改，新一局准备就绪。'));
  speed.addEventListener('change', () => reset('速度已更改，新一局准备就绪。'));
  swipe.addEventListener('change', () => {
    gesture = null;
    store.setPreferences({ mode: mode.value, speed: speed.value, swipe: swipe.checked });
    storageNote();
  });
  const keys = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right' };
  document.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.target.closest('input, select, textarea, a, [contenteditable="true"]')) return;
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (keys[key] && game.status === 'running') {
      event.preventDefault();
      if (!event.repeat) game.turn(keys[key]);
    } else if (key === 'p' || key === 'Escape' || (key === ' ' && !event.target.closest('button'))) {
      event.preventDefault();
      if (event.repeat) return;
      if (key === 'Escape') pause(); else startOrPause();
    }
  });
  for (const button of directionButtons) {
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      game.turn(button.dataset.direction);
    });
    // 键盘和辅助技术生成的 click 无 pointerdown。
    button.addEventListener('click', event => { if (event.detail === 0) game.turn(button.dataset.direction); });
  }
  canvas.addEventListener('pointerdown', event => {
    if (!swipe.checked || game.status !== 'running' || event.button !== 0 || !event.isPrimary) return;
    gesture = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (!gesture || event.pointerId !== gesture.id) return;
    const dx = event.clientX - gesture.x, dy = event.clientY - gesture.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 18) return;
    game.turn(Math.abs(dx) > Math.abs(dy) ? dx > 0 ? 'right' : 'left' : dy > 0 ? 'down' : 'up');
    // 每段达到阈值的手势消费一次，可在同一次触摸中连续拐弯。
    gesture.x = event.clientX; gesture.y = event.clientY;
  });
  const finishGesture = () => { gesture = null; };
  canvas.addEventListener('pointerup', finishGesture);
  canvas.addEventListener('pointercancel', finishGesture);
  canvas.addEventListener('lostpointercapture', finishGesture);
  document.addEventListener('visibilitychange', () => { if (document.hidden) pause('已切到后台，游戏自动暂停。'); });
  window.addEventListener('blur', () => pause('窗口失去焦点，游戏已暂停。'));
  window.addEventListener('pagehide', () => { pause(); save(); });
  window.addEventListener('pageshow', () => { resize(); update(); });
  window.addEventListener('storage', event => {
    if (event.key === 'ltto.arcade.snake.best.v1') { store.record(game.mode, game.speed, 0); update(); }
  });
  refreshColors();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resize).observe(canvas);
  else window.addEventListener('resize', resize);
  resize();
  update(restored ? () => UIcopy.text('已恢复进度，点「继续游戏」。', '已恢复上次进度，按「继续游戏」出发。') : '选好模式与速度，开始这一局。');
})();
