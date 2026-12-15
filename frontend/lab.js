/* 静态玩法目录：按操作更新，无游戏预加载、轮询或动画循环。 */
(function () {
  'use strict';
  const cards = Array.from(document.querySelectorAll('[data-game-card]'));
  const byId = new Map(cards.map(card => [card.dataset.gameCard, card]));
  const leisureCount = cards.filter(card => card.dataset.category === 'leisure').length;
  const filters = document.querySelector('#game-filters');
  const status = document.querySelector('#filter-status');
  const recentSection = document.querySelector('#recent-section');
  const recentLinks = document.querySelector('#recent-games');
  const recentEmpty = document.querySelector('#recent-empty');
  const recordLabels = Array.from(document.querySelectorAll('[data-record]'));
  const emptyLabels = new Map(recordLabels.map(label => [label.dataset.record, label.textContent]));

  if (typeof initThemeToggle === 'function') {
    initThemeToggle();
    const themeButton = document.querySelector('#theme-btn');
    if (themeButton) themeButton.hidden = false;
  }

  if (filters) {
    filters.hidden = false;
    filters.addEventListener('click', event => {
      const button = event.target.closest('button[data-filter]');
      if (!button || !filters.contains(button)) return;
      const category = button.dataset.filter;
      let count = 0;
      for (const card of cards) {
        card.hidden = category !== 'all' && card.dataset.category !== category;
        if (!card.hidden) count++;
      }
      for (const item of filters.querySelectorAll('button')) item.setAttribute('aria-pressed', String(item === button));
      if (status) status.textContent = category === 'all'
        ? `${cards.length - leisureCount} 款游戏 · ${leisureCount} 处休闲空间`
        : category === 'leisure' ? `共 ${count} 处休闲空间` : `共 ${count} 款游戏`;
    });
  }

  function refreshPersonalRecords() {
    if (!window.Arcade) return;
    for (const label of recordLabels) {
      const record = window.Arcade.getBest(label.dataset.record);
      label.textContent = record ? `个人纪录 · ${record.label || record.value}` : emptyLabels.get(label.dataset.record);
    }
    if (!recentLinks || !recentSection) return;
    const fragment = document.createDocumentFragment();
    let count = 0;
    for (const recent of window.Arcade.getRecent().slice(0, 3)) {
      const card = byId.get(recent.id);
      if (!card) continue;
      const link = document.createElement('a');
      link.href = card.getAttribute('href');
      const title = document.createElement('span');
      title.textContent = card.querySelector('h3').textContent;
      const arrow = document.createElement('span');
      arrow.textContent = '→';
      arrow.setAttribute('aria-hidden', 'true');
      link.append(title, arrow);
      fragment.append(link);
      count++;
    }
    recentLinks.replaceChildren(fragment);
    recentLinks.hidden = count === 0;
    if (recentEmpty) recentEmpty.hidden = count !== 0;
    recentSection.hidden = count === 0 && window.UIcopy?.plain === true;
  }

  refreshPersonalRecords();
  document.addEventListener('copy-changed', refreshPersonalRecords);
  window.addEventListener('pageshow', refreshPersonalRecords);
  window.addEventListener('storage', event => {
    if (event.key === null || event.key.startsWith('ltto.arcade.meta.')) refreshPersonalRecords();
  });
})();
