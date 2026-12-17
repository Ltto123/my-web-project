/**
 * common.js — 博客全局公共模块
 * 所有页面共享：常量、工具函数、认证、主题、文件上传
 */

/* ===================================================================
   A. 全局常量 & 状态
   =================================================================== */
const API_BASE =
  window.location.protocol === "file:"
    ? "http://127.0.0.1:8000"
    : window.location.origin;

const USER_STORAGE_KEY = "blog_token";
// 隐私模式或存储配额限制不能让整个站点失去交互能力。
const safeStorage = (() => {
  const fallback = new Map();
  const unsaved = new Set();
  return {
    getItem(key) { if (unsaved.has(key)) return fallback.get(key) ?? null; try { return window.localStorage.getItem(key); } catch { return fallback.get(key) ?? null; } },
    setItem(key, value) { fallback.set(key, String(value)); try { window.localStorage.setItem(key, String(value)); unsaved.delete(key); } catch { unsaved.add(key); } },
    removeItem(key) { fallback.delete(key); try { window.localStorage.removeItem(key); unsaved.delete(key); } catch { unsaved.add(key); } },
    sync(key) { if (key === null) { unsaved.clear(); fallback.clear(); } else { unsaved.delete(key); fallback.delete(key); } },
  };
})();
let currentUser = null;
let ownerUsername = "";
let logoutTimer = null;  // setTimeout ID for auto-logout on token expiry

/* ===================================================================
   B. HTML / 日期 工具函数
   =================================================================== */
function escapeHtml(text) {
  if (text == null) return "";
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatPostDate(dateStr) {
  if (!dateStr) return "";
  try {
    return new Date(dateStr).toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return dateStr;
  }
}

/* ===================================================================
   C. 用户会话 (localStorage + JWT)
   =================================================================== */
function decodeJwtPayload(token) {
  try {
    const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, "=")), c => c.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}

// 站点短会话仍沿用原有令牌。访客的长期设备凭据由浏览器保管，脚本只读身份标记。
function sessionFields(user) {
  return { token:user.token, user_id:user.user_id, username:user.username,
    is_guest:user.is_guest === true, charm:typeof user.charm === 'string' ? user.charm : '' };
}

function loadUserSession() {
  currentUser = null;
  if (logoutTimer) clearTimeout(logoutTimer);
  logoutTimer = null;
  try {
    const data = JSON.parse(safeStorage.getItem(USER_STORAGE_KEY));
    if (!data || typeof data.token !== 'string') return;
    const expiresAt = Number(decodeJwtPayload(data.token)?.exp) * 1000;
    if (!Number.isFinite(expiresAt) || Date.now() >= expiresAt) {
      if (!data.is_guest) safeStorage.removeItem(USER_STORAGE_KEY);
      return;
    }
    currentUser = sessionFields(data);
    scheduleAutoLogout(expiresAt);
  } catch {
    currentUser = null;
  }
}

let pendingRestore = null;
async function restoreUserSession() {
  const raw = safeStorage.getItem(USER_STORAGE_KEY);
  if (currentUser || !raw || !window.GuestUI) return;
  let marker;
  try { marker = JSON.parse(raw); } catch { return; }
  if (!marker?.is_guest || !marker.user_id) return;
  if (pendingRestore?.raw === raw) return pendingRestore.promise;
  // 同一页只恢复一次，返回较晚的响应不得覆盖用户刚切换的账号。
  const promise = GuestUI.resume().then(user => {
    if (raw !== safeStorage.getItem(USER_STORAGE_KEY) || currentUser) return;
    if (user.user_id === marker.user_id && user.is_guest) saveUserSession(user);
    else clearUserSession();
  }).catch(error => {
    if (raw !== safeStorage.getItem(USER_STORAGE_KEY)) return;
    if (error.code === 401) clearUserSession();
    else showToast('暂时没能恢复访客身份，可稍后刷新重试。', 'info');
  }).finally(() => {
    if (pendingRestore?.promise === promise) pendingRestore = null;
  });
  pendingRestore = { raw, promise };
  return promise;
}

