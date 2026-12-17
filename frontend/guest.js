/* 博客和心愿树共用访客身份。昵称只用于创建，彩蛋不参与任何鉴权。 */
(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const labels = { guest:'第一次来', login:'账号登录', transfer:'换设备' };
  const submitLabel = { guest:'开始玩', login:'登录', transfer:'接着玩' };
  const tabName = mode => mode === 'guest' ? 'register' : mode;
  const dice = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true" stroke="currentColor" stroke-linecap="round" stroke-width="1.65"><g transform="rotate(-12 12 12)"><rect x="3" y="3" width="18" height="18" rx="4"/><path stroke-width="3" d="M8 8h.01M16 8h.01M12 12h.01M8 16h.01M16 16h.01"/></g></svg>';
  function pickName(input) {
    const pick = words => words[Math.floor(Math.random() * words.length)];
    const flavors = '薄荷 乌龙 柚子 海盐 栗子 抹茶 芝士 蜜桃 奶油 雪梨 青柠 桃子 云朵 椰子 焦糖 杏仁 蜜糖'.split(' ');
    const pets = '小羊 小鹿 海獭 狐狸 橘猫 企鹅 鲸鱼 小狗 松鼠 小熊 刺猬 奶牛 白兔 星星 布丁 月亮 海豹'.split(' ');
    const name = pick(flavors) + pick(pets);
    input.value = name === input.value ? name + '呀' : name;
    input.focus();
    input.select();
  }
  function tabs(mode, tree) {
    return '<div class="auth-tabs access-tabs">' + Object.keys(labels).map(key => {
      const id = tree ? '' : ' id="auth-tab-' + tabName(key) + '"';
      return '<button type="button"' + id + ' class="auth-tab' + (key === mode ? ' active' : '') +
        '" aria-pressed="' + (key === mode) + '" data-access-mode="' + key + '">' + labels[key] + '</button>';
    }).join('') + '</div>';
  }
  function fields(mode, tree) {
    const name = tree ? 'account' : tabName(mode) + '-username';
    const password = tree ? 'password' : 'login-password';
    if (mode === 'guest') return `
      <div class="form-field"><label for="${name}">昵称</label>
        <div class="nickname-field"><input class="form-input" id="${name}" required minlength="2" maxlength="20"
          autocomplete="nickname" placeholder="想让大家怎么称呼你？">
          <button type="button" class="random-nickname" title="帮我取个名字" aria-label="帮我取个名字">${dice}</button>
        </div>
      </div>
      <p class="guest-hint">下次用这个浏览器回来，会自动认出你。</p>`;
    if (mode === 'login') return `
      <div class="form-field"><label for="${name}">用户名</label>
        <input class="form-input" id="${name}" autocomplete="username" required maxlength="50" placeholder="输入你的用户名">
      </div>
      <div class="form-field"><label for="${password}">密码</label>
        <input class="form-input" id="${password}" type="password" required autocomplete="current-password" placeholder="输入密码">
      </div>`;
    return `
      <div class="form-field"><label for="transfer-code">换设备码</label>
        <input class="form-input" id="transfer-code" inputmode="numeric" required maxlength="12" autocomplete="one-time-code" placeholder="输入 8 位数字">
      </div>
      <p class="guest-hint">在原设备打开「我的身份」，生成一次性换设备码。两台设备都可以接着玩。</p>`;
  }
  function formContents(mode, tree) {
    const id = tree ? '' : ' id="' + tabName(mode) + '-error"';
    return fields(mode,tree) + '<p' + id + ' class="auth-error hidden" role="alert"></p>' +
      '<button type="submit" class="' + (tree ? 'primary' : 'toggle-btn form-submit-btn') + '">' + submitLabel[mode] + '</button>' +
      (mode === 'transfer' ? '<button type="button" id="resume-guest" class="guest-link">找回本机身份</button>' : '');
  }
  function accessForm(mode) {
    return '<form id="access" class="form">' + tabs(mode,true) + formContents(mode,true) + '</form>';
  }
  function bindAccess(form, switchMode) {
    form.querySelectorAll('[data-access-mode]').forEach(button => {
      button.onclick = () => { if (!form.inert) switchMode(button.dataset.accessMode); };
    });
    const random = form.querySelector('.random-nickname');
    if (random) random.onclick = () => pickName(form.querySelector('input'));
    const recover = form.querySelector('#resume-guest');
    if (recover && form.id === 'access') recover.onclick = () => {
      // 使用同一提交回调续上正在写的心愿或草稿。
      form.dataset.restore = 'yes';
      form.noValidate = true;
      try { form.requestSubmit(); } finally { form.noValidate = false; delete form.dataset.restore; }
    };
  }
  const mount = document.querySelector('[data-guest-forms]');
  if (mount) {
    mount.outerHTML = tabs('guest', false) + Object.keys(labels).map(mode =>
      '<form id="' + tabName(mode) + '-form" class="auth-form' + (mode === 'guest' ? '' : ' hidden') + '">' +
      formContents(mode,false) + '</form>').join('');
    bindAccess(byId('register-form'));
  }

  async function request(route, body = {}, authorize = false, commit = null) {
    const headers = authorize ? getAuthHeaders() : { 'Content-Type':'application/json' };
    if (route.startsWith('guest')) headers['X-Guest-Intent'] = '1';
    const before = safeStorage.getItem(USER_STORAGE_KEY);
    const send = async () => {
      if (before !== safeStorage.getItem(USER_STORAGE_KEY)) throw Error('另一页刚切换了身份，请稍后再试。');
      const response = await requestJson(API_BASE + '/api/v1/auth/' + route, {
        method:'POST', credentials:'same-origin', cache:'no-store', headers, body:JSON.stringify(body)
      });
      // 在锁内同步写入新身份，下一标签页拿到锁时能看见变更。
      if (commit) {
        if (!commit() || before !== safeStorage.getItem(USER_STORAGE_KEY)) return null;
        saveUserSession(response.data);
      }
      return response.data;
    };
    // 浏览器会先处理 Set-Cookie。不能等两个创建请求都返回后才在脚本里去重。
    return navigator.locks ? navigator.locks.request('ltto-blog-identity', send) : send();
  }
  const resume = () => request('guest/resume');
  function authenticate(mode,form,active) {
    const signIn = (route,body) => request(route,body,false,active);
    if (mode === 'resume' || form.dataset.restore === 'yes') return signIn('guest/resume',{});
    const value = form.querySelector('input').value.trim();
    if (mode === 'transfer') {
      const code = value.replace(/\s/g,'');
      if (!/^\d{8}$/.test(code)) throw Error('请输入 8 位换设备码。');
      return signIn('guest/redeem',{code});
    }
    if (mode === 'login') return signIn('login',{username:value, password:form.querySelector('[autocomplete=current-password]').value});
    if (mode !== 'guest' || [...value].length < 2 || /\s/.test(value)) throw Error('昵称用 2 到 20 个字，中间不加空格。');
    return signIn('guest',{nickname:value});
  }

  // 切换账号、离开页面或关闭弹窗都清空敏感内容，包括换设备码。
  function panel(id, title, html) {
    const dialog = document.createElement('dialog');
    const token = currentUser.token;
    dialog.id = id;
    dialog.className = 'identity-panel';
    dialog.setAttribute('aria-labelledby','identity-title');
    dialog.innerHTML = '<div class="identity-heading"><h2 id="identity-title"></h2><button type="button" class="guest-close" aria-label="关闭">×</button></div>' +
      html + '<p class="guest-alert" role="alert" hidden></p>';
    dialog.querySelector('h2').textContent = title;
    const error = dialog.querySelector('.guest-alert');
    const active = () => dialog.isConnected && currentUser?.token === token;
    function dispose() {
      document.removeEventListener('auth-changed', sync);
      window.removeEventListener('pagehide', dispose);
      dialog.close();
      dialog.replaceChildren();
      dialog.remove();
    }
    function sync() { if (!active()) dispose(); }
    document.addEventListener('auth-changed', sync);
    window.addEventListener('pagehide', dispose);
    dialog.querySelector('.guest-close').onclick = dispose;
    dialog.oncancel = event => { event.preventDefault(); if (!dialog.inert) dispose(); };
    async function run(action) {
      if (!active() || dialog.inert) return;
      error.hidden = true;
      dialog.inert = true;
      try {
        await action();
      } catch (err) {
        if (active()) {
          error.hidden = false;
          error.textContent = err.message || '没能完成，请稍后重试。';
          error.scrollIntoView({block:'nearest'});
        }
      } finally { dialog.inert = false; }
    }
    document.body.append(dialog);
    dialog.showModal();
    return {dialog,active,dispose,run};
  }
  function passwordForm(guest) {
    const first = guest ? 'upgrade-password' : 'phrase-new';
    const repeat = guest ? 'upgrade-repeat' : 'phrase-repeat';
    return `<form id="${guest?'upgrade-form':'password-form'}" ${guest?'hidden':''}>
      <input name="username" autocomplete="username" readonly hidden>
      ${guest?'':'<label for="phrase-current">原密码</label><input id="phrase-current" type="password" required autocomplete="current-password">'}
      <label for="${first}">${guest?'设置密码':'新密码'}</label>
      <input id="${first}" type="password" autocomplete="new-password" required placeholder="至少 6 个字符">
      <label for="${repeat}">确认密码</label>
      <input id="${repeat}" type="password" autocomplete="new-password" required>
      <p>${guest?'昵称就是你的用户名。设置后，用用户名和密码登录，圣诞树和记录都会保留。':'改好后，其他设备需要重新登录。'}</p>
      <button type="submit" class="guest-primary">${guest?'保留这个账号':'确认修改'}</button></form>`;
  }
  function bindPasswords(ui, guest, notify) {
    const form = ui.dialog.querySelector('form');
    form.elements.username.value = currentUser.username;
    form.onsubmit = e => {
      e.preventDefault();
      ui.run(async () => {
        const [next,repeat] = form.querySelectorAll('[autocomplete=new-password]');
        const password = next.value;
        if (!password.trim() || /[\r\n\0]/.test(password)) throw Error('密码不能全是空格，也不能包含换行或空字符。');
        if ([...password].length < 6) throw Error('密码至少需要 6 个字符。');
        if (new TextEncoder().encode(password).length > 72) throw Error('密码最多 72 字节，请缩短一些。');
        if (password !== repeat.value) throw Error('两次密码不一致，请再核对一下。');
        const result = guest ? await request('guest/upgrade',{password},true) :
          await request('change-password',{current_password:byId('phrase-current').value,new_password:password},true);
        if (!ui.active()) return;
        ui.dispose();
        saveUserSession(result);
        updateAuthUI();
        notify(guest?'设置好了。下次可以用昵称和密码登录。':'密码已修改。');
      });
    };
  }
  function manage(notify = msg => showToast(msg,'success')) {
    if (!isLoggedIn() || document.querySelector('.identity-panel')) return;
    const guest = currentUser.is_guest;
    const ui = panel('guest-profile','我的身份',`
      <div class="identity-name"><strong></strong><span>${guest?'访客':'正式账号'}</span></div>
      <div class="charm-card"><span>专属彩蛋</span><strong id="guest-charm"></strong></div>
      ${guest?`<p>这个浏览器会记住你。清除浏览数据前，先换设备或设个密码，免得找不回来。</p>
        <button class="guest-primary" type="button" id="make-transfer">生成换设备码</button>
        <div id="code-box" hidden><strong id="guest-code"></strong><p>在新设备点「登录 → 换设备」。5 分钟内有效，只能用一次，请勿转发。</p></div>
        <button class="guest-link" type="button" id="guest-upgrade" aria-expanded="false">设置密码，保留账号</button>
        ${passwordForm(true)}`:
        '<button type="button" class="guest-primary" id="change-password-btn">修改密码</button>'}`);
    const {dialog,active,dispose,run} = ui;
    dialog.querySelector('.identity-name strong').textContent = currentUser.username;
    const charms = ['小狗不加冰','月亮请假了','拿铁七分甜','草莓打烊了','土星来电'];
    byId('guest-charm').textContent = currentUser.charm || charms[currentUser.user_id % charms.length];
    if (!guest) {
      byId('change-password-btn').onclick = () => {
        dispose();
        bindPasswords(panel('phrase-change','修改密码',passwordForm(false)), false, notify);
      };
      return;
    }
    bindPasswords(ui,true,notify);
    let expiry;
    const clearCode = () => {
      clearTimeout(expiry);
      dialog.querySelector('#guest-code')?.replaceChildren();
    };
    dialog.addEventListener('close',clearCode,{once:true});
    const make = byId('make-transfer'), codeBox = byId('code-box');
    make.onclick = () => run(async () => {
      clearCode();codeBox.hidden=true;
      const data = await request('guest/transfer',{},true);
      if (!active()) return;
      byId('guest-code').textContent = data.code;
      make.textContent = '生成新码，原码作废';
      codeBox.hidden = false;
      expiry = setTimeout(() => { clearCode();codeBox.hidden=true;make.textContent='重新生成换设备码'; }, data.expires_in*1000);
    });
    const toggle = byId('guest-upgrade'), form = byId('upgrade-form');
    toggle.onclick = () => {
      form.hidden = !form.hidden;
      toggle.setAttribute('aria-expanded', String(!form.hidden));
      toggle.textContent = form.hidden ? '设置密码，保留账号' : '收起设置';
      if (form.hidden) form.reset();
      else byId('upgrade-password').focus();
    };
  }
  function logout() {
    if (!isLoggedIn() || document.querySelector('.identity-panel')) return;
    const reset = () => { clearUserSession();updateAuthUI(); };
    if (!currentUser.is_guest) { reset();return; }
    const ui = panel('guest-leave','要退出这台设备吗？',
      '<p>退出后，这里不会再自动登录。如果没有其他已登录的设备或可用的换设备码，只凭昵称找不回这份记录。</p>'+
      '<button type="button" id="leave-keep" class="guest-primary">先保留身份</button>'+
      '<button type="button" id="leave-confirm" class="guest-link">确认退出</button>');
    byId('leave-keep').onclick = () => { ui.dispose();manage(); };
    byId('leave-confirm').onclick = () => ui.run(async () => {
      await request('guest/leave',{},true);
      if (ui.active()) { ui.dispose();reset(); }
    });
  }
  window.GuestUI = { accessForm,bindAccess,authenticate,resume,manage,logout };
})();
