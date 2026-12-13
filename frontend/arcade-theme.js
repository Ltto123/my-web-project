/* 季节跟随实验室；不接管游戏输入、存档或渲染循环。 */
(() => {
  'use strict';
  const root = document.documentElement;
  const names = { art: '艺术花园', spring: '春日漫游', summer: '夏日出走', autumn: '秋日拾光', winter: '冬日围炉' };
  const seasons = { art: '艺术', spring: '春季', summer: '夏季', autumn: '秋季', winter: '冬季' };
  const topbar = document.querySelector('.arcade-topbar, .coast-topbar');
  const indicator = document.createElement('span');
  indicator.className = 'arcade-season-link';
  topbar?.append(indicator);

  function sync() {
    let appearance = 'art';
    let tone = 'dark';
    try {
      const saved = localStorage.getItem('blog_appearance');
      if (Object.hasOwn(names, saved)) appearance = saved;
      tone = localStorage.getItem('dark_mode_active') === 'false' ? 'light' : 'dark';
    } catch { /* 隐私模式下使用和首屏脚本相同的默认值。 */ }
    if (root.dataset.appearance !== appearance) root.dataset.appearance = appearance;
    if (root.dataset.tone !== tone) root.dataset.tone = tone;
    root.style.colorScheme = tone;
    document.body.classList.toggle('dark-theme', tone === 'dark');
    const label = `${UIcopy.text(seasons[appearance], names[appearance])} · ${tone === 'dark' ? '深色' : '浅色'}`;
    indicator.textContent = label;
    indicator.setAttribute('aria-label', `当前外观：${label}`);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(document.body).getPropertyValue('--c-bg').trim();
  }

  sync();
  document.addEventListener('copy-changed', sync);
  window.addEventListener('pageshow', sync);
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === 'blog_appearance' || event.key === 'dark_mode_active') sync();
  });
})();