function scheduleAutoLogout(expiresAt) {
  if (logoutTimer) clearTimeout(logoutTimer);
  if (!expiresAt) return;
  const token = currentUser?.token;
  logoutTimer = setTimeout(async () => {
    if (token !== currentUser?.token) return;
    if (expiresAt > Date.now()) return scheduleAutoLogout(expiresAt);
    loadUserSession();
    await restoreUserSession();
    updateAuthUI();
    if (!currentUser) showToast("登录已过期，请重新登录。", "info");
  }, Math.min(2147483647, Math.max(0, expiresAt - Date.now())));
}

function saveUserSession(user) {
  const expiresAt = Number(decodeJwtPayload(user.token)?.exp) * 1000;
  currentUser = sessionFields(user);
  safeStorage.setItem(USER_STORAGE_KEY, JSON.stringify({ ...currentUser, expires_at: expiresAt }));
  scheduleAutoLogout(expiresAt);
}

function clearUserSession() {
  currentUser = null;
  safeStorage.removeItem(USER_STORAGE_KEY);
  if (logoutTimer) { clearTimeout(logoutTimer); logoutTimer = null; }
}

function isLoggedIn() {
  return Boolean(currentUser && typeof currentUser.token === "string" && currentUser.token.length > 0);
}

function isOwner() {
  return isLoggedIn() && ownerUsername && currentUser.username === ownerUsername;
}

function getAuthHeaders() {
  if (isLoggedIn()) {
    return { "Authorization": "Bearer " + currentUser.token, "Content-Type": "application/json" };
  }
  return { "Content-Type": "application/json" };
}

/* ===================================================================
   D. 认证弹窗 UI
   =================================================================== */
let authView = 0;

function openAuthModal(tab = "register") {
  const modal = document.querySelector("#auth-modal");
  if (!modal || isLoggedIn()) return;
  modal.classList.remove("hidden");
  switchAuthTab(tab);
}

function closeAuthModal(force = false) {
  const modal = document.querySelector("#auth-modal");
  if (!modal || (force !== true && modal.querySelector(".auth-modal-content")?.inert)) return;
  authView++;
  modal.classList.add("hidden");
  modal.querySelectorAll("form").forEach(form => form.reset());
  clearAuthErrors();
  maskAuthFields();
}

function maskAuthFields() {
  const password = document.querySelector("#login-password");
  if (password) {
    password.value = "";
    password.type = "password";
    const toggle = password.parentElement.querySelector(".studio-password-toggle");
    if (toggle) {
      toggle.textContent = "显示";
      toggle.setAttribute("aria-label", "显示密码");
      toggle.setAttribute("aria-pressed", "false");
    }
  }
  const code = document.querySelector("#transfer-code");
  if (code) code.value = "";
}

function switchAuthTab(tab) {
  authView++;
  maskAuthFields();
  const heading = document.querySelector('#auth-heading');
  if (heading) {
    const titles = { register:['取个名字吧','初次见面。'], login:['欢迎回来','好久不见。'], transfer:['换设备','换一台设备，接着玩。'] };
    [heading.dataset.plain, heading.dataset.poetic] = titles[tab];
    heading.textContent = globalThis.UIcopy?.plain === false ? heading.dataset.poetic : heading.dataset.plain;
  }
  for (const name of ["register", "login", "transfer"]) {
    const control = document.getElementById("auth-tab-" + name);
    control.classList.toggle("active", tab === name);
    control.setAttribute("aria-pressed", String(tab === name));
    document.getElementById(name + "-form").classList.toggle("hidden", tab !== name);
  }
  clearAuthErrors();
}

function clearAuthErrors() {
  document.querySelectorAll("#auth-modal .auth-error").forEach(el => {
    el.classList.add("hidden");
    el.textContent = "";
  });
}

