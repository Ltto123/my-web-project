/* A visitor's chosen world follows them without replacing the working page. */
(() => {
  if (window.BlogAppearance) return;
  const root = document.documentElement;
  const storageKey = 'blog_appearance';
  const choices = [
    { id: 'art', name: '艺术花园', english: 'THE ORIGINAL', detail: '让灵感，自由生长。', image: 'assets/utopia/botanical.webp' },
    { id: 'spring', name: '春日漫游', english: 'SPRING', detail: '柳梢新绿，花开满途。', image: 'assets/seasons/spring-v5.webp' },
    { id: 'summer', name: '夏日出走', english: 'SUMMER', detail: '海风、旷野和一口冰凉。', image: 'assets/seasons/sea.webp' },
    { id: 'autumn', name: '秋日拾光', english: 'AUTUMN', detail: '红叶落下，桂香经过。', image: 'assets/seasons/autumn-v2.webp' },
    { id: 'winter', name: '冬日围炉', english: 'WINTER', detail: '窗外有雪，手心有暖。', image: 'assets/seasons/winter-v2.webp' },
  ];
  const allowed = new Set(choices.map(choice => choice.id));
  const normalize = value => allowed.has(value) ? value : 'art';
  let current = normalize(root.dataset.appearance);
  const sceneKey = 'garden_summer_scene';
  function selectScene(value, persist = true) {
    const scene = value === 'meadow' ? 'meadow' : 'sea';
    if (root.dataset.summerScene === scene) return;
    root.dataset.summerScene = scene;
    if (persist) safeStorage.setItem(sceneKey, scene);
    updateSelection();
    document.dispatchEvent(new CustomEvent('summer-scene-changed', { detail: { scene } }));
  }
  function settings() {
    if (!overlay) return;
    const tone = overlay.querySelector('[data-tone-button]');
    tone.textContent = document.body.classList.contains('dark-theme') ? '切到浅色' : '切到深色';
    const motion = document.querySelector('#motion-toggle');
    const pause = overlay.querySelector('[data-motion-button]');
    pause.disabled = !motion || motion.disabled;
    pause.textContent = pause.disabled ? '系统已减少动效' :
      motion.getAttribute('aria-pressed') === 'true' ? '开启动效' : '暂停动效';
    const atmosphere = document.querySelector('.atmosphere-toggle');
    const effect = overlay.querySelector('[data-effect-button]');
    effect.hidden = !atmosphere || pause.disabled;
    effect.disabled = !atmosphere || atmosphere.disabled;
    effect.textContent = (atmosphere?.getAttribute('aria-pressed') === 'true' ? '暂停' : '开启') +
      (current === 'winter' ? '炉火' : '凉风');
    overlay.querySelector('.scene-options').hidden = current !== 'summer';
    overlay.querySelectorAll('[data-scene-option]').forEach(item => {
      item.setAttribute('aria-pressed', String(root.dataset.summerScene === item.dataset.sceneOption));
    });
  }
  let overlay = null;
  let trigger = document.querySelector('#appearance-btn');

  function updateSelection() {
    const chosen = choices.find(choice => choice.id === current);
    trigger?.setAttribute('aria-label', `选择外观，当前为${chosen.name}`);
    overlay?.querySelectorAll('[data-choose-appearance]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.chooseAppearance === current));
    });
    const status = overlay?.querySelector('.appearance-status');
    settings();
    if (status) status.textContent = `当前外观 · ${chosen.name}`;
  }

  function apply(value, persist = true) {
    current = normalize(value);
    if (persist) safeStorage.setItem(storageKey, current);
    root.dataset.appearance = current;
    updateSelection();
    document.dispatchEvent(new CustomEvent('appearance-changed', { detail: { appearance: current } }));
    return current;
  }

  function close() {
    if (!overlay) return;
    overlay.remove();
    overlay = null;
    trigger?.setAttribute('aria-expanded', 'false');
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function open() {
    if (overlay?.isConnected) return;
    overlay = element('div', 'custom-modal-overlay appearance-overlay');
    overlay.id = 'appearance-modal';
    overlay.restoreFocusTarget = () => trigger;
    const panel = element('section', 'custom-modal-content appearance-panel');
    panel.setAttribute('aria-labelledby', 'appearance-title');
    const header = element('header', 'appearance-heading');
    header.append(element('span', 'appearance-eyebrow', 'A PLACE TO BELONG'));
    const title = element('h2', '', '今天，想住在哪个季节？');
    title.id = 'appearance-title';
    title.dataset.plain = '选择外观';
    header.append(title, element('p', '', '挑一处喜欢的风景，让它陪你翻过每一页。'));
    const closeButton = element('button', 'custom-modal-close appearance-close', '×');
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', '关闭外观选择');
    closeButton.addEventListener('click', close);
    header.append(closeButton);
    const grid = element('div', 'appearance-choices');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', '博客外观');
    choices.forEach(choice => {
      const button = element('button', `appearance-choice appearance-choice-${choice.id === 'art' ? 'original' : choice.id}`);
      button.type = 'button';
      button.dataset.chooseAppearance = choice.id;
      const art = element('span', 'appearance-choice-art');
      art.setAttribute('aria-hidden', 'true');
      const picture = element('img');
      picture.src = choice.image;
      picture.alt = '';
      picture.loading = 'lazy';
      picture.width = 320;
      picture.height = 360;
      picture.addEventListener('error', () => picture.remove(), { once: true });
      art.append(picture, element('span', 'appearance-choice-letter', choice.english));
      const label = element('span', 'appearance-choice-label');
      label.append(element('strong', '', choice.name), element('span', 'appearance-choice-detail', choice.detail));
      const selected = element('span', 'appearance-choice-check', '✓');
      selected.setAttribute('aria-hidden', 'true');
      button.append(art, label, selected);
      button.addEventListener('click', () => apply(choice.id));
      grid.append(button);
    });
    const preferences = element('div', 'appearance-preferences');
    preferences.innerHTML = '<div class="scene-options" role="group" aria-label="夏季风景"><button type="button" data-scene-option="sea">去看海</button><button type="button" data-scene-option="meadow">去那拉提</button></div><div class="theme-options"><button type="button" data-tone-button></button><button type="button" data-motion-button></button><button type="button" data-effect-button></button></div>';
    preferences.addEventListener('click', event => {
      const target = event.target.closest('button');
      if (!target) return;
      if (target.dataset.sceneOption) selectScene(target.dataset.sceneOption);
      else if (target.hasAttribute('data-tone-button')) document.querySelector('#theme-btn')?.click();
      else if (target.hasAttribute('data-motion-button')) document.querySelector('#motion-toggle')?.click();
      else document.querySelector('.atmosphere-toggle')?.click();
      queueMicrotask(settings);
    });
    const footer = element('footer', 'appearance-footer');
    const status = element('p', 'appearance-status');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const done = element('button', 'studio-primary appearance-done', '就在这里，慢慢逛');
    done.dataset.plain = '完成';
    done.type = 'button';
    done.addEventListener('click', close);
    footer.append(status, done);
    panel.append(header, grid, preferences, footer);
    overlay.append(panel);
    overlay.addEventListener('click', event => { if (event.target === overlay) close(); });
    overlay.addEventListener('dialog-dismiss', event => { event.preventDefault(); close(); });
    document.body.append(overlay);
    trigger?.setAttribute('aria-expanded', 'true');
    updateSelection();
  }

  if (!trigger) {
    trigger = element('button', 'toggle-btn appearance-trigger', '外观');
    trigger.id = 'appearance-btn';
    trigger.type = 'button';
    const themeButton = document.querySelector('#theme-btn');
    if (themeButton) themeButton.before(trigger);
    else document.querySelector('.header-actions')?.append(trigger);
  }
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', 'appearance-modal');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.addEventListener('click', open);
  window.addEventListener('storage', event => {
    if (event.key === sceneKey || event.key === null) {
      safeStorage.sync(sceneKey);
      selectScene(safeStorage.getItem(sceneKey), false);
    }
    if (event.key?.startsWith('garden_atmosphere_') || event.key === null) setTimeout(settings, 0);
    if (event.key !== storageKey && event.key !== null) return;
    safeStorage.sync(storageKey);
    apply(safeStorage.getItem(storageKey), false);
  });
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return;
    safeStorage.sync(sceneKey);
    safeStorage.sync(storageKey);
    selectScene(safeStorage.getItem(sceneKey), false);
    apply(safeStorage.getItem(storageKey), false);
  });
  document.addEventListener('tone-changed', settings);
  document.addEventListener('appearance-changed', () => queueMicrotask(settings));
  document.addEventListener('motion-changed', () => queueMicrotask(settings));
  window.BlogAppearance = Object.freeze({
    apply, open, close, selectScene,
    get current() { return current; },
    get summerScene() { return root.dataset.summerScene; },
    get cover() {
      return current === 'summer' && this.summerScene === 'meadow'
        ? 'assets/seasons/meadow-v6.webp' : choices.find(item => item.id === current).image;
    }
  });
  selectScene(safeStorage.getItem(sceneKey), false);
  apply(safeStorage.getItem(storageKey), false);
})();
