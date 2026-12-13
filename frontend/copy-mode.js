// 只替换界面标签。输入值、文章、动态、游戏进度都留在原节点。
(() => {
  if (window.UIcopy) return;
  const root = document.documentElement;
  const key = 'blog_copy_mode';
  const read = () => { try { return localStorage.getItem(key); } catch { return root.dataset.copy; } };
  const fields = { 'data-plain': null, 'data-plain-label': 'aria-label', 'data-plain-title': 'title', 'data-plain-placeholder': 'placeholder' };
  const selector = Object.keys(fields).map(k => '[' + k + ']').join(',');
  const protectedContent = '[data-user-content], .markdown-body, [contenteditable], script, style, .katex';
  const originals = new WeakMap();
  const plain = () => root.dataset.copy !== 'poetic';
  function translate(node) {
    if (node.closest(protectedContent)) return;
    let previous = originals.get(node);
    if (!previous) originals.set(node, previous = {});
    for (const [field, attr] of Object.entries(fields)) {
      if (!node.hasAttribute(field)) continue;
      if (!attr && (node.childElementCount || node.matches('textarea, input'))) continue;
      const current = attr ? node.getAttribute(attr) : node.textContent;
      const override = node.getAttribute(field.replace('plain', 'poetic'));
      if (!previous[field] || current !== previous[field].last) previous[field] = { original: current };
      const desired = plain() ? node.getAttribute(field) : override ?? previous[field].original;
      previous[field].last = desired;
      if (desired === current) continue;
      if (!attr) node.textContent = desired;
      else if (desired === null) node.removeAttribute(attr);
      else node.setAttribute(attr, desired);
    }
  }
  function sync(container = document) {
    if (container.closest?.(protectedContent)) return;
    if (container.matches?.(selector)) translate(container);
    container.querySelectorAll(selector).forEach(translate);
  }
  function apply(value, save = true) {
    const mode = value === 'poetic' ? 'poetic' : 'plain';
    if (save) { try { localStorage.setItem(key, mode); } catch {} }
    if (root.dataset.copy === mode) return;
    root.dataset.copy = mode;
    sync();
    document.dispatchEvent(new CustomEvent('copy-changed', { detail: { mode } }));
  }
  root.dataset.copy = read() === 'poetic' ? 'poetic' : 'plain';
  window.UIcopy = Object.freeze({
    get plain() { return plain(); },
    text: (direct, poetic) => plain() ? direct : poetic,
    toggle: () => apply(plain() ? 'poetic' : 'plain'), apply, sync
  });
  function init() {
    sync();
    // 游戏画布和棋盘每帧都有变化，只在会动态添加标签的页面监听。
    if (document.body.classList.contains('arcade-game')) return;
    new MutationObserver(records => {
      if (!plain()) return;
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType === 1 && (node.childElementCount || node.matches(selector))) sync(node);
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  }
  document.addEventListener('click', event => {
    const action = event.target.closest?.('button[data-copy-toggle]');
    if (action && !action.closest(protectedContent)) window.UIcopy.toggle();
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
  window.addEventListener('storage', e => { if (e.key === key || e.key === null) apply(read(), false); });
  window.addEventListener('pageshow', e => { if (e.persisted) apply(read(), false); });
})();
