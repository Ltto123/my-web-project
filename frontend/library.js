/**
 * library.js — 资源库
 * 依赖 common.js：常量、工具函数、认证、主题、上传
 */

let resources = [];
let currentCategory = "";
let resourceLoadId = 0;
let resourcesLoaded = false;
let resourceUploadBusy = false;
let resourcePreviewId = 0;
let resourcePreviewController = null;
let activeResourceModal = null;
const pendingResourceStars = new Set();

/* ===================================================================
   API
   =================================================================== */
async function loadResources(category) {
  const list = document.querySelector("#resource-list");
  if (!list) return;
  const requestId = ++resourceLoadId;
  const session = currentUser?.token;
  if (!resourcesLoaded && !resources.length) skeletonCards(6, '#resource-list');
  else list.classList.add('is-refreshing');
  list.querySelector('.list-load-feedback')?.remove();
  list.setAttribute('aria-busy', 'true');
  try {
    const params = category ? `?category=${encodeURIComponent(category)}` : "";
    const result = await requestJson(`${API_BASE}/api/v1/resources${params}`, {
      headers: getAuthHeaders(),
    });
    if (requestId !== resourceLoadId || session !== currentUser?.token) return;
    resources = result.data;
    resourcesLoaded = true;
    renderResourceList();
  } catch (e) {
    if (requestId !== resourceLoadId || session !== currentUser?.token) return;
    let target = list;
    if (resourcesLoaded || resources.length) {
      target = document.createElement('div');
      target.className = 'empty-posts list-load-feedback';
      list.prepend(target);
    }
    renderLoadError(target, '资源加载失败：' + e.message, () => loadResources(category));
  } finally {
    if (requestId === resourceLoadId) {
      list.classList.remove('is-refreshing');
      list.setAttribute('aria-busy', 'false');
    }
  }
}

async function submitResource(form) {
  if (resourceUploadBusy) return;
  if (!isLoggedIn()) {
    showToast("请先登录后再上传。");
    openAuthModal("login");
    return;
  }
  if (!isOwner()) { showToast('仅博主可上传资源'); return; }
  const title = form.querySelector("#resource-title").value.trim();
  const desc = form.querySelector("#resource-desc").value.trim();
  const category = form.querySelector("#resource-category").value;
  const file = form.querySelector("#resource-file")?.files[0];
  if (!title || !category || !file) {
    showToast("请填写完整信息");
    return;
  }
  resourceUploadBusy = true;
  const button = form.querySelector('button[type="submit"]');
  if (button) button.disabled = true;
  const session = currentUser.token;
  try {
    const fileUrl = await uploadFile(file);
    if (session !== currentUser?.token) throw new Error('登录状态已变化，请重新上传');
    await requestJson(`${API_BASE}/api/v1/resources`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({
        title,
        description: desc,
        category,
        file_url: fileUrl,
        file_name: file.name,
      }),
    });
    if (session === currentUser?.token) {
      form.reset();
      if (typeof GardenUI !== 'undefined') GardenUI.closePanel('#upload-section');
      currentCategory = category;
      refreshCategoryBar();
      loadResources(category);
      showToast("上传成功！", "success");
    }
  } catch (err) {
    showToast("上传失败: " + err.message);
  } finally { resourceUploadBusy = false; if (button) button.disabled = false; }
}

async function toggleResourceStar(resourceId) {
  if (!isLoggedIn()) {
    showToast("请先登录");
    openAuthModal("login");
    return;
  }
  if (pendingResourceStars.has(resourceId)) return;
  pendingResourceStars.add(resourceId);
  const session = currentUser.token;
  try {
    const result = await requestJson(`${API_BASE}/api/v1/resources/${resourceId}/star`, {
      method: "POST",
      headers: getAuthHeaders(),
    });
    if (session !== currentUser?.token) return;
    if (result.code === 0) {
      const resource = resources.find((r) => r.id === resourceId);
      if (resource) {
        resource.star_count = result.data.star_count;
        resource.starred = result.data.starred;
      }
      const button = document.querySelector(`#resource-list [data-id="${resourceId}"][data-action="star"]`);
      if (button) {
        button.classList.toggle("starred", result.data.starred);
        button.setAttribute("aria-pressed", String(result.data.starred));
        button.querySelector(".star-label").textContent = result.data.starred ? "已收藏" : "收藏";
        button.querySelector(".star-count").textContent = result.data.star_count;
      }
      showToast(result.data.starred ? "已收藏" : "已取消收藏", "success");
    }
  } catch (error) {
    if (session === currentUser?.token) showToast('收藏失败：' + error.message);
  } finally { pendingResourceStars.delete(resourceId); }
}

