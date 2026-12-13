(function () {
  'use strict';
  const sound = window.LttoSound;
  const byId = id => document.getElementById(id);
  const catalog = sound.CATALOG;
  const categories = sound.CATEGORIES;
  const names = new Map(catalog.map(track => [track.id, track.name]));
  const categoryNames = new Map(categories.map(category => [category.id, category.name]));
  const cards = new Map();
  const lastLevels = new Map();
  const presetButtons = new Map();
  const categoryButtons = new Map();
  const copyMix = value => sound.normalizeMix(value);
  let mix = copyMix(sound.PRESETS.morning.mix);
  let presetId = 'morning';
  let categoryId = 'all';
  let selectedOnly = false;
  let soloId = null;
  let timerId = null;
  let timerDeadline = 0;
  let playing = false;
  let storage;
  try { storage = window.localStorage; } catch (_) { storage = null; }
  const stored = sound.loadSavedMix(storage);
  let savedMix = stored.mix;
  let restoredMix = false;
  const restoredMessage = () => UIcopy.text('已恢复保存的配方。', '已恢复你的配方，可以继续慢慢调整。');

  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }

  const artPaths = {
    rain: 'M21 27q-2-16 14-16q11-17 25-3q23-7 26 17q18 1 17 16H19q-15-9 2-14zM33 50l-9 14M56 50l-9 14M80 50l-9 14M99 50l-9 14',
    ocean: 'M9 40q20-21 40-4t39-1t25 2M9 55q20-17 40-2t39-1t25 2M14 69q17-13 35-2t37 0t25 0M43 20a15 15 0 0 1 30 0M58 1v-1M31 7l-4-4M85 7l4-4',
    wind: 'M9 24h65q25 0 25-12T81 6M20 39h74q25 0 16 17q-7 12-21 3M9 54h42q21 0 21 12T55 75M23 10h26M12 68h23',
    fire: 'M40 56Q20 39 39 19q-1 13 10 13q-3-22 14-30q-3 16 12 29q19 17-3 28M51 57q-13-10 5-25q-2 10 8 16q8 8-1 12M27 72l63-13M29 60l60 15',
    bird: 'M15 56q16-30 39-21q9-25 28-22l12 9-10 6q4 28-26 29L34 69l7-14M22 22q13 0 26 16M76 22h1M60 59v10M52 59v10',
    leaf: 'M29 66Q80 66 88 13Q36 9 29 66zM29 66l40-37M46 49l-3-16M58 38l15 1',
    bell: 'M30 56h60q-14-11-13-30q-1-14-17-14q-17 0-17 14q0 20-13 30zM51 64q9 12 18 0M58 7h4M21 23l-6 10M99 23l6 10',
    book: 'M15 16q24-7 45 9q22-16 45-9v47q-26-8-45 8q-20-16-45-8zM60 25v46M26 30q13-2 23 5M26 42q13-2 23 5M71 35q13-7 23-5M71 47q13-7 23-5',
    water: 'M59 7Q18 48 40 67q20 18 41-1Q101 47 59 7zM44 48q-4 12 9 16',
    room: 'M20 65V28l40-19 40 19v37M13 65h94M38 32h44v20H38zM60 32v20M48 65V52M72 65V52',
    keys: 'M12 22h96v42H12zM23 33h8M42 33h8M61 33h8M80 33h8M29 44h8M48 44h8M67 44h8M86 44h8M36 55h44',
    cat: 'M30 51V16l18 13q12-4 24 0l18-13v35q-2 21-30 21T30 51M44 45h2M74 45h2M55 54h10l-5 5zM60 59q-5 8-11 1M60 59q5 8 11 1M36 55l-19-4M36 62l-19 3M84 55l19-4M84 62l19 3',
    train: 'M34 12h52q7 0 7 9v33H27V21q0-9 7-9zM36 22h48v18H36zM60 22v18M39 47h2M79 47h2M35 54v8M85 54v8M36 64l-9 11M84 64l9 11M35 69h50',
    boat: 'M18 49h86L89 66H34zM60 8v40M66 14l27 27H66zM54 21L34 41h20zM14 73q12-8 24 0t24 0t24 0t24 0',
    clock: 'M60 9a30 30 0 1 0 0 60a30 30 0 1 0 0-60M60 18v22l15 9M60 62v-3M36 39h4M80 39h4',
    wave: 'M14 40h11l7-16 11 34 11-46 12 58 11-42 9 24 7-12h13'
  };
  const artByTrack = {
    river: 'water', thunder: 'rain', birds: 'bird', crickets: 'leaf', seagulls: 'bird', frogs: 'leaf', owl: 'bird',
    keyboard: 'keys', typewriter: 'keys', paper: 'book', chimes: 'bell', bowl: 'bell',
    'water-drops': 'water', 'boiling-water': 'water', bubbles: 'water',
    'footsteps-gravel': 'leaf', 'footsteps-snow': 'leaf', 'footsteps-leaves': 'leaf', cafe: 'room',
    'rain-window': 'rain', 'rain-tent': 'rain', woodpecker: 'bird', 'water-pour': 'water', writing: 'book'
  };

  function trackArt(track) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'sound-track-art'); svg.setAttribute('viewBox', '0 0 120 80'); svg.setAttribute('aria-hidden', 'true');
    const kind = Object.hasOwn(artPaths, track.id) ? track.id : (artByTrack[track.id] || 'wave');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', artPaths[kind]); svg.append(path);
    return svg;
  }

  function describePreset(preset) {
    return Object.entries(preset.mix.tracks).filter(([, level]) => level > 0)
      .map(([id]) => names.get(id)).join('、');
  }

  function buildLibrary() {
    for (const [index, [id, preset]] of Object.entries(sound.PRESETS).entries()) {
      const button = element('button', 'sound-preset'); button.type = 'button'; button.dataset.preset = id; button.setAttribute('aria-pressed', 'false');
      const text = element('span');
      const detail = element('small', '', preset.description || '选中以后，还可以慢慢调整。');
      detail.dataset.plain = describePreset(preset);
      text.append(element('strong', '', preset.name), detail);
      const mark = element('span', 'sound-preset-mark', '↗'); mark.setAttribute('aria-hidden', 'true');
      button.append(element('span', 'sound-recipe-index', String(index + 1).padStart(2, '0')), text, mark);
      button.addEventListener('click', () => { exitSolo(false); mix = copyMix(preset.mix); renderMix(id); });
      byId('preset-list').append(button); presetButtons.set(id, button);
    }
    for (const category of [{ id: 'all', name: '全部声音' }, ...categories]) {
      const button = element('button', 'sound-category', category.name); button.type = 'button'; button.dataset.category = category.id;
      button.setAttribute('aria-pressed', String(category.id === categoryId));
      button.addEventListener('click', () => {
        categoryId = category.id;
        for (const [key, item] of categoryButtons) item.setAttribute('aria-pressed', String(key === categoryId));
        applyFilters();
      });
      byId('category-list').append(button); categoryButtons.set(category.id, button);
    }
    for (const track of catalog) {
      const card = element('article', 'sound-track'); card.dataset.track = track.id;
      const info = element('div', 'sound-track-info'); const heading = element('h3');
      const label = element('label', '', track.name); label.htmlFor = `${track.id}-level`; heading.append(label);
      info.append(heading, element('p', '', track.description));
      const output = element('output', '', '0%'); output.id = `${track.id}-value`; output.htmlFor = `${track.id}-level`;
      const slider = element('input'); slider.id = `${track.id}-level`; slider.dataset.level = track.id;
      slider.type = 'range'; slider.min = '0'; slider.max = '100'; slider.step = '1'; slider.value = '0'; slider.setAttribute('aria-valuetext', '0%');
      slider.addEventListener('input', () => { mix.tracks[track.id] = sound.clampLevel(Number(slider.value)); renderMix(null, false); });
      slider.addEventListener('change', applyFilters);
      const actions = element('div', 'sound-track-actions');
      const toggle = element('button', 'sound-track-toggle', '加入'); toggle.type = 'button'; toggle.dataset.toggle = track.id;
      toggle.setAttribute('aria-label', `加入${track.name}`); toggle.setAttribute('aria-pressed', 'false');
      toggle.addEventListener('click', () => {
        const previous = mix.tracks[track.id]; mix.tracks[track.id] = previous > 0 ? 0 : (lastLevels.get(track.id) || 45);
        if (selectedOnly && previous > 0 && soloId !== track.id) byId('selected-filter').focus();
        renderMix(null);
      });
      const solo = element('button', 'sound-track-solo', '单独试听'); solo.type = 'button'; solo.dataset.solo = track.id;
      solo.setAttribute('aria-label', `单独试听${track.name}`); solo.setAttribute('aria-pressed', 'false');
      solo.addEventListener('click', () => {
        if (soloId === track.id) exitSolo();
        else {
          soloId = track.id; engine.setSolo(soloId); renderSolo(); applyFilters();
          if (mix.master === 0) showMutedNotice(); else engine.play();
        }
      });
      const retry = element('button', 'sound-track-retry', '重试'); retry.type = 'button'; retry.hidden = true;
      retry.setAttribute('aria-label', `重新加载${track.name}`); retry.addEventListener('click', () => engine.retry(track.id));
      const state = element('span', 'sound-track-state'); state.id = `${track.id}-status`; state.setAttribute('role', 'status'); state.setAttribute('aria-live', 'polite');
      actions.append(toggle, solo, retry, state); card.append(trackArt(track), info, output, slider, actions);
      byId('track-list').append(card); cards.set(track.id, { card, output, slider, toggle, solo, retry, state });
    }
    byId('library-summary').dataset.plain = `${catalog.length} 种声音`;
    byId('library-summary').textContent = `${catalog.length} 种声音，随你组合。`;
  }

  function applyFilters() {
    const query = byId('sound-search').value.trim().normalize('NFKC').toLocaleLowerCase();
    let visible = 0;
    for (const track of catalog) {
      const searchable = `${track.name} ${track.description} ${categoryNames.get(track.category) || ''} ${track.id}`.normalize('NFKC').toLocaleLowerCase();
      const match = (categoryId === 'all' || track.category === categoryId)
        && (!selectedOnly || mix.tracks[track.id] > 0 || soloId === track.id) && (!query || searchable.includes(query));
      cards.get(track.id).card.hidden = !match; if (match) visible++;
    }
    byId('filter-status').textContent = `${visible} 种声音${selectedOnly ? ' · 仅显示已选' : ''}${query ? ` · 搜索「${byId('sound-search').value.trim()}」` : ''}`;
    byId('empty-library').hidden = visible > 0;
    byId('empty-message').textContent = selectedOnly && !catalog.some(track => mix.tracks[track.id] > 0) && !soloId
      ? UIcopy.text('还没有选择声音。请从全部声音中添加。', '还没有加入声音。去全部声音里挑几种喜欢的。') : '这次没有找到声音，换个关键词或分类试试。';
  }

  function renderSolo() {
    byId('solo-panel').hidden = !soloId; byId('dock-solo').hidden = !soloId;
    byId('solo-status').textContent = soloId ? `单独试听：${names.get(soloId)}。你的混音配方仍在。` : '';
    for (const [id, card] of cards) {
      const active = id === soloId; card.solo.setAttribute('aria-pressed', String(active));
      card.solo.setAttribute('aria-label', active ? `结束试听${names.get(id)}，回到混音` : `单独试听${names.get(id)}`);
      card.solo.textContent = active ? '回到混音' : '单独试听'; card.card.classList.toggle('is-solo', active);
    }
    byId('clear-mix').disabled = !soloId && !catalog.some(track => mix.tracks[track.id] > 0);
    renderDock();
  }

  function exitSolo(pauseIfEmpty = true) {
    if (!soloId) return;
    soloId = null; engine.setSolo(null); renderSolo(); applyFilters();
    if (pauseIfEmpty && !catalog.some(track => mix.tracks[track.id] > 0)) engine.pause('empty');
  }

  function renderDock() {
    byId('dock-title').textContent = soloId ? `试听 · ${names.get(soloId)}` : (presetId ? sound.PRESETS[presetId].name : UIcopy.text('自定义混音', '我的此刻'));
    const count = catalog.filter(track => mix.tracks[track.id] > 0).length; const state = byId('sound-state').textContent;
    byId('dock-status').textContent = soloId ? state : `${state} · 已选 ${count} 种`;
  }

  function renderScene(preset, count) {
    byId('scene-title').textContent = preset ? sound.PRESETS[preset].name : UIcopy.text('自定义混音', '我的此刻');
    byId('scene-description').textContent = preset ? UIcopy.text(describePreset(sound.PRESETS[preset]), sound.PRESETS[preset].description || '一点一点，调出自己的安静。') : count ? `已选 ${count} 种声音，可单独调节音量。` : '从下面挑一种声音，开始新的配方。';
    byId('scene-number').textContent = preset ? `${String(Object.keys(sound.PRESETS).indexOf(preset) + 1).padStart(2, '0')} / ${String(presetButtons.size).padStart(2, '0')}` : UIcopy.text('已自定义', '属于你的配方');
  }

  function renderMix(preset, filter = true) {
    presetId = preset;
    byId('master-level').value = mix.master; byId('master-level').setAttribute('aria-valuetext', `${mix.master}%`); byId('master-value').value = `${mix.master}%`;
    let count = 0;
    for (const track of catalog) {
      const value = mix.tracks[track.id] || 0; const card = cards.get(track.id);
      if (value > 0) { count++; lastLevels.set(track.id, value); }
      card.slider.value = value; card.slider.setAttribute('aria-valuetext', `${value}%`); card.output.value = `${value}%`;
      card.toggle.textContent = value > 0 ? UIcopy.text('移除', '已加入') : '加入'; card.toggle.setAttribute('aria-label', `${value > 0 ? '移除' : '加入'}${track.name}`);
      card.toggle.setAttribute('aria-pressed', String(value > 0)); card.card.classList.toggle('is-selected', value > 0);
      const scene = byId(`scene-${track.id}`); if (scene) scene.style.opacity = String(value / 100);
    }
    for (const [id, button] of presetButtons) button.setAttribute('aria-pressed', String(id === preset));
    renderScene(preset, count);
    byId('selected-count').textContent = count; byId('clear-mix').disabled = count === 0 && !soloId;
    engine.setMix(mix);
    if (count === 0 && !soloId && (engine.state === 'playing' || engine.state === 'starting')) engine.pause('empty');
    if (filter) applyFilters(); renderDock();
    if (mix.master === 0 && (engine.state === 'playing' || engine.state === 'starting')) showMutedNotice();
    else if (mix.master > 0 && byId('play-status').dataset.muted === 'true') {
      delete byId('play-status').dataset.muted;
      renderState(engine.state);
    }
  }

  function renderTrack(id, state) {
    const card = cards.get(id); if (!card) return;
    card.card.dataset.audioState = state;
    card.state.textContent = state === 'loading' ? '加载中…' : state === 'error' ? '加载失败' : '';
    card.retry.hidden = state !== 'error';
  }

  function stopTimer() {
    if (timerId !== null) window.clearTimeout(timerId);
    timerId = null; timerDeadline = 0;
    const minutes = Number(byId('sleep-timer').value);
    byId('timer-status').textContent = minutes ? `下次播放 ${minutes} 分钟后停止。` : '随时可以暂停。';
  }

  function startTimer() {
    stopTimer();
    const minutes = Number(byId('sleep-timer').value);
    if (!minutes || !playing) return;
    timerDeadline = Date.now() + minutes * 60000;
    function tick() {
      const remaining = timerDeadline - Date.now();
      if (remaining <= 0) { engine.pause('timer'); return; }
      const seconds = Math.ceil(remaining / 1000);
      byId('timer-status').textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} 后停止`;
      timerId = window.setTimeout(tick, Math.min(1000, remaining));
    }
    tick();
  }

  let currentReason;
  function renderState(state, reason) {
    currentReason = reason;
    const wasPlaying = playing; playing = state === 'playing'; const active = playing || state === 'starting';
    const label = state === 'starting' ? '取消播放' : playing ? '暂停声音' : state === 'idle' ? UIcopy.text('开始播放', '开始聆听') : state === 'unsupported' ? '暂不支持' : UIcopy.text('继续播放', '继续聆听');
    for (const id of ['play-toggle', 'dock-play']) { byId(id).setAttribute('aria-pressed', String(active)); byId(id).disabled = state === 'unsupported'; }
    byId('play-symbol').textContent = active ? 'Ⅱ' : '▷'; byId('play-label').textContent = label; byId('dock-play').textContent = label;
    const labels = { idle: '尚未播放', starting: '准备中', playing: UIcopy.text('正在播放', '正在聆听'), paused: '已暂停', error: '未能播放', unsupported: '浏览器不支持' };
    byId('sound-state').textContent = labels[state] || '已暂停'; byId('sound-state').classList.toggle('is-playing', playing);
    const messages = {
      idle: UIcopy.text('点「开始播放」试听当前配方。', '点击播放，让声音轻轻进来。'), starting: '正在准备声音，再次点击可以取消。',
      playing: '声音正在播放，可以随时调整或单独试听。', paused: UIcopy.text('已暂停，当前混音已保留。', '声音已暂停，配方还在这里。'),
      hidden: UIcopy.text('切换页面后已暂停，点「继续播放」。', '切换页面后已暂停，点击继续聆听。'), pagehide: UIcopy.text('离开页面后已暂停，点「继续播放」。', '离开页面后已暂停，点击继续聆听。'),
      interrupted: UIcopy.text('播放中断，点「继续播放」。', '设备暂时中断了声音，点击继续聆听。'), timer: '定时结束，声音已暂停。配方已保留。',
      cleared: '已清空声音，挑几种重新开始吧。', empty: '先加入一种声音，再点击播放。',
      error: '声音暂时未能播放，请重新播放，或点声音卡片上的“重试”。',
      'load-error': '素材暂时未能加载，点声音卡片上的“重试”再试一次。',
      unsupported: '这个浏览器暂不支持播放，请换用新版 Chrome、Edge、Firefox 或 Safari。'
    };
    byId('play-status').textContent = messages[reason] || messages[state];
    delete byId('play-status').dataset.muted;
    if (playing && !wasPlaying) startTimer(); else if (!active) stopTimer();
    renderDock();
  }

  document.addEventListener('copy-changed', () => {
    renderScene(presetId, Number(byId('selected-count').textContent));
    applyFilters();
    if (restoredMix) byId('save-status').textContent = restoredMessage();
    for (const [id, card] of cards) {
      if (mix.tracks[id] > 0) card.toggle.textContent = UIcopy.text('移除', '已加入');
    }
    const muted = byId('play-status').dataset.muted === 'true';
    renderState(Context ? engine.state : 'unsupported', currentReason);
    if (muted) showMutedNotice();
  });

  const Context = window.AudioContext || window.webkitAudioContext;
  function createContext() {
    try { return new Context({ latencyHint: 'playback', sampleRate: 32000 }); }
    catch (_) { return new Context({ latencyHint: 'playback' }); }
  }
  const engine = new sound.SoundEngine({ createContext: Context ? createContext : null, onState: renderState, onTrack: renderTrack });

  function showMutedNotice() {
    byId('play-status').textContent = '总音量现在是 0，调高总音量后再聆听。';
    byId('play-status').dataset.muted = 'true';
    byId('filter-status').textContent = '总音量为 0，请到上方调高总音量。';
    byId('dock-status').textContent = '总音量为 0';
  }

  function togglePlay() {
    if (engine.state === 'playing' || engine.state === 'starting') engine.pause();
    else if (mix.master === 0) showMutedNotice();
    else if (!soloId && !catalog.some(track => mix.tracks[track.id] > 0)) {
      byId('play-status').textContent = '先加入一种声音，再点击播放。'; byId('filter-status').textContent = '先加入一种声音，再点击播放。';
    } else engine.play();
  }

  buildLibrary();
  for (const id of ['play-toggle', 'dock-play']) byId(id).addEventListener('click', togglePlay);
  for (const id of ['exit-solo', 'dock-solo']) byId(id).addEventListener('click', exitSolo);
  byId('master-level').addEventListener('input', event => { mix.master = sound.clampLevel(Number(event.target.value)); renderMix(null, false); });
  byId('sound-search').addEventListener('input', applyFilters);
  byId('selected-filter').addEventListener('click', () => {
    selectedOnly = !selectedOnly; byId('selected-filter').setAttribute('aria-pressed', String(selectedOnly)); applyFilters();
  });
  byId('reset-filters').addEventListener('click', () => {
    selectedOnly = false; categoryId = 'all'; byId('sound-search').value = ''; byId('selected-filter').setAttribute('aria-pressed', 'false');
    for (const [id, button] of categoryButtons) button.setAttribute('aria-pressed', String(id === 'all'));
    byId('sound-search').focus(); applyFilters();
  });
  byId('clear-mix').addEventListener('click', () => {
    exitSolo(); engine.pause('cleared'); mix = copyMix({ master: mix.master, tracks: {} }); renderMix(null);
    if (selectedOnly) byId('selected-filter').focus();
  });
  byId('sleep-timer').addEventListener('change', startTimer);
  byId('save-mix').addEventListener('click', () => {
    restoredMix = false;
    savedMix = copyMix(mix); const saved = sound.saveMix(storage, savedMix); byId('restore-mix').disabled = false;
    byId('save-status').textContent = saved ? '已保存这份配方。下次来到这里，点击“恢复我的配方”就能找回。' : '浏览器未允许本地保存，配方暂存于本页；仍可恢复，关闭页面后会丢失。';
  });
  byId('restore-mix').addEventListener('click', () => {
    if (!savedMix) return;
    exitSolo(false); mix = copyMix(savedMix); renderMix(null);
    restoredMix = catalog.some(track => mix.tracks[track.id] > 0);
    byId('save-status').textContent = restoredMix ? restoredMessage() : '已恢复空白配方，声音已暂停。可以重新挑选声音。';
  });
  function renderSaved(result) {
    restoredMix = false;
    savedMix = result.mix; byId('restore-mix').disabled = !savedMix;
    if (savedMix) byId('save-status').textContent = '这里留着一份你的声音配方，点击“恢复我的配方”即可找回。';
    else if (result.status === 'unavailable') byId('save-status').textContent = '浏览器未允许本地保存，仍可正常调音；本页保存的配方会在关闭页面后丢失。';
    else if (result.status === 'invalid') byId('save-status').textContent = '之前的配方无法读取。可以重新调配并保存一份。';
    else byId('save-status').textContent = '可以在这台设备上保存一份自己的声音配方。';
  }
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === sound.STORAGE_KEY || event.key === 'ltto.sound.v1') renderSaved(sound.loadSavedMix(storage));
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) engine.pause('hidden'); });
  window.addEventListener('pagehide', () => engine.pause('pagehide'));
  const observer = window.IntersectionObserver ? new IntersectionObserver(entries => {
    byId('sound-dock').hidden = entries[0].isIntersecting;
  }, { threshold: 0 }) : null;
  if (observer) observer.observe(document.querySelector('.sound-play-row'));
  renderSaved(stored); renderMix('morning'); renderSolo(); renderState(Context ? 'idle' : 'unsupported');
})();