async function submitAuth(tab) {
  const form = document.getElementById((tab === 'resume' ? 'transfer' : tab) + "-form");
  const panel = form.closest(".auth-modal-content");
  if (panel.inert) return;
  const button = form.querySelector(tab === 'resume' ? '#resume-guest' : '[type="submit"]');
  const label = button.textContent;
  const view = authView;
  clearAuthErrors();
  panel.inert = form.inert = button.disabled = true;
  button.textContent = "请稍候…";
  try {
    const data = await GuestUI.authenticate(tab === "register" ? "guest" : tab, form, () => view === authView);
    if (!data || view !== authView) return;
    closeAuthModal(true);
    updateAuthUI();
    if (tab === 'register') showToast('你好，' + data.username + (data.charm ? '！你的彩蛋是「' + data.charm + '」' : '！'), 'success');
    else if (data.is_guest) showToast('欢迎回来，' + data.username + '！', 'success');
  } catch (error) {
    if (view !== authView) return;
    const box = form.querySelector(".auth-error");
    box.textContent = error.message || "网络请求失败";
    box.classList.remove("hidden");
  } finally {
    panel.inert = form.inert = button.disabled = false;
    button.textContent = label;
  }
}

/* ===================================================================
   F. 认证 UI 状态 & 站点配置
   =================================================================== */
function updateAuthUI() {
  const userArea = document.querySelector("#auth-user-area");
  const guestArea = document.querySelector("#auth-guest-area");
  const welcome = document.querySelector("#auth-welcome");
  if (isLoggedIn()) {
    userArea?.classList.remove("hidden");
    guestArea?.classList.add("hidden");
    if (welcome && currentUser.username) welcome.textContent = currentUser.username;
  } else {
    userArea?.classList.add("hidden");
    guestArea?.classList.remove("hidden");
  }
  // Notify all page scripts that auth state changed (they should re-render)
  document.dispatchEvent(new CustomEvent("auth-changed"));
}

// Cross-tab auth sync: when user logs in/out on another tab, update this tab too
window.addEventListener("storage", (e) => {
  if (e.key === USER_STORAGE_KEY || e.key === null) {
    safeStorage.sync(e.key);
    loadUserSession();
    updateAuthUI();
  }
});

async function loadSiteConfig() {
  const restored = restoreUserSession();
  try {
    const result = await requestJson(`${API_BASE}/api/v1/site-config`);
    if (result.data) ownerUsername = result.data.owner_username || "";
  } catch { /* non-critical */ }
  await restored;
}

// 仅个人动态与实验室有此入口。返回历史页面时重新核实博主是否仍展示这棵树。
function initFeaturedTree() {
  const link = document.querySelector("#featured-tree");
  if (!link) return;
  let pending;
  window.addEventListener("pagehide", () => {
    pending?.abort();
    link.hidden = true;
    link.removeAttribute("href");
  });
  window.addEventListener("pageshow", async () => {
    pending = new AbortController();
    const { signal } = pending;
    try {
      const { data } = await requestJson(`${API_BASE}/api/v1/trees/featured`, {
        cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer", timeout: 5000, signal,
      });
      if (signal.aborted || typeof data?.code !== "string" || !/^[\w-]{12}$/.test(data.code)
          || data.path !== "/t/" + data.code) return;
      link.href = data.path;
      link.hidden = false;
    } catch { /* 未展示或网络不可用时，不影响原有页面。 */ }
  });
}

/* ===================================================================
   G. 公共导航
   =================================================================== */
const NAV_ITEMS = [
  { href: "/", label: "文章", icon: "📝" },
  { href: "/personal", label: "个人动态", icon: "👤" },
  { href: "/library", label: "资源库", icon: "📚" },
  { href: "/vocab", label: "背单词", icon: "📖" },
  { href: "/herb", label: "中药识别", icon: "🌿" },
  { href: "/lab", label: "游戏与休闲", icon: "" },
];