/* ===================================================================
   文件预览
   =================================================================== */
function getFileExtension(name) {
  return (name || "").match(/\.([\w+-]{1,12})$/)?.[1].toLowerCase() || "";
}
const PREVIEW_IMAGE_TYPES = ["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp"];
const PREVIEW_TEXT_TYPES = ["txt", "md", "csv", "json", "xml", "yaml", "log"];
function isPreviewableType(ext) {
  return PREVIEW_IMAGE_TYPES.includes(ext) || PREVIEW_TEXT_TYPES.includes(ext) || ["pdf", "html", "htm"].includes(ext);
}

// 大文件只预览开头，下载始终提供原文件。关闭弹窗时立即停止读取。
async function loadPreviewText(modal, fileUrl, controller) {
  const note = modal.querySelector(".preview-note");
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(fileUrl, { signal: controller.signal });
    if (!response.ok) throw new Error("无法打开文件");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let remaining = 2 * 1024 * 1024;
    let text = "";
    let partial = false;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value.subarray(0, remaining), { stream: true });
      remaining -= value.byteLength;
      if (remaining < 0) {
        partial = true;
        await reader.cancel();
        break;
      }
    }
    if (!modal.isConnected) return;
    const body = document.createElement("pre");
    body.className = "preview-text";
    body.textContent = text + (partial ? "" : decoder.decode());
    note.after(body);
    if (partial) note.textContent = "仅预览前 2 MB，下载后可查看全文。";
    else if (!body.textContent) note.textContent = "文件为空。";
    else note.remove();
  } catch {
    if (modal.isConnected) note.textContent = "文件无法预览，请下载后查看。";
  } finally {
    clearTimeout(timeout);
  }
}

