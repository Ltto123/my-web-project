/* 只有操作、回到页面或外观变化时重绘；空闲时不运行渲染循环。 */
(() => {
  'use strict';
  const Core = window.GardenCore;
  const byId = id => document.getElementById(id);
  const canvas = byId('garden-canvas');
  const context = canvas.getContext('2d');
  const grid = byId('garden-grid');
  const palette = byId('garden-palette');
  const status = byId('garden-status');
  let storage = null;
  try { storage = window.localStorage; } catch (_) { /* 无存储时仍然可以照料小院。 */ }
  const session = Core.openGarden({ storage });
  let state = session.state;
  let mode = 'place';
  let selectedType = 'mint';
  let currentCell = 0;
  let unlocks = Core.getUnlocks(window.Arcade);
  const cells = [];
  const paletteItems = [];
  const stageNames = ['小芽', '舒叶', '茂盛'];
  const modeLabels = { water: '浇水', remove: '移除', place: '放置' };
  const resetPanel = byId('garden-reset-confirm');
  const resetButton = byId('garden-reset');
  // 网页小猫只是来串门，不占物品名额，放东西时它会自己让开。
  let guest = -1;
  function findGuestSpot(start) {
    const size = Core.WIDTH*Core.HEIGHT;
    for (let i=0;i<size;i++) {
      const cell = (start+i)%size;
      if (!state.items.some(item=>item.y*Core.WIDTH+item.x===cell)) return cell;
    }
    return -1;
  }
  function welcomeCat() {
    guest = findGuestSpot(20);
    const move = document.createElement('button');
    move.type = 'button';
    move.className = 'arcade-button';
    move.id = 'garden-move-cat';
    move.textContent = '叫小猫换个位置';
    const describe = () => '小猫在第 ' + (Math.floor(guest/Core.WIDTH)+1) + ' 行第 ' + (guest%Core.WIDTH+1) + ' 列睡觉。这里仍然可以放东西。';
    move.addEventListener('click',()=>{
      guest = findGuestSpot(guest+1);
      render();
      setNotice(describe);
    });
    byId('refresh-growth').after(move);
    render();
    if (!currentNotice) setNotice(describe);
  }

  function colors() {
    const style = getComputedStyle(document.body);
    const read = name => style.getPropertyValue(name).trim();
    const accent = read('--arcade-accent');
    return {
      bg: read('--arcade-bg'), surface: read('--arcade-surface'), ink: read('--arcade-ink'),
      line: read('--arcade-line'), muted: read('--arcade-muted'), accent,
      soft: read('--arcade-accent-soft'), leaf: read('--season-leaf') || accent,
      petal: read('--season-petal') || read('--arcade-warm'),
      gold: read('--season-gold') || read('--arcade-warm'),
      sky: read('--season-sky') || read('--arcade-surface'),
      deep: read('--season-deep') || accent
    };
  }

  function drawItem(ctx, type, x, y, stage, color) {
    const rect = (left, top, width, height, fill) => {
      ctx.fillStyle = fill;
      ctx.fillRect(x + left, y + top, width, height);
    };
    ctx.save();
    ctx.globalAlpha = .12;
    rect(7, 27, 20, 3, color.ink);
    ctx.globalAlpha = 1;
    if (type === 'stone') {
      rect(4, 4, 14, 7, color.muted); rect(6, 4, 10, 2, color.surface);
      rect(12, 14, 16, 7, color.muted); rect(14, 14, 12, 2, color.surface);
      rect(5, 24, 13, 6, color.muted); rect(7, 24, 9, 2, color.surface);
    } else if (type === 'chair') {
      rect(7, 6, 3, 22, color.deep); rect(23, 6, 3, 22, color.deep);
      rect(8, 7, 17, 4, color.gold); rect(8, 13, 17, 3, color.gold);
      rect(6, 20, 21, 4, color.gold); rect(8, 24, 3, 5, color.deep); rect(22, 24, 3, 5, color.deep);
    } else if (type === 'table') {
      rect(7, 17, 3, 12, color.deep); rect(23, 17, 3, 12, color.deep);
      rect(4, 12, 25, 8, color.deep); rect(4, 11, 25, 5, color.gold);
      rect(11, 7, 6, 6, color.surface); rect(17, 8, 3, 3, color.surface); rect(13, 7, 3, 1, color.deep);
      rect(23, 7, 1, 4, color.muted); rect(24, 4, 1, 3, color.muted);
    } else if (type === 'lamp') {
      ctx.globalAlpha = .2; rect(4, 2, 25, 21, color.gold); ctx.globalAlpha = 1;
      rect(15, 16, 3, 13, color.deep); rect(10, 27, 13, 3, color.deep);
      rect(10, 5, 13, 13, color.deep); rect(12, 7, 9, 9, color.gold);
      rect(8, 4, 17, 3, color.deep); rect(14, 1, 5, 3, color.deep); rect(15, 9, 3, 5, color.surface);
    } else if (type === 'coast') {
      rect(5, 25, 24, 5, color.deep); rect(7, 23, 20, 3, color.gold);
      rect(7, 10, 20, 11, color.sky); rect(10, 7, 14, 16, color.sky);
      rect(12, 9, 2, 9, color.petal); rect(17, 8, 2, 13, color.petal);
      rect(22, 10, 2, 8, color.petal); rect(10, 20, 14, 3, color.petal);
      rect(14, 22, 6, 3, color.gold);
    } else {
      const isTree = type === 'tree';
      if (!isTree) {
        rect(10, 23, 13, 3, color.gold); rect(12, 26, 9, 4, color.deep);
        rect(12, 23, 9, 1, color.ink);
      } else {
        rect(14, 19, 5, 10, color.deep); rect(10, 28, 13, 2, color.gold);
      }
      if (stage === 0) {
        rect(15, 18, 2, 6, color.deep); rect(11, 17, 5, 3, color.leaf); rect(17, 15, 5, 3, color.leaf);
      } else if (isTree) {
        const offset = stage === 1 ? 4 : 0;
        rect(8 + offset / 2, 8 + offset, 18 - offset, 13 - offset, color.deep);
        rect(5 + offset, 10 + offset, 23 - 2 * offset, 7, color.leaf);
        rect(10 + offset / 2, 4 + offset, 14 - offset, 11 - offset / 2, color.leaf);
        rect(11 + offset, 5 + offset, 5, 3, color.soft);
      } else if (type === 'flower') {
        rect(15, 10, 2, 14, color.deep); rect(9, 16, 7, 3, color.leaf); rect(17, 18, 7, 3, color.leaf);
        if (stage === 2) {
          rect(12, 4, 7, 5, color.petal); rect(8, 8, 16, 5, color.petal); rect(12, 12, 7, 4, color.petal);
          rect(13, 8, 5, 5, color.gold); rect(14, 9, 2, 2, color.surface);
        } else { rect(12, 9, 7, 5, color.petal); rect(14, 8, 3, 2, color.gold); }
      } else {
        rect(15, 8, 2, 16, color.deep);
        rect(7, 16, 9, 5, color.leaf); rect(17, 12, 9, 5, color.leaf);
        rect(11, 9, 6, 5, color.leaf);
        if (stage === 2) {
          rect(5, 8, 8, 6, color.leaf); rect(18, 4, 8, 6, color.leaf);
          rect(13, 3, 5, 7, color.deep); rect(17, 19, 8, 4, color.leaf);
          rect(7, 9, 4, 2, color.soft); rect(20, 5, 4, 2, color.soft);
        }
      }
    }
    ctx.restore();
  }

  function draw(now) {
    const color = colors();
    if (context) {
      context.setTransform(3, 0, 0, 3, 0, 0);
      context.imageSmoothingEnabled = false;
      context.fillStyle = color.soft;
      context.fillRect(0, 0, 256, 192);
      for (let y = 0; y < Core.HEIGHT; y++) {
        for (let x = 0; x < Core.WIDTH; x++) {
          context.globalAlpha = (x + y) % 2 === 0 ? .22 : .12;
          context.fillStyle = color.surface;
          context.fillRect(x * 32, y * 32, 32, 32);
          context.globalAlpha = .23;
          context.fillStyle = color.leaf;
          const offset = (x * 7 + y * 13) % 17;
          context.fillRect(x * 32 + 4 + offset, y * 32 + 27, 1, 2);
          context.fillRect(x * 32 + 6 + offset, y * 32 + 26, 1, 3);
        }
      }
      context.globalAlpha = 1;
      for (const item of state.items) drawItem(context, item.type, item.x * 32, item.y * 32, Core.growthStage(item, now), color);
      if (guest>=0) window.LttoCompanions.drawGuest(context, guest%Core.WIDTH*32, Math.floor(guest/Core.WIDTH)*32, color.accent);
    }
    for (const { icon, type } of paletteItems) {
      const ctx = icon.getContext('2d');
      if (!ctx) continue;
      ctx.setTransform(3, 0, 0, 3, 0, 0);
      ctx.clearRect(0, 0, 32, 32);
      ctx.imageSmoothingEnabled = false;
      drawItem(ctx, type, 0, 0, 2, color);
    }
  }

  function storageNote() {
    const label = byId('garden-storage');
    if (session.status === 'memory') label.textContent = '浏览器存储不可用。你仍可照料小院，但刷新或离开后，本次布置可能不会保留。';
    else if (session.notice === 'recovered') label.textContent = '原存档无法读取，已恢复初始小院。此后的布置会自动保存在本浏览器。';
    else if (session.notice === 'invalid') label.textContent = '忽略了一份无法读取的外部存档，当前有效布置已保留。操作仍会自动保存这份有效布置。';
    else if (session.notice === 'cleared') label.textContent = '浏览器中的小院存档已清除，现显示初始布置。下一次操作会重新保存。';
    else label.textContent = '已自动保存在此浏览器，不需要登录。清除浏览器数据会移除小院存档。';
  }

  function operationLabel() {
    return mode === 'place' ? `放置${Core.TYPES[selectedType].label}` : modeLabels[mode];
  }

  function render() {
    const now = Date.now();
    if (guest>=0) guest=findGuestSpot(guest);
    unlocks = Core.getUnlocks(window.Arcade);
    for (let i = 0; i < cells.length; i++) {
      const x = i % Core.WIDTH;
      const y = Math.floor(i / Core.WIDTH);
      const item = state.items.find(entry => entry.x === x && entry.y === y);
      const name = item ? Core.TYPES[item.type].label : i===guest ? '空地，小猫正在这里休息' : '空地';
      const stage = item && Core.TYPES[item.type].plant ? `，${stageNames[Core.growthStage(item, now)]}` : '';
      cells[i].setAttribute('aria-label', `第 ${y + 1} 行第 ${x + 1} 列，${name}${stage}。${operationLabel()}`);
      cells[i].title = `${name}${stage} · ${operationLabel()}`;
      cells[i].firstElementChild.textContent = name;
      cells[i].tabIndex = i === currentCell ? 0 : -1;
      cells[i].setAttribute('aria-selected', String(i === currentCell));
    }
    for (const { button, type, note } of paletteItems) {
      const definition = Core.TYPES[type];
      const available = !definition.unlock || unlocks[definition.unlock];
      button.disabled = !available;
      button.setAttribute('aria-pressed', String(mode === 'place' && type === selectedType));
      note.textContent = definition.unlock ? (available ? '已解锁' : type === 'lamp' ? '扫雷胜利后' : '骑行留纪录') : definition.plant ? UIcopy.text('可以浇水', '会慢慢长大') : UIcopy.text('装饰', '随心摆放');
    }
    for (const button of document.querySelectorAll('[data-mode]')) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    byId('garden-selection').textContent = `已选 · ${mode === 'place' ? Core.TYPES[selectedType].label : modeLabels[mode]}`;
    byId('garden-count').textContent = `${state.items.length} / ${Core.MAX_ITEMS} 件`;
    const plants = state.items.filter(item => Core.TYPES[item.type].plant);
    const grown = plants.filter(item => Core.growthStage(item, now) === 2).length;
    byId('garden-growth').textContent = plants.length ? `${plants.length} 株${UIcopy.text('植物', '绿意')} · ${grown} 株已长成` : UIcopy.text('还没有种植物', '空地也有空地的宁静');
    byId('lamp-condition').textContent = unlocks.lamp ? UIcopy.text('已解锁扫雷纪念灯。', '纪念灯已解锁 · 留给那一次扫雷胜利。') : '纪念灯：在扫雷中获得一次胜利。';
    byId('coast-condition').textContent = unlocks.coast ? UIcopy.text('已解锁骑行纪念物。', '海岸纪念物已解锁 · 记得那一段鹈鹕骑行。') : '海岸纪念物：留下鹈鹕骑行纪录。';
    storageNote();
    draw(now);
  }

  let currentNotice;
  function setNotice(describe) {
    currentNotice = describe;
    status.textContent = describe();
  }

  function apply(index, actionMode = mode) {
    currentCell = index;
    const x = index % Core.WIDTH;
    const y = Math.floor(index / Core.WIDTH);
    const outcome = session.act({ mode: actionMode, itemType: selectedType, x, y }, Date.now(), Core.getUnlocks(window.Arcade));
    state = session.state;
    const label = Core.TYPES[outcome.itemType]?.label || '';
    const selection = Core.TYPES[selectedType];
    setNotice(() => {
      const messages = {
        placed: `放好了${selection.label}。${selection.plant ? UIcopy.text('浇水可加快生长。', '浇一点水，看看它长大的样子。') : UIcopy.text('点「移除摆件」可以取下。', '小院又多了一点生活的模样。')}`,
        removed: `已移除${label}。这块空地可以重新安排了。`,
        watered: `${label}喝到了水，已经长大一阶段。`,
        empty: UIcopy.text('这里是空地，请先放置植物或摆件。', '这里还是空地。先选一个喜欢的摆件吧。'),
        occupied: `这里已经有${label}。选「移除摆件」腾出位置，再放新东西。`,
        'not-plant': `${label}不用浇水。给旁边的植物一点关照吧。`,
        grown: `${label}已经长成了，会一直好好待在这里。`,
        full: `小院已有 ${Core.MAX_ITEMS} 件摆件，留一点空地吧。移除一件后就能再放。`,
        locked: UIcopy.text('请查看「怎么解锁纪念物」。', '这件纪念物还没有解锁，可以在右侧查看条件。'),
        invalid: '这块地暂时不能操作，请重新选择。'
      };
      return `第 ${y + 1} 行第 ${x + 1} 列：${messages[outcome.code]}`;
    });
    render();
  }

  for (let y = 0; y < Core.HEIGHT; y++) {
    const row = document.createElement('div');
    row.className = 'garden-row';
    row.setAttribute('role', 'row');
    row.setAttribute('aria-rowindex', String(y + 1));
    for (let x = 0; x < Core.WIDTH; x++) {
      const button = document.createElement('button');
      const index = y * Core.WIDTH + x;
      button.type = 'button';
      button.className = 'garden-cell';
      button.setAttribute('role', 'gridcell');
      button.setAttribute('aria-colindex', String(x + 1));
      const text = document.createElement('span');
      text.className = 'garden-cell-text';
      button.append(text);
      button.addEventListener('click', () => apply(index));
      button.addEventListener('focus', () => {
        cells[currentCell].tabIndex = -1;
        cells[currentCell].setAttribute('aria-selected', 'false');
        currentCell = index;
        button.tabIndex = 0;
        button.setAttribute('aria-selected', 'true');
      });
      row.append(button);
      cells.push(button);
    }
    grid.append(row);
  }
  if (!context) byId('garden-canvas').parentElement.classList.add('no-canvas');

  for (const [type, definition] of Object.entries(Core.TYPES)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'garden-item';
    button.dataset.item = type;
    button.setAttribute('aria-pressed', 'false');
    if (definition.unlock) button.setAttribute('aria-describedby', type === 'lamp' ? 'lamp-condition' : 'coast-condition');
    const icon = document.createElement('canvas');
    icon.width = 96; icon.height = 96;
    icon.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    text.className = 'garden-item-text';
    const name = document.createElement('span');
    name.className = 'garden-item-label';
    name.textContent = definition.label;
    const note = document.createElement('span');
    note.className = 'garden-item-note';
    text.append(name, note);
    button.append(icon, text);
    button.addEventListener('click', () => {
      mode = 'place'; selectedType = type;
      setNotice(() => `已选${definition.label}。点一块空地，把它放进小院。`);
      render();
    });
    palette.append(button);
    paletteItems.push({ button, icon, note, type });
  }

  for (const button of document.querySelectorAll('[data-mode]')) {
    button.addEventListener('click', () => {
      mode = button.dataset.mode;
      setNotice(() => mode === 'water' ? UIcopy.text('点一下还在生长的植物，浇水一次长大一阶段。', '水壶准备好了。点一下还在生长的植物，让它长大一阶段。') : UIcopy.text('点一下要移除的植物或摆件。', '已选移除工具。点一下要收起的摆件，就会腾出空地。'));
      render();
    });
  }

  grid.addEventListener('keydown', event => {
    let x = currentCell % Core.WIDTH;
    let y = Math.floor(currentCell / Core.WIDTH);
    if (event.key === 'ArrowLeft') x = Math.max(0, x - 1);
    else if (event.key === 'ArrowRight') x = Math.min(Core.WIDTH - 1, x + 1);
    else if (event.key === 'ArrowUp') y = Math.max(0, y - 1);
    else if (event.key === 'ArrowDown') y = Math.min(Core.HEIGHT - 1, y + 1);
    else if (event.key === 'Home') { x = 0; if (event.ctrlKey) y = 0; }
    else if (event.key === 'End') { x = Core.WIDTH - 1; if (event.ctrlKey) y = Core.HEIGHT - 1; }
    else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); apply(currentCell); return; }
    else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); apply(currentCell, 'remove'); return; }
    else if (event.key === 'Escape') {
      event.preventDefault();
      const target = mode === 'place' ? paletteItems.find(item => item.type === selectedType).button : byId(mode === 'water' ? 'water-tool' : 'remove-tool');
      target.focus();
      return;
    } else return;
    event.preventDefault();
    cells[y * Core.WIDTH + x].focus();
  });

  byId('refresh-growth').addEventListener('click', () => {
    syncFromStorage();
    setNotice(() => UIcopy.text('已更新所有植物的生长进度。', '已经看过所有植物的长势。慢慢长大也很好，小院会一直在这里。'));
  });
  function closeReset() {
    resetPanel.hidden = true;
    resetButton.setAttribute('aria-expanded', 'false');
    resetButton.focus();
  }
  resetButton.addEventListener('click', () => {
    resetPanel.hidden = false;
    resetButton.setAttribute('aria-expanded', 'true');
    byId('reset-cancel').focus();
  });
  byId('reset-cancel').addEventListener('click', closeReset);
  byId('reset-accept').addEventListener('click', () => {
    state = session.reset();
    render();
    setNotice(() => UIcopy.text('已恢复初始布置。', '已经恢复最初的小院。今天也可以有新的布置。'));
    closeReset();
  });
  resetPanel.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeReset(); }
  });
  document.addEventListener('copy-changed', () => {
    render();
    if (currentNotice) status.textContent = currentNotice();
  });
  const observer = new MutationObserver(render);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-appearance', 'data-tone'] });
  function syncFromStorage() {
    state = session.refresh();
    render();
  }
  window.addEventListener('pageshow', syncFromStorage);
  window.addEventListener('focus', syncFromStorage);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncFromStorage(); });
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === Core.STORAGE_KEY) syncFromStorage();
    else if (event.key.startsWith('ltto.arcade.meta.')) render();
  });
  // 打开已有小院不重写整份存档，避免加载期间覆盖另一个页面的新操作。
  state = session.refresh(Date.now(), true);
  if (session.status === 'new' || session.status === 'recovered' || session.status === 'invalid') session.save(state);
  render();
  if (location.hash==='#guest=cat' && context) {
    const script = document.createElement('script');
    script.src = '../../playground/companions.js?v=20261213a';
    script.onload = welcomeCat;
    script.onerror = () => setNotice(()=> '小猫没能跟过来。刷新页面再试一次。');
    document.head.append(script);
  }
})();