function renderMainNav() {
  const container = document.querySelector("#main-nav");
  if (!container) return;
  const currentPath = window.location.pathname;
  let html = "";
  for (const item of NAV_ITEMS) {
    const isActive = (currentPath === item.href) ? "active" : "";
    html += `<a href="${item.href}" class="nav-link ${isActive}"${isActive ? ' aria-current="page"' : ''}>${item.label}</a>`;
  }
  container.innerHTML = html;
}

/* ===================================================================
   H. 暗色主题
   =================================================================== */
function initThemeToggle() {
  const btn = document.querySelector("#theme-btn");
  if (btn?.dataset.themeBound === "true") return;
  const applyTone = (dark) => {
    document.body.classList.toggle("dark-theme", dark);
    document.documentElement.dataset.tone = dark ? "dark" : "light";
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
    if (btn) { btn.textContent = dark ? "浅色" : "深色"; btn.setAttribute("aria-label", dark ? "切换至浅色主题" : "切换至深色主题"); btn.setAttribute("aria-pressed", String(dark)); }
    document.dispatchEvent(new CustomEvent("tone-changed", { detail: { tone: dark ? "dark" : "light" } }));
  };
  const restoreTone = () => {
    const stored = safeStorage.getItem("dark_mode_active");
    applyTone(stored === "true" || (stored !== "false" && (document.body.dataset?.defaultTheme === "dark" || window.matchMedia?.("(prefers-color-scheme: dark)").matches)));
  };
  restoreTone();
  if (btn) btn.dataset.themeBound = "true";
  btn?.addEventListener("click", () => {
    const dark = !document.body.classList.contains("dark-theme");
    safeStorage.setItem("dark_mode_active", dark);
    applyTone(dark);
  });
  window.addEventListener("storage", event => {
    if (event.key !== "dark_mode_active" && event.key !== null) return;
    safeStorage.sync("dark_mode_active");
    restoreTone();
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted) restoreTone();
  });
}

/* ===================================================================
   H. 认证交互绑定
   =================================================================== */
function initAuthInteractions() {
  document.querySelector("#login-open-btn")?.addEventListener("click", () => openAuthModal("login"));
  document.querySelector("#register-open-btn")?.addEventListener("click", () => openAuthModal("register"));
  document.querySelector("#auth-modal-close")?.addEventListener("click", closeAuthModal);
  document.querySelector("#auth-modal")?.addEventListener("click", (e) => {
    if (e.target.id === "auth-modal") closeAuthModal();
  });
  for (const name of ["register", "login", "transfer"]) {
    document.getElementById("auth-tab-" + name)?.addEventListener("click", () => switchAuthTab(name));
    document.getElementById(name + "-form")?.addEventListener("submit", e => {
      e.preventDefault();
      submitAuth(name);
    });
  }
  document.querySelector("#logout-btn")?.addEventListener("click", () => GuestUI.logout());
  document.querySelector("#identity-btn")?.addEventListener("click", () => GuestUI.manage(msg => showToast(msg, "success")));
  document.querySelector("#resume-guest")?.addEventListener("click", () => submitAuth("resume"));
  if (window.location.hash === '#start' && !safeStorage.getItem(USER_STORAGE_KEY)) openAuthModal();
  document.addEventListener('auth-changed', () => {
    if (isLoggedIn() && !document.querySelector('#auth-modal')?.classList.contains('hidden')) closeAuthModal(true);
  });
  window.addEventListener('pagehide', () => closeAuthModal(true));
}

/* ===================================================================
   I. 文件上传
   =================================================================== */
