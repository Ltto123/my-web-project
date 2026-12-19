// 只挂入口和本地足迹。图形、音频和工具面板均在首次使用时加载。
(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const page = document.body.dataset.page;
  const version = '?v=20261219w1';
  const resources = new Map();
  function load(path) {
    if (resources.has(path)) return resources.get(path);
    const job = new Promise((resolve, reject) => {
      const css = path.endsWith('.css');
      const node = document.createElement(css ? 'link' : 'script');
      node.onload = resolve;
      node.onerror = () => { resources.delete(path); node.remove(); reject(new Error(path)); };
      if (css) { node.rel = 'stylesheet'; node.href = path + version; }
      else node.src = path + version;
      document.head.append(node);
    });
    resources.set(path, job);
    return job;
  }
  async function sound() {
    await load('games/sound/sound-catalog.js');
    await load('games/sound/sound-core.js');
    return window.LttoSound;
  }
  const names = { physics:'拆开网页', weather:'杭州天气窗', card:'文字特效与明信片', trail:'我的足迹',
    history:'建站时间线', fog:'雾面玻璃', cat:'网页小猫', pixel:'像素小人', inspect:'开发者视图', terminal:'命令行' };
  const footprint = id => safeStorage.setItem('ltto.visit.' + id, String(Date.now()));
  if (page) footprint(page);
  const fab = document.createElement('button');
  fab.id = 'play-open'; fab.type = 'button'; fab.setAttribute('aria-haspopup','dialog');
  fab.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M10 3Q9 11 2 12q7 1 8 9 1-8 8-9-7-1-8-9ZM19 2v7M15.5 5.5h7"/></svg>互动';
  const note = document.createElement('div');
  note.className = 'play-note'; note.setAttribute('role','status'); note.hidden = true;
  document.body.append(fab,note);
  let noteTimeout;
  function notify(text) {
    note.textContent = text; note.hidden = false; clearTimeout(noteTimeout);
    noteTimeout = setTimeout(() => { note.hidden = true; },3200);
  }
  // 暂停弹窗下的主页动画，并保留访客原来的动效设置。
  function syncBackground() {
    const covered = Boolean($('dialog[open]'));
    if (document.body.classList.contains('play-covered') === covered) return;
    document.body.classList.toggle('play-covered',covered);
    document.dispatchEvent(new Event('play-visibility'));
  }
  function dialog(title,kind,content) {
    const d = document.createElement('dialog');
    d.className = 'play-dialog play-' + kind;
    d.setAttribute('aria-label',title);
    d.innerHTML = '<div class="play-heading"><h2></h2><button type="button" class="play-close" aria-label="关闭">×</button></div>' + content;
    d.querySelector('h2').textContent = title;
    d.querySelector('.play-close').onclick = () => d.close();
    d.addEventListener('click', e => {
      if (e.target !== d) return;
      const r = d.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close();
    });
    d.addEventListener('close', () => { d.remove(); syncBackground(); },{ once:true });
    document.body.append(d); d.showModal(); syncBackground();
    return d;
  }
  const icons = {
    physics:'<g transform="rotate(-14 34 30)"><rect x="8" y="10" width="50" height="38" rx="3"/><path d="M8 20h50M14 15h2m4 0h2m4 0h2M15 28h23M15 34h14"/></g><circle cx="73" cy="16" r="8"/><path d="M57 32l24 14-11 2-5 11z"/>',
    weather:'<circle cx="31" cy="24" r="13"/><path d="M31 3v4M10 24h4M16 9l3 3M47 9l-3 3M17 40l-3 3M37 42q-11 0-9-10 2-8 11-8 9-21 28-7 5 5 5 10 16 2 10 12-2 3-7 3zM45 48l-4 8m17-8-4 8m17-8-4 8"/>',
    card:'<rect x="9" y="8" width="73" height="46" rx="3"/><path d="M9 43l17-16 10 9 10-12 12 13M58 8v46m7-18h10m-10 7h10M65 15h10v12H65z"/><circle cx="24" cy="19" r="4"/>'
  };
  function menu() {
    if (busy || lookup || $('dialog[open]') || document.body.matches('.dialog-open,.vocab-focus-mode')) return;
    const captions = ['拖动栏目，试试失重和倒放','看西湖晴雨，给整页换天气','写一句话，做成有声卡片'];
    const top = Object.keys(icons).map((id,i) => '<button data-play="'+id+'"><svg aria-hidden="true" viewBox="0 0 92 64">'+icons[id]+'</svg><span><b>'+names[id]+'</b><small>'+captions[i]+'</small></span></button>').join('');
    const more = ['fog','cat','pixel','trail','history','inspect','terminal'].map(id =>
      '<button data-play="'+id+'">'+([window.LttoExtras?.active,window.LttoCompanions?.active].includes(id) ? '关闭' : '')+names[id]+'<span aria-hidden="true">↗</span></button>').join('');
    const d = dialog('互动实验室','menu','<div class="play-feature">'+top+'</div><div class="play-links">'+more+'<a href="/lab">游戏与休闲<span>↗</span></a></div><p class="play-hint">按 Alt + J 打开互动菜单，按 Esc 退出。</p>');
    d.addEventListener('click',e => {
      const item = e.target.closest('[data-play]');
      if (item) { d.close(); open(item.dataset.play); }
    });
  }
  fab.onclick = menu;
  if (page === 'home' || page === 'lab') {
    const quick = document.createElement('div'); quick.className = 'play-quick';
    quick.innerHTML = '<button data-play="physics">拆开网页</button><button data-play="weather">杭州天气窗</button><button data-play="card">做明信片</button><button data-play="menu">更多互动 ↗</button>';
    quick.onclick = e => { const id = e.target.dataset.play; if (id) id === 'menu' ? menu() : open(id); };
    if (page === 'lab') $('.lab-direct-title').after(quick);
    else {
      const place = () => {
        if (UIcopy.plain) $('.plain-cover-text').append(quick);
        else $('#journal').prepend(quick);
      };
      place(); document.addEventListener('copy-changed',place);
    }
  }
  let busy = false, pendingShare = false, lookup;
  const actions = {
    physics:['physics','LttoPhysics'], weather:['weather','LttoWeather'], card:['card','LttoCard'],
    fog:['extras','LttoExtras'], pixel:['companions','LttoCompanions'], cat:['companions','LttoCompanions'],
    inspect:['extras','LttoExtras'], terminal:['extras','LttoExtras'], trail:['trail','LttoTrail'], history:['trail','LttoTrail']
  };
  async function open(id, data = {}) {
    if (busy || lookup || !Object.hasOwn(actions,id) || document.body.classList.contains('vocab-focus-mode')) return;
    if (id === 'weather' && window.LttoWeather?.active && !data.postcard) {
      if (!data.resume) window.LttoWeather.open(data);
      return;
    }
    busy = true;
    const [file, moduleName] = actions[id];
    const trigger = document.activeElement;
    const reader = data.postId && $('[data-blog-detail]');
    const restore = () => {
      syncBackground();
      fab.hidden = false;
      if (trigger?.isConnected && !trigger.closest('[inert], dialog:not([open])')) trigger.focus({preventScroll:true});
    };
    try {
      window.LttoWeather?.close();
      window.LttoPhysics?.close();
      if (window.LttoExtras?.active !== id) window.LttoExtras?.close();
      if (window.LttoCompanions?.active !== id) window.LttoCompanions?.close();
      fab.setAttribute('aria-busy','true');
      const files = ['js','css'].map(ext => 'playground/'+file+'.'+ext);
      if (id === 'weather') files.push('playground/weather-effects.js','playground/weather-scenes.js');
      await Promise.all(files.map(load));
      if (reader && !reader.isConnected) return;
      if (data.cardHash && location.hash !== data.cardHash) return;
      if (document.body.classList.contains('vocab-focus-mode') || (!reader && document.body.classList.contains('dialog-open'))) return;
      if (id === 'physics' || id === 'fog' || id === 'inspect') fab.hidden = true;
      window[moduleName].open({...data,id,onClose:restore});
      syncBackground();
      footprint(id);
    } catch (error) {
      restore(); notify('没能打开，请刷新后重试。'); console.error(error);
    } finally {
      busy = false; fab.removeAttribute('aria-busy');
      if (pendingShare) { pendingShare = false; shared(); }
    }
  }
  window.LttoPlay = Object.freeze({open,menu,sound,dialog,notify,names,syncBackground});
  addEventListener('ltto-quote',event => open('card',event.detail));
  document.addEventListener('keydown',e => {
    if (!e.altKey || e.repeat || e.ctrlKey || e.metaKey || e.target.closest('input,textarea,select,[contenteditable],dialog') || document.body.matches('.dialog-open,.vocab-focus-mode')) return;
    const id = {KeyJ:'menu', KeyD:'inspect', Backquote:'terminal'}[e.code];
    if (!id) return;
    e.preventDefault();
    if (id === 'menu') menu(); else open(id);
  });
  async function shared() {
    lookup?.abort();
    lookup = null;
    const hash = location.hash;
    if (hash === '#play') {
      history.replaceState(history.state,'',location.pathname+location.search);
      menu(); return;
    }
    const weatherCard = hash.startsWith('#weather-card=');
    if (!weatherCard && hash !== '#weather' && !hash.startsWith('#card=') && !hash.startsWith('#c=')) return;
    if (busy) { pendingShare = true; return; }
    if ($('dialog[open]:not(#weather-shell)')) return;
    if ($('#weather-shell[open]') && hash !== '#weather') {
      if (!/^#(weather-card|c)=[A-Za-z0-9_-]{12}$/.test(hash) && !hash.startsWith('#card=')) return;
      window.LttoWeather?.close();
    }
    if (hash === '#weather') {
      history.replaceState(history.state,'',location.pathname+location.search);
      return open('weather');
    }
    if (hash.startsWith('#card=')) {
      // 旧卡片仍在本地解码，打开旧链接不会把原文发送到服务器。
      if (hash.length >= 2500) return notify('明信片链接不完整，请重新复制。');
      return open('card',{shared:hash.slice(6),cardHash:hash});
    }
    const code = hash.slice(weatherCard ? '#weather-card='.length : 3);
    if (!/^[A-Za-z0-9_-]{12}$/.test(code)) return notify('明信片链接不完整，请重新复制。');
    const controller = lookup = new AbortController();
    const showPending = setTimeout(() => notify('正在打开明信片…'),350);
    try {
      const result = await requestJson(API_BASE+(weatherCard ? '/api/v1/weather/cards/' : '/api/v1/postcards/')+code,{
        signal:controller.signal, timeout:10000, cache:'no-store'
      });
      if (controller.signal.aborted || location.hash !== hash || $('dialog[open]')) return;
      lookup = null;
      return open(weatherCard ? 'weather' : 'card',{shortCode:code,cardHash:hash,postcard:result.data});
    } catch {
      if (!controller.signal.aborted && location.hash === hash) {
        notify('没能打开明信片，请检查链接或刷新重试。');
      }
    } finally {
      clearTimeout(showPending);
      if (note.textContent === '正在打开明信片…') note.hidden = true;
      if (lookup === controller) lookup = null;
    }
  }
  addEventListener('hashchange',shared);
  function resumeWeather() {
    if (/^#(?:play$|weather$|weather-card=|card=|c=)/.test(location.hash)) return shared();
    // 在同一标签页翻篇时延续天气，首次来访不加载资源。
    try {
      if (sessionStorage.getItem('ltto.weather.active') && !window.LttoWeather?.active) open('weather',{resume:true});
    } catch { /* 禁止网页存储时只在本页生效。 */ }
  }
  resumeWeather();
  addEventListener('pageshow', e => { if (e.persisted) resumeWeather(); });
  if (page === 'vocab') {
    const study = new MutationObserver(() => {
      if (!document.body.classList.contains('vocab-focus-mode')) return;
      window.LttoExtras?.close();
      window.LttoCompanions?.close();
      $('.play-dialog[open]')?.close();
      window.LttoPhysics?.close();
    });
    study.observe(document.body,{attributes:true,attributeFilter:['class']});
  }
})();