async function openResourcePreview(resource, opener = document.activeElement) {
  const fileUrl = resource.file_url && safeFileUrl(resource.file_url);
  if (!fileUrl) { showToast('资源地址无效，无法预览'); return; }
  const escapedUrl = escapeHtml(fileUrl);
  const requestId = ++resourcePreviewId;
  resourcePreviewController?.abort();
  const controller = new AbortController();
  resourcePreviewController = controller;
  const ext = getFileExtension(resource.file_name);
  const modal = document.createElement("div");
  modal.className = "custom-modal-overlay preview-overlay";
  modal.restoreFocusTarget = () => opener?.isConnected ? opener : document.querySelector(`.preview-btn[data-id="${Number(resource.id)}"]`);
  let previewHtml = "";
  if (ext === "pdf")
    previewHtml = `<iframe src="${escapedUrl}" class="preview-iframe" title="${escapeHtml(resource.title)}" sandbox="allow-same-origin"></iframe>`;
  else if (PREVIEW_IMAGE_TYPES.includes(ext))
    previewHtml = `<img src="${escapedUrl}" class="preview-img" alt="${escapeHtml(resource.title)}" />`;
  else if (PREVIEW_TEXT_TYPES.includes(ext))
    previewHtml = '<p class="preview-note" role="status">正在加载文件…</p>';
  else if (["html", "htm"].includes(ext))
    previewHtml = `<iframe src="${escapedUrl}" class="preview-iframe" title="${escapeHtml(resource.title)}" sandbox="" referrerpolicy="no-referrer"></iframe>`;
  else
    previewHtml = `<div class="preview-unsupported"><p>暂不支持预览此类型文件</p><p class="preview-hint">可下载后查看</p></div>`;
  if (requestId !== resourcePreviewId) return;
  activeResourceModal?.remove();
  activeResourceModal = modal;
  modal.innerHTML = `
    <div class="custom-modal-content preview-modal">
      <button type="button" class="custom-modal-close" aria-label="关闭预览">×</button>
      <h2 class="preview-title">${escapeHtml(resource.title)}</h2>
      <div class="preview-body">${previewHtml}</div>
      <div class="preview-footer">
        <span class="preview-file-info">${escapeHtml(resource.file_name)} · ${escapeHtml(resource.category)}</span>
        <a href="${escapedUrl}" class="toggle-btn reading-btn reading-primary" download="${escapeHtml(resource.file_name)}" rel="noopener">下载文件 ↓</a>
      </div>
    </div>`;
  document.body.appendChild(modal);
  function closePreview() {
    controller.abort();
    modal.remove();
    if (activeResourceModal === modal) activeResourceModal = null;
  }
  modal.addEventListener("dialog-dismiss", closePreview);
  modal.querySelector(".custom-modal-close").addEventListener("click", closePreview);
  modal.addEventListener("click", e => { if (e.target === modal) closePreview(); });
  if (PREVIEW_TEXT_TYPES.includes(ext)) await loadPreviewText(modal, fileUrl, controller);
  const previewImg = modal.querySelector(".preview-img");
  if (previewImg && PREVIEW_IMAGE_TYPES.includes(ext)) {
    const zoom = document.createElement("button");
    zoom.className = "reading-btn preview-zoom";
    zoom.type = "button";
    zoom.textContent = "放大图片";
    zoom.setAttribute("aria-pressed", "false");
    modal.querySelector(".preview-footer").insertBefore(zoom, modal.querySelector(".preview-footer a"));
    const toggleZoom = () => {
      const enlarged = previewImg.classList.toggle("enlarged");
      zoom.textContent = enlarged ? "缩小图片" : "放大图片";
      zoom.setAttribute("aria-pressed", String(enlarged));
    };
    zoom.addEventListener("click", toggleZoom);
    previewImg.addEventListener("click", toggleZoom);
  }

}

/* ===================================================================
   渲染
   =================================================================== */
function renderResourceList() {
  const list = document.querySelector("#resource-list");
  if (!list) return;
  if (!resources.length) {
    list.innerHTML = '<div class="studio-empty"><span class="studio-empty-mark" aria-hidden="true">↗</span><h3 data-plain="暂无资源。">为下一次发现，留一个位置。</h3><p class="reading-poetic">这个分类还没有资源，换一个分类看看。</p></div>';
    return;
  }
  let html = "";
  for (const r of resources) {
    const ext = getFileExtension(r.file_name);
    const url = r.file_url && safeFileUrl(r.file_url);
    const preview = url && isPreviewableType(ext)
      ? `<button type="button" class="reading-btn preview-btn" data-id="${r.id}" aria-haspopup="dialog" data-plain="预览">翻阅资源 ↗</button>`
      : "";
    const download = url
      ? `<a class="reading-btn reading-primary" href="${escapeHtml(url)}" download="${escapeHtml(r.file_name || r.title)}" rel="noopener">下载文件 ↓</a>`
      : '<span>文件地址无效</span>';
    html += `
      <article class="blog-card">
        <div class="reading-copy">
          <div class="card-meta">
            <span class="resource-type">${escapeHtml(ext.toUpperCase() || "文件")}</span>
            <span>${escapeHtml(r.category)}</span>
            <span class="card-date">${formatPostDate(r.created_at)}</span>
          </div>
          <h2 class="card-title">${escapeHtml(r.title)}</h2>
          ${r.description ? `<div class="card-content markdown-body">${convertForPreview(r.description)}</div>` : ""}
        </div>
        <div class="card-footer reading-actions">
          ${preview}
          ${download}
          <button type="button" class="star-btn-card reading-btn ${r.starred ? "starred" : ""}" data-id="${r.id}" data-action="star" aria-pressed="${Boolean(r.starred)}">
            <span class="star-label">${r.starred ? "已收藏" : "收藏"}</span>
            <span class="star-count">${r.star_count || 0}</span>
          </button>
          ${isOwner() ? `<button type="button" class="delete-card-btn" data-id="${r.id}">删除资源</button>` : ""}
        </div>
      </article>`;
  }
  list.innerHTML = html;
}