// 旧请求可能在另一标签页换账号之后返回，不能把刚更新的会话也清掉。
function handleSessionExpiry(response, result, headers) {
  const unauthenticated = response.status === 401 ||
    (result.code === 403 && /^请先登录[。！!]?$/.test(result.msg));
  if (!unauthenticated || !isLoggedIn() || !response.url || new URL(response.url).origin !== API_BASE ||
      new Headers(headers).get("Authorization") !== "Bearer " + currentUser.token) return;
  const previous = currentUser.token;
  loadUserSession();
  if (currentUser?.token === previous) clearUserSession();
  updateAuthUI();
  if (!isLoggedIn()) showToast("登录已失效，请重新登录。", "info");
}

async function requestJson(url, options = {}) {
  const { timeout = 20000, signal, ...fetchOptions } = options;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, timeout);
  document.dispatchEvent(new CustomEvent("request-start"));
  try {
    const response = await fetch(url, { ...fetchOptions, signal: controller.signal });
    let result;
    try { result = await response.json(); } catch { throw new Error("服务器返回了无法读取的响应，请稍后重试。"); }
    if (!response.ok || result.code !== 0) {
      handleSessionExpiry(response, result, fetchOptions.headers);
      const detail = Array.isArray(result.detail) ? result.detail.map(item => item.msg).join("；") : result.detail;
      const error = new Error(result.msg || detail || `请求失败（${response.status}）`);
      error.code = result.code || response.status;
      throw error;
    }
    return result;
  } catch (error) {
    if (controller.signal.aborted && !signal?.aborted) throw new Error("请求超时，请检查网络后重试。");
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    document.dispatchEvent(new CustomEvent("request-end"));
  }
}

function renderLoadError(container, message, retry) {
  if (!container) return;
  const state = document.createElement("div");
  state.className = "empty-posts load-error";
  state.setAttribute("role", "alert");
  const text = document.createElement("p");
  text.textContent = message;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "toggle-btn toggle-btn-outline";
  button.textContent = "重新加载";
  button.addEventListener("click", retry, { once: true });
  state.append(text, button);
  container.replaceChildren(state);
}

