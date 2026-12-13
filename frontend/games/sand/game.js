(() => {
  'use strict';
  const canvas = document.getElementById('sand-canvas');
  const context = canvas.getContext('2d', { alpha: false });
  const motion = document.getElementById('motion-state');
  if (!context || !window.SandCore) {
    motion.textContent = '画布暂时无法打开，请换用较新的浏览器。';
    document.querySelectorAll('.sand-controls button, .sand-controls input, .sand-controls select').forEach(control => { control.disabled = true; });
    return;
  }
  const { MATERIAL: M, createWorld, createFrameClock } = window.SandCore;
  const world = createWorld(canvas.width, canvas.height);
  const clock = createFrameClock(30);
  const pixels = context.createImageData(world.width, world.height);
  const palette = new Uint8Array(7 * 2 * 3);
  const shell = document.querySelector('.sand-shell');
  const cursor = document.getElementById('sand-cursor');
  const pauseButton = document.getElementById('pause');
  const brush = document.getElementById('brush');
  const materialButtons = [...document.querySelectorAll('[data-material]')];
  const confirmation = document.getElementById('confirmation');
  const confirmButton = document.getElementById('confirm-action');
  const sceneNames = { oasis: '01 / 沙洲来信', hourglass: '02 / 沙漏时光', rain: '03 / 雨后阶梯' };
  const hints = () => ({
    0: UIcopy.text('橡皮 · 擦除画布上的材料', '橡皮 · 擦出一条新河道'), 1: '沙子 · 向下堆积，沉入水底', 2: '清水 · 流向低处，浇灌种子',
    3: '石墙 · 筑起堤岸，挡住沙水', 4: '火焰 · 点燃植物，遇水熄灭', 5: UIcopy.text('种子 · 遇水发芽', '种子 · 给它一点水，等一株新绿')
  });
  let material = M.SAND;
  let radius = Number(brush.value) - 1;
  let paused = false;
  let suspended = document.hidden;
  let dirty = true;
  let frame = 0;
  let pointerId = null;
  let drawing = false;
  let keyDrawing = false;
  let cursorX = Math.floor(world.width / 2);
  let cursorY = Math.floor(world.height / 3);
  let lastX = cursorX;
  let lastY = cursorY;
  let pendingAction = null;
  let confirmOrigin = null;

  let lastStatus = motion.textContent;
  let blankScene = false;
  const idleStatus = () => UIcopy.text('画面已静止', '静下来啦');
  function showSceneName(scene) {
    blankScene = scene === 'clear';
    document.getElementById('scene-name').textContent = blankScene ? UIcopy.text('空白画布', '空白画布 / 由你开始') : sceneNames[scene];
  }
  function setStatus(value) {
    lastStatus = value;
    const text = typeof value === 'function' ? value() : value;
    if (motion.textContent !== text) motion.textContent = text;
  }
  function syncCursor() {
    cursor.style.left = `${(cursorX + .5) / world.width * 100}%`;
    cursor.style.top = `${(cursorY + .5) / world.height * 100}%`;
    cursor.style.width = `${(radius * 2 + 1) / world.width * 100}%`;
    cursor.style.height = `${(radius * 2 + 1) / world.height * 100}%`;
  }
  function readPalette() {
    const style = getComputedStyle(shell);
    const probe = document.createElement('canvas');
    probe.width = probe.height = 1;
    const probeContext = probe.getContext('2d', { willReadFrequently: true });
    const properties = ['--sand-sky', '--sand-grain', '--sand-water', '--sand-stone', '--sand-fire', '--sand-seed', '--sand-plant'];
    properties.forEach((property, type) => {
      probeContext.fillStyle = style.getPropertyValue(property).trim();
      probeContext.fillRect(0, 0, 1, 1);
      const color = probeContext.getImageData(0, 0, 1, 1).data;
      for (let shade = 0; shade < 2; shade++) for (let channel = 0; channel < 3; channel++) {
        palette[(type * 2 + shade) * 3 + channel] = Math.max(0, Math.min(255, color[channel] + (type && shade ? -12 : 0)));
      }
    });
  }
  function render() {
    const data = pixels.data;
    for (let i = 0; i < world.cells.length; i++) {
      const shade = ((i * 13 + Math.floor(i / world.width) * 7) % 11) < 3 ? 1 : 0;
      const color = (world.cells[i] * 2 + shade) * 3;
      const offset = i * 4;
      data[offset] = palette[color]; data[offset + 1] = palette[color + 1]; data[offset + 2] = palette[color + 2]; data[offset + 3] = 255;
    }
    context.imageSmoothingEnabled = false;
    context.putImageData(pixels, 0, 0);
    dirty = false;
  }
  function stopLoop() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    clock.sleep();
  }
  function wake() {
    if (suspended || document.hidden) return;
    clock.wake();
    if (!frame) frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    frame = 0;
    if (suspended || document.hidden) { stopLoop(); return; }
    if (!clock.due(now)) { frame = requestAnimationFrame(tick); return; }
    let changed = false;
    if (!paused) {
      if (drawing || keyDrawing) changed = world.paint(cursorX, cursorY, material, radius) > 0;
      changed = world.step() || changed;
    }
    if (dirty || changed) render();
    if (!paused && changed) { setStatus('正在流动'); frame = requestAnimationFrame(tick); }
    else { stopLoop(); setStatus(paused ? '已暂停' : idleStatus); }
  }
  function pause(value) {
    paused = value;
    drawing = false;
    keyDrawing = false;
    pauseButton.textContent = paused ? '继续' : '暂停';
    pauseButton.setAttribute('aria-pressed', String(paused));
    if (paused) { stopLoop(); if (dirty) render(); setStatus('已暂停'); }
    else { setStatus('正在流动'); wake(); }
  }
  function paintLine(x, y) {
    const length = Math.max(Math.abs(x - lastX), Math.abs(y - lastY), 1);
    let added = 0;
    for (let n = 0; n <= length; n++) added += world.paint(Math.round(lastX + (x - lastX) * n / length), Math.round(lastY + (y - lastY) * n / length), material, radius);
    lastX = x; lastY = y;
    if (added) { dirty = true; wake(); }
  }
  function selectMaterial(value) {
    material = value;
    for (const button of materialButtons) button.setAttribute('aria-pressed', String(Number(button.dataset.material) === material));
    document.getElementById('material-hint').textContent = hints()[material];
  }
  document.addEventListener('copy-changed', () => {
    selectMaterial(material);
    if (pendingAction) showConfirmationText(pendingAction);
    setStatus(lastStatus);
    if (blankScene) showSceneName('clear');
  });
  function position(event) {
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((event.clientX - rect.left) / rect.width * world.width);
    const y = Math.floor((event.clientY - rect.top) / rect.height * world.height);
    if (x < 0 || y < 0 || x >= world.width || y >= world.height) return false;
    cursorX = x; cursorY = y;
    cursor.hidden = false;
    syncCursor();
    return true;
  }
  function releasePointer(event) {
    if (event && pointerId !== null && event.pointerId !== pointerId) return;
    if (pointerId !== null && canvas.hasPointerCapture(pointerId)) canvas.releasePointerCapture(pointerId);
    drawing = false;
    pointerId = null;
  }
  function closeConfirmation() {
    confirmation.hidden = true;
    pendingAction = null;
    if (confirmOrigin) confirmOrigin.focus({ preventScroll: true });
  }
  function askReplacement(action, origin) {
    pause(true);
    pendingAction = action;
    confirmOrigin = origin;
    showConfirmationText(action);
    confirmation.hidden = false;
    document.getElementById('cancel-action').focus({ preventScroll: true });
  }
  function showConfirmationText(action) {
    document.getElementById('confirm-message').textContent = action === 'clear' ? UIcopy.text('确定清空画布？画布上的内容会全部删除。', '要清空这张画布吗？现在的风景会消失。') : UIcopy.text('确定载入新场景？当前画布会被替换。', '换入新场景吗？现在的风景会被替换。');
    confirmButton.textContent = action === 'clear' ? '确定清空' : '确定换入';
  }

  materialButtons.forEach(button => button.addEventListener('click', () => selectMaterial(Number(button.dataset.material))));
  brush.addEventListener('input', () => {
    radius = Number(brush.value) - 1;
    document.getElementById('brush-value').textContent = brush.value;
    syncCursor();
  });
  pauseButton.addEventListener('click', () => pause(!paused));
  document.getElementById('step').addEventListener('click', () => { pause(true); world.step(); render(); setStatus(() => UIcopy.text('已模拟一步 · 暂停中', '已走一步 · 暂停中')); });
  document.getElementById('clear').addEventListener('click', event => askReplacement('clear', event.currentTarget));
  document.getElementById('load-scene').addEventListener('click', event => askReplacement(document.getElementById('scene').value, event.currentTarget));
  document.getElementById('cancel-action').addEventListener('click', closeConfirmation);
  confirmButton.addEventListener('click', () => {
    const action = pendingAction;
    closeConfirmation();
    if (!action) return;
    if (action === 'clear') world.clear();
    else world.loadScene(action);
    showSceneName(action);
    dirty = true;
    render();
    pause(false);
  });

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || pointerId !== null || suspended || !position(event)) return;
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    pointerId = event.pointerId;
    drawing = true;
    canvas.setPointerCapture(pointerId);
    lastX = cursorX; lastY = cursorY;
    paintLine(cursorX, cursorY);
  });
  canvas.addEventListener('pointermove', event => {
    if (pointerId !== null && pointerId !== event.pointerId) return;
    if (!position(event)) return;
    if (drawing) paintLine(cursorX, cursorY);
  });
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);
  canvas.addEventListener('lostpointercapture', () => { pointerId = null; drawing = false; });
  canvas.addEventListener('pointerleave', () => { if (!drawing && document.activeElement !== canvas) cursor.hidden = true; });
  canvas.addEventListener('focus', () => { cursor.hidden = false; syncCursor(); });
  canvas.addEventListener('blur', () => { keyDrawing = false; cursor.hidden = true; });
  canvas.addEventListener('keydown', event => {
    const distance = event.shiftKey ? 5 : 1;
    let moved = true;
    if (event.key === 'ArrowLeft') cursorX = Math.max(0, cursorX - distance);
    else if (event.key === 'ArrowRight') cursorX = Math.min(world.width - 1, cursorX + distance);
    else if (event.key === 'ArrowUp') cursorY = Math.max(0, cursorY - distance);
    else if (event.key === 'ArrowDown') cursorY = Math.min(world.height - 1, cursorY + distance);
    else moved = false;
    if (moved) {
      event.preventDefault(); syncCursor();
      if (keyDrawing) paintLine(cursorX, cursorY);
      return;
    }
    if (event.code === 'Space' || event.key === 'Enter') {
      event.preventDefault();
      keyDrawing = true;
      lastX = cursorX; lastY = cursorY;
      paintLine(cursorX, cursorY);
    } else if (/^[1-6]$/.test(event.key)) { selectMaterial([M.SAND, M.WATER, M.WALL, M.FIRE, M.SEED, M.EMPTY][Number(event.key) - 1]); }
  });
  window.addEventListener('keyup', event => { if (event.code === 'Space' || event.key === 'Enter') keyDrawing = false; });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !confirmation.hidden) closeConfirmation(); });
  function suspend() {
    suspended = true;
    releasePointer();
    pause(true);
    stopLoop();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend();
    else { suspended = false; setStatus(paused ? '已暂停 · 点继续接着玩' : idleStatus); }
  });
  window.addEventListener('pagehide', suspend);
  window.addEventListener('pageshow', () => { suspended = document.hidden; if (!suspended && paused) setStatus('已暂停 · 点继续接着玩'); });
  window.addEventListener('blur', () => { keyDrawing = false; releasePointer(); });
  new MutationObserver(() => { readPalette(); render(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-appearance', 'data-tone'] });

  world.loadScene('oasis');
  readPalette();
  render();
  pauseButton.setAttribute('aria-pressed', 'false');
  if (suspended) pause(true);
  else wake();
})();
