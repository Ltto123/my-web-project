/* 文章地址、阅读位置和选句都在浏览器处理。只使用列表已经加载的文章。 */
(() => {
  const key = "blog_reading_v1";
  const homeTitle = document.querySelector("title");
  let openPost;
  let current;
  let positions;

  function readId() {
    const params = new URL(location.href).searchParams.getAll("post");
    if (!params.length) return null;
    const id = Number(params[0]);
    if (params.length === 1 && /^[1-9]\d*$/.test(params[0]) && Number.isSafeInteger(id)) return id;
    clearAddress();
    showToast("文章链接无效。");
    return null;
  }

  function clearAddress() {
    const url = new URL(location.href);
    url.searchParams.delete("post");
    const state = { ...history.state };
    delete state.readerDepth;
    history.replaceState(state, "", url);
  }

  function syncAddress() {
    const id = readId();
    if (!id) detach();
    else if (Number(current?.modal.dataset.blogDetail) !== id) openPost(id);
  }

  function visit(id, opener) {
    // 只记住从本站列表打开的层数，直接访问分享链接时，关闭不会离开博客。
    const depth = current ? history.state?.readerDepth : 0;
    const state = Number.isSafeInteger(depth) ? { readerDepth: depth + 1 } : {};
    history.pushState(state, "", "?post=" + id);
    openPost(id, opener);
  }

  function isLocalClick(event) {
    return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
  }

  function close() {
    const depth = history.state?.readerDepth;
    detach();
    if (Number.isSafeInteger(depth) && depth > 0 && depth < history.length) history.go(-depth);
    else clearAddress();
  }

  function detach() {
    if (!current) return;
    current.controller.abort();
    current.modal.remove();
    if (current.title) {
      current.title.replaceWith(homeTitle);
      UIcopy.sync(homeTitle);
    }
    current = null;
  }

  function attach(modal) {
    detach();
    current = { modal, controller: new AbortController() };
    modal.addEventListener("dialog-dismiss", event => {
      event.preventDefault();
      close();
    });
    modal.addEventListener("click", event => {
      if (event.target === modal || event.target.closest(".reader-bar > .custom-modal-close")) close();
    });
    return current.controller.signal;
  }

  // 同一数据库编号可能在删文后被复用。以发布时间和标题区分，只保留近期阅读位置。
  function postKey(post) {
    const identity = String(post.created_at) + post.title;
    let hash = 0;
    for (const ch of identity) hash = (Math.imul(hash, 31) + ch.codePointAt(0)) | 0;
    return post.id + ":" + hash;
  }

  function readPositions() {
    try {
      const rows = JSON.parse(safeStorage.getItem(key));
      return new Map(Array.isArray(rows) ? rows.slice(-60) : []);
    } catch { return new Map(); }
  }

  function position(post) {
    const value = positions.get(postKey(post));
    return Number.isFinite(value) && value > 0 && value < 100 ? value : 0;
  }

  const displayed = value => value > 0 && value < 100 ? Math.min(99, Math.max(1, Math.round(value))) : value;

  function readLabel(post) {
    const percent = displayed(position(post));
    return percent ? "继续阅读 · " + percent + "%" : "阅读全文";
  }

  function save(post, value) {
    positions = readPositions();
    positions.delete(postKey(post));
    if (value > 0 && value < 100) positions.set(postKey(post), value);
    if (positions.size > 60) positions.delete(positions.keys().next().value);
    safeStorage.setItem(key, JSON.stringify([...positions]));
    const button = document.querySelector('#blog-grid [data-id="' + post.id + '"] .read-full-btn');
    if (button) {
      button.firstChild.nodeValue = readLabel(post);
      button.setAttribute("aria-label", readLabel(post) + "《" + post.title + "》");
    }
  }

  function track(panel, body, post, signal) {
    const bar = panel.querySelector(".reader-tools");
    const top = bar.querySelector(".reader-top");
    const saved = position(post);
    let previous = saved;
    let percent;
    let resumeAt;
    let timer;
    let frame;
    // 进度仅计算到正文末尾，评论数量变化不会移动阅读位置。
    const range = () => body.getBoundingClientRect().bottom - panel.getBoundingClientRect().top + panel.scrollTop - panel.clientHeight;
    function update() {
      frame = 0;
      const distance = range();
      const old = displayed(percent);
      percent = distance <= 0 ? 100 : Math.min(100, Math.max(0, Math.round(panel.scrollTop * 10000 / distance) / 100));
      const next = displayed(percent);
      if (old === next) return;
      bar.style.setProperty("--reader-progress", next / 100);
      top.textContent = "↑ " + next + "%";
      top.setAttribute("aria-label", "阅读进度 " + next + "%，回到开头");
    }
    function flush() {
      clearTimeout(timer);
      if (frame) cancelAnimationFrame(frame);
      update();
      // 正文图片可能还没撑开页面。用户没有移动前，保留原进度，避免过早记成已读。
      if (resumeAt !== undefined) return;
      if (percent === previous || (!previous && percent === 100)) return;
      previous = percent;
      save(post, percent);
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
      clearTimeout(timer);
      timer = setTimeout(flush, 350);
    }
    function restore() {
      panel.scrollTop = Math.max(0, range()) * saved / 100;
      resumeAt = panel.scrollTop;
    }
    if (saved) restore();
    update();
    panel.addEventListener("scroll", () => {
      if (panel.scrollTop !== resumeAt) resumeAt = undefined;
      schedule();
    }, { passive: true, signal });
    top.addEventListener("click", () => { resumeAt = undefined; panel.scrollTop = 0; schedule(); });
    const observer = new ResizeObserver(() => {
      // 首次打开时，图片或字体稍后载入可能撑高正文。只在用户移动前重新定位。
      if (resumeAt !== undefined && panel.scrollTop === resumeAt) restore();
      schedule();
    });
    observer.observe(body);
    observer.observe(panel);
    window.addEventListener("pagehide", flush, { signal });
    signal.addEventListener("abort", () => { observer.disconnect(); flush(); });
  }

  function shareLink(panel, url, signal) {
    const button = panel.querySelector(".reader-share");
    let timer;
    button.addEventListener("click", async () => {
      clearTimeout(timer);
      let copied = false;
      try { await navigator.clipboard.writeText(url); copied = true; } catch {}
      if (signal.aborted) return;
      // HTTP 或禁用剪贴板时仍可用系统菜单复制选中的地址。
      if (!copied) {
        const input = document.createElement("input");
        input.className = "reader-link";
        input.readOnly = true;
        input.value = url;
        input.setAttribute("aria-label", "文章地址，请手动复制");
        input.addEventListener("blur", () => { input.remove(); button.textContent = "复制链接"; });
        button.after(input);
        input.focus({ preventScroll: true });
        input.select();
        try { copied = document.execCommand("copy"); } catch {}
        if (!copied) { button.textContent = "手动复制"; return; }
        button.focus({ preventScroll: true });
      }
      button.textContent = "已复制";
      timer = setTimeout(() => { button.textContent = "复制链接"; }, 1800);
    });
    signal.addEventListener("abort", () => clearTimeout(timer));
  }

  function chooseQuote(panel, body, detail, signal) {
    const button = panel.querySelector(".reader-quote");
    function selected() {
      const s = window.getSelection();
      if (s?.isCollapsed || !body.contains(s?.anchorNode) || !body.contains(s?.focusNode)) return "";
      return s.toString().trim();
    }
    let held = "";
    button.addEventListener("pointerdown", () => { held = selected(); });
    button.addEventListener("pointercancel", () => { held = ""; });
    document.addEventListener("selectionchange", () => {
      const label = selected() ? "用选句做卡" : "做明信片";
      if (button.textContent !== label) button.textContent = label;
    }, { signal });
    button.addEventListener("click", event => {
      let text = selected() || (event.detail ? held : "");
      held = "";
      if (!text) {
        const first = body.querySelector("p, li")?.innerText || body.innerText || detail.title;
        text = first.trim().match(/^[^。！？!?\n]+[。！？!?]?/u)?.[0] || first;
      }
      text = Array.from(text.trim().replace(/\s+/gu, " ")).slice(0, 60).join("");
      window.dispatchEvent(new CustomEvent("ltto-quote", { detail: { ...detail, text } }));
    });
  }

  // 从标题和开头提取汉字词对及英文单词。只展示有标题关键词或多个共同词的文章。
  function terms(value) {
    const text = value.toLowerCase().replace(/https?:\/\/\S+/g, "");
    const found = text.matchAll(/(?=([\p{Script=Han}]{2}))|([a-z]{3,})/gu);
    const result = new Set();
    for (const match of found) {
      const word = match[1] || match[2];
      if (!/^(?:我们|一个|可以|什么|怎么|如何|自己|没有|这个|这些|这样|就是|文章|the|and|for|from|with|this|that)$/.test(word)) result.add(word);
    }
    return result;
  }

  function refresh(posts) {
    if (!current?.post) return;
    const { post, panel } = current;
    panel.querySelector(":scope > .reader-related")?.remove();
    const title = terms(post.title);
    const all = terms(post.title + " " + post.content.slice(0, 400));
    const matches = posts.filter(other => other.id !== post.id).map(other => {
      const otherTitle = terms(other.title);
      let score = 0;
      for (const word of terms(other.title + " " + other.content.slice(0, 400))) {
        if (all.has(word)) score += title.has(word) && otherTitle.has(word) ? 4 : 1;
      }
      return { other, score };
    }).filter(match => match.score >= 3).sort((a, b) => b.score - a.score).slice(0, 3);
    if (!matches.length) return;
    const related = document.createElement("nav");
    related.className = "reader-related";
    related.setAttribute("aria-label", "相关文章");
    related.innerHTML = "<h2>相关文章</h2>";
    for (const { other } of matches) {
      const link = document.createElement("a");
      link.href = "?post=" + other.id;
      link.textContent = other.title;
      link.addEventListener("click", event => {
        if (!isLocalClick(event)) return;
        event.preventDefault();
        visit(other.id);
      });
      related.append(link);
    }
    panel.querySelector(":scope > .modal-actions").after(related);
  }

  function mount(modal, post, posts) {
    const panel = modal.querySelector(".custom-modal-content");
    const body = panel.querySelector(".modal-body.markdown-body");
    const detail = { postId: post.id, title: post.title, url: new URL("?post=" + post.id, location.href).href };
    const { signal } = current.controller;
    const title = document.createElement("title");
    title.textContent = post.title + " · Ltto 的博客";
    homeTitle.replaceWith(title);
    Object.assign(current, { panel, post, title });
    refresh(posts);
    shareLink(panel, detail.url, signal);
    chooseQuote(panel, body, detail, signal);
    track(panel, body, post, signal);
    window.dispatchEvent(new CustomEvent("ltto-reader-ready", { detail: { ...detail, body, panel } }));
  }

  function init(open) {
    openPost = open;
    positions = readPositions();
    window.addEventListener("popstate", syncAddress);
    syncAddress();
  }

  window.BlogReader = Object.freeze({ init, visit, attach, mount, refresh, readLabel, isLocalClick });
})();