function safeFileUrl(value) {
  try {
    const url = new URL(value, API_BASE);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch { return ""; }
}

async function uploadFile(file) {
  if (!isLoggedIn()) { showToast("请先登录后再上传。"); openAuthModal("login"); throw new Error("未登录"); }
  const formData = new FormData();
  formData.append("file", file);
  const result = await requestJson(`${API_BASE}/api/v1/upload`, {
    method: "POST",
    headers: { "Authorization": "Bearer " + currentUser.token },
    body: formData,
    timeout: 300000,
  });
  return result.data.url;
}

/* ===================================================================
   J. Markdown 渲染（博客 / 个人主页共用）
   =================================================================== */
function renderMarkdown(text) {
  if (!text) return "";
  if (typeof marked === "undefined" || typeof DOMPurify === "undefined") return escapeHtml(text);
  const codeBlocks = [];
  let processed = text.replace(/```[\s\S]*?```/g, (m) => { codeBlocks.push(m); return `@@CB${codeBlocks.length - 1}@@`; });
  processed = processed.replace(/`([^`]+)`/g, (m) => { codeBlocks.push(m); return `@@CB${codeBlocks.length - 1}@@`; });
  const latexItems = [];
  processed = processed.replace(/\$\$([\s\S]*?)\$\$/g, (m, f) => { latexItems.push({ t: "block", f: f.trim() }); return `@@LX${latexItems.length - 1}@@`; });
  processed = processed.replace(/(?<!\$)\$(?!\$)(.*?)(?<!\$)\$(?!\$)/g, (m, f) => { latexItems.push({ t: "inline", f: f.trim() }); return `@@LX${latexItems.length - 1}@@`; });
  marked.setOptions({ breaks: true, gfm: true });
  // 用户 HTML 不能借用应用 class/data 属性伪造弹窗或操作按钮。
  // 先清理用户标记，再加入可信的 KaTeX 样式，最后再次消毒完整结果。
  let html = DOMPurify.sanitize(marked.parse(processed), {
    FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "iframe"],
    FORBID_ATTR: ["id", "name", "class", "style"],
    ALLOW_DATA_ATTR: false,
  });
  latexItems.forEach((item, i) => {
    const ph = `@@LX${i}@@`;
    try {
      html = html.replace(ph, katex.renderToString(item.f, { displayMode: item.t === "block", throwOnError: false }));
    } catch { html = html.replace(ph, escapeHtml(item.f)); }
  });
  html = html.replace(/<p>@@CB(\d+)@@<\/p>/g, "@@CB$1@@");
  codeBlocks.forEach((code, i) => {
    const ph = `@@CB${i}@@`;
    if (!code.startsWith("```")) {
      html = html.replace(ph, () => `<code>${escapeHtml(code.slice(1, -1))}</code>`);
      return;
    }
    const inner = code.replace(/^```\w*\n?/, "").replace(/```$/, "").trim();
    const lang = (code.match(/^```(\w*)/) || [])[1] || "";
    const label = lang ? `<span class="code-lang">${lang}</span>` : "";
    html = html.replace(ph, () => `<pre>${label}<code>${escapeHtml(inner)}</code></pre>`);
  });
  return DOMPurify.sanitize(html, { FORBID_TAGS: ["style", "form", "input", "button", "textarea", "select", "iframe"], FORBID_ATTR: ["id", "name"] });
}

function renderCommentsList(comments) {
  if (!comments.length) return '<p class="comments-empty" data-plain="暂无评论。">暂无评论，来抢沙发吧～</p>';
  return comments
    .map(
      (comment) => `
      <div class="comment-item">
        <div class="comment-meta">
          <strong>${escapeHtml(comment.author)}</strong>
          <span>${formatPostDate(comment.created_at)}</span>
        </div>
        <div class="comment-text markdown-body">${renderMarkdown(comment.content)}</div>
      </div>`
    )
    .join("");
}

function convertForPreview(markdown) {
  // Render full markdown, strip heavy blocks, let CSS line-clamp handle truncation
  let html = renderMarkdown(markdown);
  html = html.replace(/<pre[\s\S]*?<\/pre>/g, "");
  html = html.replace(/<img[\s\S]*?>/g, "");
  html = html.replace(/<table[\s\S]*?<\/table>/g, "");
  // Keep h1-h6 as bold text instead of removing
  html = html.replace(/<\/?h[1-6][^>]*>/g, "");
  return html;
}

function plainTextSummary(markdown, maxLen) {
  maxLen = maxLen || 200;
  const div = document.createElement("div");
  div.innerHTML = renderMarkdown(markdown);
  const plain = div.textContent || div.innerText || "";
  return plain.length > maxLen ? plain.slice(0, maxLen) + "..." : plain;
}

/* ===================================================================
   K. Markdown 工具栏（博客 / 个人主页共用）
   =================================================================== */
function initMarkdownToolbar(textareaId) {
  const ta = document.querySelector(textareaId);
  if (!ta) return;
  document.querySelectorAll(".md-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const marker = btn.getAttribute("data-md");
      if (!marker) return;
      const start = ta.selectionStart, end = ta.selectionEnd;
      const selected = ta.value.slice(start, end);
      const prefixLine = ['### ', '- ', '> '].includes(marker);
      if (prefixLine) {
        const first = ta.value.slice(0, start).lastIndexOf('\n') + 1;
        const lines = ta.value.slice(first, end).replace(/^(?!$)/gm, marker);
        ta.setRangeText(lines || marker, first, end, 'end');
      } else if (marker === '[text](url)') {
        const label = selected || '链接文字';
        ta.setRangeText('[' + label + '](https://)', start, end, 'end');
        const from = start + label.length + 3;
        ta.setSelectionRange(from, from + 8);
      } else {
        wrapSelection(ta, marker.startsWith('$$') ? '$$' : marker.trim());
      }
      if (prefixLine || marker === '[text](url)') ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus();
    });
  });
  ta.addEventListener("keydown", (e) => {
    if (e.ctrlKey && e.key === "b") { e.preventDefault(); wrapSelection(ta, "**"); }
    if (e.ctrlKey && e.key === "i") { e.preventDefault(); wrapSelection(ta, "*"); }
  });
}

function wrapSelection(ta, marker) {
  const s = ta.selectionStart, e = ta.selectionEnd;
  const block = marker === '$$' || marker === '```';
  const prefix = block ? marker + '\n' : marker;
  const suffix = block ? '\n' + marker : marker;
  const value = ta.value.slice(s, e);
  ta.setRangeText(prefix + value + suffix, s, e, 'end');
  ta.setSelectionRange(s + prefix.length, e + prefix.length);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
}

/* ===================================================================
   L. Toast 轻通知
   =================================================================== */
function showToast(message, type) {
  type = type || "error";
  // Remove existing toasts to prevent stacking
  document.querySelectorAll(".toast").forEach(t => { t.classList.remove("toast-show"); setTimeout(() => t.remove(), 300); });
  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  const icons = { success: "✅", error: "❌", info: "ℹ️" };
  toast.setAttribute("role", type === "error" ? "alert" : "status");
  const icon = document.createElement("span");
  icon.className = "toast-icon";
  icon.setAttribute("aria-hidden", "true");
  icon.textContent = icons[type] || icons.info;
  toast.append(icon, document.createTextNode(" " + String(message)));
  document.body.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add("toast-show"));
  setTimeout(() => {
    toast.classList.remove("toast-show");
    setTimeout(() => toast.remove(), 400);
  }, 3000);
}

