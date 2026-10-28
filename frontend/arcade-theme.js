/* 季节跟随实验室；不接管游戏输入、存档或渲染循环。 */
(() => {
  'use strict';
  const root = document.documentElement;
  const names = { art: '艺术花园', spring: '春日漫游', summer: '夏日出走', autumn: '秋日拾光', winter: '冬日围炉' };
  const topbar = document.querySelector('.arcade-topbar, .coast-topbar');
  const link = document.createElement('a');
  link.className = 'arcade-season-link';
  link.href = '../../lab';
  topbar?.append(link);

  function sync() {
    let appearance = 'art';
    let tone = 'dark';
    try {
      const saved = localStorage.getItem('blog_appearance');
      if (Object.hasOwn(names, saved)) appearance = saved;
      tone = localStorage.getItem('dark_mode_active') === 'false' ? 'light' : 'dark';
    } catch { /* 隐私模式下使用和首屏脚本相同的默认值。 */ }
    root.dataset.appearance = appearance;
    root.dataset.tone = tone;
    root.style.colorScheme = tone;
    document.body.classList.toggle('dark-theme', tone === 'dark');
    const label = `${names[appearance]} · ${tone === 'dark' ? '深色' : '浅色'}`;
    link.textContent = label;
    link.setAttribute('aria-label', `当前外观：${label}，返回实验室更换外观`);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(document.body).getPropertyValue('--c-bg').trim();
  }

  sync();
  window.addEventListener('pageshow', sync);
  window.addEventListener('storage', event => {
    if (event.key === null || event.key === 'blog_appearance' || event.key === 'dark_mode_active') sync();
  });
})();
