/* 时间与天气只预览本页，所有动效与资源在退出时一并释放。 */
(() => {
  'use strict';
  if (window.LttoWeather) return;
  const soundBase = new URL('../games/sound/', document.currentScript.src);
  const html = document.documentElement, body = document.body;
  const seasons = {
    spring: ['春天', 27, 14, 0, 0],
    summer: ['夏天', 0, 42, 0, 0],
    autumn: ['秋天', 0, 28, 62, 0],
    winter: ['冬天', 0, 10, 0, 62],
    art: ['花园', 0, 18, 25, 0]
  };
  const fields = {
    rain: ['降雨', 'M6 15H5a4 4 0 0 1 0-8 7 7 0 0 1 13.5 1A3.5 3.5 0 0 1 19 15h-1M9 14l-3 6m8-6-3 6m6-3-1.5 3'],
    wind: ['风力', 'M3 8h9a3 3 0 1 0-3-3M2 12h17a3 3 0 1 0-2.9-4M4 16h10a3 3 0 1 1-3 3'],
    leaves: ['落叶', 'M5 17C0 4 15 8 20 3q2 20-13 16M3 21l12-10'],
    snow: ['积雪', 'M12 2v20M3 7l18 10M3 17L21 7M9 4l3 3 3-3M9 20l3-3 3 3M3 11l4-2-1-4M21 11l-4-2 1-4M3 13l4 2-1 4M21 13l-4 2 1 4']
  };
  const keys = Object.keys(fields);
  const icon = path => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
  const clock = h => [Math.floor(h), Math.round(h % 1 * 60)].map(n => String(n).padStart(2, '0')).join(':');
  let session;

  function controls() {
    return `<div class="weather-head">
      <strong>时间与天气</strong>
      <button type="button" id="weather-fold" aria-expanded="true" aria-controls="weather-tools">收起</button>
      <button type="button" id="weather-close" aria-label="退出并恢复原来的外观" title="退出并恢复原来的外观">退出</button>
    </div>
    <div id="weather-tools">
      <div class="weather-landscape">
        <svg aria-hidden="true" viewBox="0 0 320 88" preserveAspectRatio="none">
          <path class="weather-stars" d="M9 45h2m34-37h2m44 27h2m-9-16h2m24-12h2m17 16h2m6 22h2m40-13h2m18-19h2m23 23h2m15-25h2m28 14h2m-10 7h2m30-24h2m17 28h2" />
          <g id="weather-orb"><circle r="22" opacity=".14"/><circle r="15" opacity=".24"/><circle r="10"/></g>
          <path class="weather-ridge" d="M0 55L43 43 66 49 130 32 173 43 203 40 257 51 309 36 320 40V88H0Z"/>
          <path class="weather-hills" d="M0 47Q40 62 82 56T158 60Q198 57 253 41L300 47 320 42V88H0"/>
          <g class="weather-bank">
            <path d="M0 54Q84 78 207 62T320 48V88H0Z" />
            <defs><path id="weather-pine" d="M0 0L-4 10H-2L-6 17H-3L-8 24H-1V28H1V24H8L3 17H6L2 10H4Z"/></defs>
            <use href="#weather-pine" x="270" y="32"/><use href="#weather-pine" transform="translate(256 45) scale(.65)"/>
            <use href="#weather-pine" transform="translate(282 37) scale(.7)"/><use href="#weather-pine" transform="translate(308 19) scale(1.2)"/>
          </g>
        </svg>
        <label for="weather-time">时间 <output id="weather-clock" for="weather-time"></output></label>
      </div>
      <input id="weather-time" type="range" min="0" max="24" step=".25" aria-label="时间">
      <div class="weather-scale" aria-hidden="true"><span>0 时</span><span>6 时</span><span>12 时</span><span>18 时</span><span>24 时</span></div>
      <div class="weather-switch" role="group" aria-label="选择季节或花园">
        ${Object.entries(seasons).map(([key, [name]]) =>
          `<button type="button" data-weather-season="${key}" aria-pressed="false">${name}</button>`).join('')}
      </div>
      <div class="weather-mix"><span>天气强度</span><button id="weather-clear" type="button">全部调到零</button></div>
      ${Object.entries(fields).map(([key, [label, glyph]]) => `<div class="weather-slider">
        <label for="weather-${key}">${icon(glyph)}${label}</label>
        <input type="range" id="weather-${key}" min="0" max="100" step="1">
        <output id="weather-${key}-level" for="weather-${key}"></output>
      </div>`).join('')}
      <div class="weather-sound">
        <button type="button" id="weather-audio" aria-pressed="false" disabled>播放声音</button>
        <span id="weather-tracks" role="status">声音会随天气变化</span>
      </div>
    </div>`;
  }

  // 明暗切换沿用网页原有主题。挂载前保存设置，预览期间不写 localStorage。
  function applyTone(dark) {
    if (body.classList.contains('dark-theme') === dark) return;
    const tone = dark ? 'dark' : 'light', button = document.querySelector('#theme-btn');
    body.classList.toggle('dark-theme', dark);
    html.dataset.tone = html.style.colorScheme = tone;
    if (button) {
      button.textContent = dark ? '浅色' : '深色';
      button.setAttribute('aria-pressed', String(dark));
      button.setAttribute('aria-label', dark ? '切换至浅色主题' : '切换至深色主题');
    }
    document.dispatchEvent(new CustomEvent('tone-changed', { detail: { tone } }));
  }

  function lighting(s) {
    const hour = s.hour, night = hour < 6 || hour >= 18;
    const phase = ((hour + 6) % 12) / 12;
    const height = Math.sin(phase * Math.PI);
    const warmth = Math.pow(1 - height, 1.5);
    const time = clock(hour);
    s.el('time').setAttribute('aria-valuetext', time);
    s.el('clock').textContent = time;
    s.el('orb').setAttribute('transform', `translate(${16 + phase * 288} ${48 - height * 29})`);
    s.panel.style.setProperty('--weather-sunset', warmth * 100 + '%');
    s.sky.style.setProperty('--weather-x', (phase * 100) + '%');
    s.sky.style.setProperty('--weather-y', (26 - height * 24) + '%');
    s.sky.style.setProperty('--weather-warm', warmth.toFixed(3));
    s.sky.style.setProperty('--weather-angle', (90 + phase * 180) + 'deg');
    s.previewing = true;
    applyTone(night);
    s.previewing = false;
  }

  // 只取一个季节底声和至多两个最明显的天气声，拖动时合并多次切换。
  function recipe(s) {
    const { wind, rain, leaves, snow } = s.level;
    const night = s.hour < 6 || s.hour >= 18;
    const base = night
      ? { spring: 'frogs', summer: 'crickets', autumn: 'owl', winter: 'fire', art: 'crickets' }
      : { spring: 'birds', summer: BlogAppearance.summerScene === 'meadow' ? 'birds' : 'ocean',
          autumn: 'woodpecker', winter: 'fire', art: s.hour < 10 ? 'birds' : 'river' };
    const layers = [['rain', rain], ['footsteps-snow', snow * .46], ['footsteps-leaves', leaves * .55], ['wind', wind * .78]];
    const tracks = { [base[s.season]]: 56 };
    for (const [id, volume] of layers.sort((a, b) => b[1] - a[1]).slice(0, 2)) {
      if (volume > 0) tracks[id] = Math.max(8, Math.round(volume));
    }
    return { master: 48, tracks };
  }

  function soundLabel(s, state = s.engine?.state) {
    const label = s.el('tracks'), button = s.el('audio');
    const on = state === 'playing' || state === 'starting';
    button.setAttribute('aria-pressed', String(on));
    button.textContent = on ? '暂停声音' : state === 'error' ? '重试播放' : '播放声音';
    const names = s.sound?.CATALOG.filter(sound => s.mix.tracks[sound.id]).map(sound => sound.name).join('、');
    const partial = state === 'playing' && Object.keys(s.mix.tracks).some(id => s.engine?.failed.has(id));
    const message = state === 'error' ? '加载失败，请重试' : state === 'starting' ? '正在加载录音…' :
      partial ? '部分录音加载失败' :
      state === 'unsupported' ? '浏览器不支持播放' : names || '声音会随天气变化';
    if (message !== label.textContent) label.textContent = message;
  }

  function updateMix(s) {
    clearTimeout(s.mixTimer);
    s.mix = recipe(s);
    soundLabel(s);
    if (s.engine?.desired) s.mixTimer = setTimeout(() => s.engine.setMix(s.mix), 150);
  }

  async function prepareSound(s) {
    const button = s.el('audio');
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) { soundLabel(s, 'unsupported'); return; }
    button.disabled = true;
    try {
      s.sound = await window.LttoPlay.sound();
      if (s !== session) return;
      soundLabel(s);
      button.disabled = false;
      button.onclick = () => {
        if (document.hidden) return;
        if (!s.engine) s.engine = new s.sound.SoundEngine({
          cacheBudgetBytes: 4 * 1024 * 1024,
          createContext() {
            try { return new Context({ latencyHint: 'playback', sampleRate: 32000 }); }
            catch { return new Context(); }
          },
          fetchAudio: (url, options) => fetch(new URL(url, soundBase), options),
          onState: state => { if (s === session) soundLabel(s, state); },
          onTrack: (_, status) => { if (s === session && status === 'error') soundLabel(s); }
        });
        if (s.engine.desired) { s.engine.pause(); return; }
        s.engine.setMix(s.mix);
        s.engine.play();
      };
    } catch {
      if (s !== session) return;
      s.el('tracks').textContent = '声音加载失败';
      button.textContent = '重新加载';
      button.disabled = false;
      button.onclick = () => prepareSound(s);
    }
  }

  // 雪沿缓存卡片的文档坐标。滚动时只移动画布中的雪，不逐帧查询卡片布局。
  function snowEdges(s) {
    const selector = '.plain-landscape,.blog-card,.lab-game,.botanical-workbench,.vocab-set-card,.world-link,.resource-card,.personal-card,.publish-form-container';
    const edges = [];
    for (const item of document.querySelectorAll(selector)) {
      const rect = item.getBoundingClientRect();
      if (rect.width > 100 && rect.height > 45) {
        const inset = Math.min(rect.width / 3, Math.max(15, parseFloat(getComputedStyle(item).borderTopLeftRadius)));
        edges.push([rect.left + scrollX + inset, rect.top + scrollY, rect.width - inset - 15]);
        if (edges.length === 64) break;
      }
    }
    return edges;
  }

  function paintSnow(s, ctx, amount) {
    if (!s.edges) s.edges = snowEdges(s);
    const h = .65 + amount * .065;
    ctx.lineWidth = .7;
    ctx.fillStyle = 'rgba(248,252,255,.91)';
    ctx.strokeStyle = 'rgba(112,155,192,.45)';
    for (const [left, top, w] of s.edges) {
      const x = left - scrollX, y = top - scrollY;
      if (y < 1 || y > s.height + 10) continue;
      ctx.beginPath();
      ctx.moveTo(x, y + 1);
      ctx.quadraticCurveTo(x + w * .13, y - 2 * h, x + w * .29, y - h);
      ctx.bezierCurveTo(x + w * .6, y - .1 * h, x + w * .79, y - 2.4 * h, x + w, y + 1);
      ctx.quadraticCurveTo(x + .85 * w, y + h, x + .44 * w, y + 1);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
    }
  }

  function draw(s) {
    const ctx = s.ctx, { width: w, height: h, tick: t, level } = s;
    const dark = body.classList.contains('dark-theme');
    const density = Math.min(1, Math.sqrt(w * h) / 840);
    const wind = level.wind * .01;
    ctx.clearRect(0, 0, w, h);
    if (level.snow) paintSnow(s, ctx, level.snow);
    const count = { rain: 114, snow: 94, leaves: 34, wind: 10 };
    for (const key of keys) {
      const limit = level[key] * .01 * count[key] * density;
      if (!limit) continue;
      if (key === 'rain' || key === 'wind') {
        ctx.lineWidth = key === 'rain' ? 1.25 : 1.7;
        ctx.strokeStyle = dark ? 'rgba(202,233,255,.52)' : 'rgba(38,97,142,.45)';
        ctx.beginPath();
      }
      if (key === 'snow') {
        ctx.fillStyle = 'rgba(250,253,255,.95)';
        ctx.strokeStyle = 'rgba(143,184,208,.64)';
        ctx.lineWidth = .8;
        ctx.beginPath();
      }
      for (let i = 0; i < limit; i++) {
        const { x: u, y: v, z } = s.seeds[i];
        const cycle = t * (.55 + z), drift = Math.sin(cycle + u * 27);
        const x = (u * (w + 220) + cycle * wind * (key === 'rain' ? 265 : 125)) % (w + 220) - 110;
        if (key === 'wind') {
          const y = h * v + drift * 8;
          ctx.moveTo(x - 41, y);
          ctx.bezierCurveTo(x - 9, y + 11, x - 7, y - 8, x + 32, y);
        } else if (key === 'rain') {
          const y = (v * (h + 50) + cycle * 365) % (h + 50) - 25;
          const line = 8 + 11 * z;
          ctx.moveTo(x, y); ctx.lineTo(x + line * wind * .73, y + line);
        } else if (key === 'snow') {
          const y = (u * (h + 30) + cycle * 42) % (h + 30) - 15;
          const sx = ((v * (w + 50) + cycle * wind * 79) % (w + 50)) - 25 + drift * 13;
          const r = 1.1 + z * 2.4;
          ctx.moveTo(sx + r, y);
          ctx.arc(sx, y, r, 0, Math.PI * 2);
        } else {
          const y = (v * (h + 48) + cycle * 54) % (h + 48) - 24;
          ctx.save();
          ctx.translate(x + drift * 19, y);
          ctx.rotate(cycle + u * 18);
          ctx.scale(.65 + z * .7, .55 + .5 * drift);
          ctx.fillStyle = s.season === 'autumn' ? (z > .4 ? 'rgba(202,93,25,.82)' : 'rgba(231,157,54,.87)') :
            (z > .4 ? 'rgba(83,142,90,.8)' : 'rgba(191,149,75,.85)');
          ctx.beginPath();
          ctx.moveTo(-8, 0); ctx.quadraticCurveTo(-1, -8, 9, 0); ctx.quadraticCurveTo(-1, 8, -8, 0);
          ctx.fill(); ctx.restore();
        }
      }
      if (key === 'snow') ctx.fill();
      if (key !== 'leaves') ctx.stroke();
    }
  }

  function refresh(s) {
    cancelAnimationFrame(s.frame);
    s.frame = 0;
    if (!s.ctx || document.hidden || session !== s) return;
    const still = s.reduced.matches || body.classList.contains('garden-motion-off') || body.classList.contains('dialog-open');
    const clear = !keys.some(key => s.level[key]);
    const step = now => {
      if (now - s.lastFrame >= 40 || !s.lastFrame) {
        // 限制每秒最多 25 帧。后台恢复时不追赶遗漏的帧。
        s.tick += s.lastFrame ? Math.min(80, now - s.lastFrame) / 1000 : 0;
        s.lastFrame = now;
        draw(s);
      }
      s.frame = still || clear ? 0 : requestAnimationFrame(step);
    };
    s.lastFrame = 0;
    s.frame = requestAnimationFrame(step);
  }

  function resize(s) {
    const canvas = s.canvas;
    s.width = innerWidth; s.height = innerHeight;
    // 高分屏也将画布控制在约 1.2 百万像素以内。
    const scale = Math.min(1.5, devicePixelRatio, Math.sqrt(1200000 / (innerWidth * innerHeight)));
    canvas.width = Math.ceil(innerWidth * scale);
    canvas.height = Math.ceil(innerHeight * scale);
    s.ctx?.setTransform(scale, 0, 0, scale, 0, 0);
    s.edges = null;
    refresh(s);
  }

  function levels(s, values) {
    keys.forEach((key, i) => {
      const input = s.el(key);
      if (values) input.value = values[i];
      s.level[key] = input.valueAsNumber;
      s.el(key + '-level').textContent = input.value + '%';
    });
    if (!s.level.snow) s.edges = null;
    s.sky.style.setProperty('--weather-rain', s.level.rain / 100);
    updateMix(s);
    refresh(s);
  }

  function selectSeason(s, name) {
    s.season = name;
    s.previewing = true;
    if (BlogAppearance.current !== name) BlogAppearance.apply(name, false);
    s.previewing = false;
    s.edges = null;
    s.panel.querySelectorAll('[data-weather-season]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.weatherSeason === name));
    });
    levels(s, seasons[name].slice(1));
  }

  function fold(s, collapsed) {
    s.el('tools').hidden = collapsed;
    s.el('fold').textContent = collapsed ? '展开' : '收起';
    s.el('fold').setAttribute('aria-expanded', String(!collapsed));
    s.panel.classList.toggle('weather-folded', collapsed);
  }

  function open({ season, onClose } = {}) {
    if (session) {
      fold(session, false);
      if (Object.hasOwn(seasons, season)) selectSeason(session, season);
      return;
    }
    const panel = document.createElement('aside'), sky = document.createElement('div');
    panel.id = 'weather-panel';
    panel.setAttribute('aria-label', '时间与天气');
    panel.innerHTML = controls();
    sky.id = 'weather-sky';
    sky.setAttribute('aria-hidden', 'true');
    const canvas = document.createElement('canvas');
    sky.append(canvas);
    body.append(sky, panel);
    const date = new Date();
    const s = session = {
      panel, sky, canvas, ctx: canvas.getContext('2d'), onClose,
      el: key => panel.querySelector('#weather-' + key),
      original: { season: BlogAppearance.current, dark: body.classList.contains('dark-theme') },
      controller: new AbortController(), reduced: matchMedia('(prefers-reduced-motion: reduce)'),
      hour: date.getHours() + Math.floor(date.getMinutes() / 15) / 4, level: {}, tick: 0,
      seeds: Array.from({ length: 114 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random() }))
    };
    const signal = s.controller.signal;
    s.el('time').value = s.hour;
    s.el('time').oninput = e => {
      s.hour = e.target.valueAsNumber;
      lighting(s); updateMix(s); refresh(s);
    };
    for (const key of keys) s.el(key).oninput = () => levels(s);
    for (const button of panel.querySelectorAll('[data-weather-season]')) {
      button.onclick = () => selectSeason(s, button.dataset.weatherSeason);
    }
    s.el('clear').onclick = () => levels(s, [0, 0, 0, 0]);
    s.el('close').onclick = close;
    s.el('fold').onclick = () => fold(s, !s.el('tools').hidden);
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || event.defaultPrevented || body.classList.contains('dialog-open') ||
          body.classList.contains('vocab-focus-mode') || document.querySelector('dialog[open]')) return;
      close();
    }, { signal });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && s.engine?.desired) s.engine.pause('hidden');
      refresh(s);
    }, { signal });
    // 另一标签页或站内设置主动调整时，应用新偏好，退出时不抢回旧值。
    document.addEventListener('appearance-changed', () => {
      if (!s.previewing) { s.original.season = BlogAppearance.current; close(); }
    }, { signal });
    document.addEventListener('tone-changed', () => {
      if (!s.previewing) { s.original.dark = body.classList.contains('dark-theme'); close(); }
    }, { signal });
    document.addEventListener('summer-scene-changed', () => updateMix(s), { signal });
    s.reduced.addEventListener('change', () => refresh(s), { signal });
    window.addEventListener('pagehide', close, { signal });
    window.addEventListener('resize', () => resize(s), { signal });
    window.addEventListener('scroll', () => { if (!s.frame && s.level.snow) refresh(s); }, { signal, passive: true });
    s.observer = new MutationObserver(() => {
      if (body.classList.contains('vocab-focus-mode')) { close(); return; }
      s.edges = null;
      refresh(s);
    });
    s.observer.observe(body, { attributes: true, attributeFilter: ['class'] });
    const main = document.querySelector('main');
    if (main && window.ResizeObserver) {
      s.layout = new ResizeObserver(() => { s.edges = null; refresh(s); });
      s.layout.observe(main);
    }
    lighting(s);
    selectSeason(s, Object.hasOwn(seasons, season) ? season : BlogAppearance.current);
    resize(s);
    prepareSound(s);
    s.el('time').focus({ preventScroll: true });
  }

  function close() {
    const s = session;
    if (!s) return;
    session = null;
    s.controller.abort();
    s.observer.disconnect(); s.layout?.disconnect();
    cancelAnimationFrame(s.frame);
    clearTimeout(s.mixTimer);
    s.engine?.destroy();
    s.panel.remove(); s.sky.remove();
    if (BlogAppearance.current !== s.original.season) BlogAppearance.apply(s.original.season, false);
    applyTone(s.original.dark);
    s.onClose?.();
  }

  window.LttoWeather = Object.freeze({ open, close, get active() { return !!session; } });
})();