/* ===================================================================
   M. 回到顶部
   =================================================================== */
function initBackToTop() {
  const btn = document.createElement("button");
  btn.id = "back-to-top";
  btn.innerHTML = "⬆";
  btn.title = "回到顶部";
  document.body.appendChild(btn);

  let ticking = false;
  window.addEventListener("scroll", () => {
    if (!ticking) {
      requestAnimationFrame(() => {
        btn.classList.toggle("visible", window.scrollY > 500);
        ticking = false;
      });
      ticking = true;
    }
  }, { passive: true });

  btn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
}

/* ===================================================================
   N. 骨架屏
   =================================================================== */
function skeletonCards(count, gridSelector) {
  const grid = document.querySelector(gridSelector);
  if (!grid) return;
  let html = "";
  for (let i = 0; i < count; i++) {
    html += `
      <div class="skeleton-card">
        <div class="skeleton-line title w60"></div>
        <div class="skeleton-line w80"></div>
        <div class="skeleton-line w80"></div>
        <div class="skeleton-line w40"></div>
      </div>`;
  }
  grid.innerHTML = html;
}

/* ===================================================================
   O. 编辑器粘贴图片上传
   =================================================================== */
function initEditorPaste() {
  document.addEventListener("paste", async (e) => {
    const ta = e.target;
    if (!ta || !["TEXTAREA"].includes(ta.tagName)) return;
    // Only for markdown textareas (has placeholder with markdown hints or id containing 'content')
    if (!ta.placeholder || !ta.placeholder.includes("Markdown")) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of items) {
      if (item.type.startsWith("image/")) {
        e.preventDefault();
        const file = item.getAsFile();
        const start = ta.selectionStart;
        const placeholder = `![上传中...]()`;
        ta.value = ta.value.slice(0, start) + placeholder + ta.value.slice(ta.selectionEnd);
        ta.focus();
        try {
          const url = await uploadFile(file);
          ta.value = ta.value.replace(placeholder, `![](${url})`);
          showToast("图片已插入", "success");
        } catch (err) {
          ta.value = ta.value.replace(placeholder, "");
          showToast("图片上传失败: " + err.message);
        }
        break;
      }
    }
  });
}

// 页面加载时自动渲染公共导航 & 初始化回到顶部 & 编辑器粘贴
initFeaturedTree();
renderMainNav();
initBackToTop();
initEditorPaste();