/* ===================================================================
   分类栏 — 不替换 innerHTML，只切换 active class
   =================================================================== */
function refreshCategoryBar() {
  document.querySelectorAll(".category-bar .cat-btn").forEach((btn) => {
    const cat = btn.getAttribute("data-cat");
    btn.classList.toggle("active", cat === currentCategory);
    btn.setAttribute("aria-pressed", String(cat === currentCategory));
  });
}

// 事件委托（脚本在 body 底部，DOM 已就绪，直接绑定）
document.querySelector(".category-bar")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".cat-btn");
  if (!btn) return;
  resourcePreviewId++;
  resourcePreviewController?.abort();
  currentCategory = btn.getAttribute("data-cat") || "";
  refreshCategoryBar();
  loadResources(currentCategory);
});

/* ===================================================================
   交互
   =================================================================== */
function initInteractions() {
  document
    .querySelector("#resource-list")
    ?.addEventListener("click", async (e) => {
      const deleteBtn = e.target.closest(".delete-card-btn");
      if (deleteBtn) {
        e.stopPropagation();
        if (!isLoggedIn()) {
          showToast("请先登录后再删除。");
          openAuthModal("login");
          return;
        }
        if (!isOwner()) {
          showToast("仅博主可删除资源。");
          return;
        }
        const id = deleteBtn.getAttribute("data-id");
        if (deleteBtn.disabled || !await (typeof GardenUI !== "undefined" ? GardenUI.confirm({title:UIcopy.text("删除这份资源？","移出这份珍藏？"),message:"资源记录会被删除，此操作无法撤销。",confirmText:"删除资源",danger:true}) : confirm("确定删除？"))) return;
        deleteBtn.disabled = true;
        try {
          await requestJson(`${API_BASE}/api/v1/resources/${id}`, {
            method: "DELETE",
            headers: getAuthHeaders(),
          });
          loadResources(currentCategory);
        } catch (error) { showToast('删除失败：' + error.message); }
        finally { deleteBtn.disabled = false; }
        return;
      }
      const starBtn = e.target.closest("[data-action='star']");
      if (starBtn) {
        e.stopPropagation();
        if (starBtn.disabled) return;
        starBtn.disabled = true;
        try { await toggleResourceStar(Number(starBtn.dataset.id)); }
        finally { starBtn.disabled = false; }
        return;
      }
      const previewBtn = e.target.closest(".preview-btn");
      if (previewBtn) {
        const id = parseInt(previewBtn.getAttribute("data-id"));
        const resource = resources.find((r) => r.id === id);
        if (resource && !previewBtn.disabled) {
          previewBtn.disabled = true; previewBtn.setAttribute("aria-busy", "true");
          try { await openResourcePreview(resource, previewBtn); }
          finally { previewBtn.disabled = false; previewBtn.removeAttribute("aria-busy"); }
        }
        return;
      }
    });

  document
    .querySelector("#upload-section")
    ?.classList.toggle("hidden", !isOwner());
  document.querySelector("#resource-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    submitResource(e.target);
  });

  refreshCategoryBar();
}

/* ===================================================================
   初始化
   =================================================================== */
async function init() {
  loadUserSession();
  initAuthInteractions();
  initThemeToggle();
  initInteractions();
  // Register auth-changed listener BEFORE any await — ensures it catches
  // login events that fire while loadSiteConfig / loadResources are pending
  document.addEventListener("auth-changed", () => {
    document
      .querySelector("#upload-section")
      ?.classList.toggle("hidden", !isOwner());
    loadResources(currentCategory);
  });
  window.addEventListener('pagehide', () => {
    resourceLoadId++;
    resourcePreviewId++;
    resourcePreviewController?.abort();
    activeResourceModal?.remove();
  });
  await loadSiteConfig();
  updateAuthUI();
  document
    .querySelector("#upload-section")
    ?.classList.toggle("hidden", !isOwner());
}

init();
