/* 仅连接临时库的真实 FastAPI。默认运行 node tests/guest-browser.cjs。 */
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ||
  path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const root = path.resolve(__dirname, '..');
const python = process.env.TREE_PYTHON ||
  path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const origin = 'http://127.0.0.1:8798';
const trees = origin + '/api/v1/trees';
const auth = origin + '/api/v1/auth/';
const legacyPassword = randomBytes(4).toString('hex');
const launcher = String.raw`
import asyncio, os, socket, sys, tempfile, threading, time
from pathlib import Path
import uvicorn

with socket.socket() as listener, tempfile.TemporaryDirectory(prefix="guest-browser-") as temp:
    # 先独占端口。不能连接意外占用该端口的其他服务。
    if hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
        listener.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
    listener.bind(("127.0.0.1", 8798))
    db = Path(temp) / "test.db"
    os.environ["DATABASE_URL"] = "sqlite:///" + db.as_posix()
    from backend import auth, main, models
    assert Path(main.engine.url.database).resolve() == db.resolve()
    server = uvicorn.Server(uvicorn.Config(main.app, log_level="warning",
        timeout_keep_alive=1, timeout_graceful_shutdown=3))
    def monitor():
        while not server.started:
            time.sleep(.02)
        print("ready", flush=True)
        sys.stdin.readline()
        server.should_exit = True
    try:
        # 老用户只有原 bcrypt 散列，未使用新的注册逻辑。
        with models.SessionLocal() as session:
            session.add(models.UserModel(username="old_reader", email="old_reader@local",
                password_hash=auth.hash_password(os.environ.pop("TEST_OLD_PASSWORD"))))
            session.commit()
        threading.Thread(target=monitor, daemon=True).start()
        asyncio.run(server.serve(sockets=[listener]), loop_factory=asyncio.SelectorEventLoop)
    finally:
        main.engine.dispose()
`;

function serve() {
  const child = spawn(python, ['-X', 'utf8', '-B', '-u', '-c', launcher], {
    cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, PYTHON_DOTENV_DISABLED: '1', TEST_OLD_PASSWORD: legacyPassword,
      BLOG_OWNER_USERNAME: 'test_blogger', JWT_SECRET_KEY: randomBytes(32).toString('hex') },
  });
  const done = new Promise(resolve => child.on('close', resolve).on('error', () => resolve(-1)));
  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error('Test server startup timed out')), 25000);
    createInterface({ input: child.stdout }).on('line', line => {
      if (line === 'ready') { clearTimeout(timeout); resolve(); }
    });
    done.then(() => { clearTimeout(timeout); reject(Error('Test server stopped before ready')); });
  });
  return { ready, async close() {
    if (child.exitCode === null) child.stdin.end();
    const timeout = setTimeout(() => child.kill(), 8000);
    const code = await done;
    clearTimeout(timeout);
    assert.equal(code, 0, 'Test server did not shut down normally');
  }};
}

const hidden = (p, selector) => p.locator(selector).waitFor({ state: 'hidden' });
const token = p => p.evaluate(() => getAuthHeaders().Authorization);

async function session(p, username, guest) {
  await p.waitForFunction(({ username, guest }) =>
    currentUser?.username === username && currentUser.is_guest === guest, { username, guest });
  await p.waitForSelector('#identity-btn');
  const id = await p.evaluate(() => currentUser.user_id);
  assert.ok(Number.isSafeInteger(id) && id > 0);
  return id;
}

async function fits(p) {
  assert.ok(await p.evaluate(() => {
    const elements = document.querySelectorAll('.auth-modal-content, #phrase-change, #guest-profile, .blog-header');
    return document.documentElement.scrollWidth <= innerWidth + 1 &&
      [...elements].every(e => !e.offsetWidth || e.scrollWidth <= e.clientWidth + 1);
  }), 'Page or dialog overflows the screen');
}

async function submit(p, route, selector) {
  const [response] = await Promise.all([
    p.waitForResponse(auth + route), p.click(selector),
  ]);
  const request = response.request();
  assert.equal(request.method(), 'POST');
  if (route.startsWith('guest')) {
    const headers = await request.allHeaders();
    assert.equal(headers.origin, origin);
    assert.equal(headers['x-guest-intent'], '1');
  }
  return response;
}

async function login(p, username, password, success = true) {
  await p.click('#login-open-btn');
  await p.fill('#login-username', username);
  await p.fill('#login-password', password);
  const result = await submit(p, 'login', '#login-form [type=submit]');
  if (success) {
    assert.equal((await result.json()).code, 0);
    return session(p, username, false);
  }
  assert.ok(!result.ok() || (await result.json()).code !== 0);
  await p.waitForSelector('#login-error');
  assert.ok(!await token(p));
  await p.click('#auth-modal-close');
}

async function nickname(p, name) {
  await p.click('#register-open-btn');
  await p.fill('#register-username', name);
  const response = await submit(p, 'guest', '#register-form [type=submit]');
  assert.deepEqual(response.request().postDataJSON(), { nickname: name });
  return response.json();
}

async function treeData(p, name) {
  const options = { headers: { Authorization: await token(p) }, maxRedirects: 0 };
  const response = name
    ? await p.request.post(trees, { ...options, data: { name } })
    : await p.request.get(trees, options);
  assert.equal(response.status(), 200);
  const { code, data } = await response.json();
  assert.equal(code, 0);
  return data;
}

async function onlyTree(p, expected) {
  const list = await treeData(p);
  assert.deepEqual(list.map(t => [t.code, t.name]), [[expected.code, expected.name]]);
}

async function loggedOut(p) {
  await p.waitForSelector('#login-open-btn');
  assert.ok(!await token(p));
}

async function checkResumeCookie(p) {
  const cookies = await p.context().cookies(auth + 'guest/resume');
  const cookie = cookies.find(c => c.httpOnly && c.value.length > 0);
  assert.ok(cookie, 'Expected an HttpOnly guest cookie');
  assert.ok(await p.evaluate(value => !document.cookie.includes(value) &&
    [localStorage, sessionStorage].every(store => !JSON.stringify(store).includes(value)), cookie.value));
}

async function expireAndResume(p, reader, expectedId) {
  // 仅替换浏览器保存的 JWT 有效期，保留访客标记、账号及 HttpOnly Cookie。
  await p.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('blog_token'));
    const parts = saved.token.split('.');
    parts[1] = btoa(JSON.stringify({ sub: String(saved.user_id), exp: 1 })).replace(/=+$/, '');
    saved.token = parts.join('.');
    localStorage.setItem('blog_token', JSON.stringify(saved));
  });
  const [response] = await Promise.all([p.waitForResponse(auth + 'guest/resume'), p.reload()]);
  assert.equal((await response.json()).code, 0);
  assert.equal(await session(p, reader, true), expectedId);
}

async function run() {
  const server = serve();
  let browser;
  try {
    await server.ready;
    browser = await chromium.launch({ headless: true,
      executablePath: process.env.CHROMIUM_PATH ||
        path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
      args: ['--disable-background-networking', '--no-proxy-server'] });
    let errors = 0;
    async function newDevice() {
      const device = await browser.newContext({
        viewport: { width: 320, height: 720 }, hasTouch: true, reducedMotion: 'reduce', serviceWorkers: 'block',
      });
      device.setDefaultTimeout(8000);
      device.on('page', p => p.on('pageerror', () => { errors++; }));
      await device.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === origin || url.protocol === 'data:') return route.continue();
        return route.abort();
      });
      return device;
    }
    const context = await newDevice();
    const page = await context.newPage();
    for (const route of ['/personal', '/library', '/herb', '/vocab', '/']) {
      await page.goto(origin + route);
      await page.click('#login-open-btn');
      await page.waitForSelector('#login-username');
      await page.fill('#login-password', legacyPassword);
      await fits(page);
      await page.click('#auth-modal-close');
      assert.ok(!await page.inputValue('#login-password'));
      await page.click('#register-open-btn');
      await page.waitForSelector('#register-username');
      assert.equal(await page.locator('#register-form input:visible').count(), 1);
      await fits(page);
      await page.click('#auth-modal-close');
    }
    console.log('PASS five routes at 320px, username login and nickname-only entry');

    const oldId = await login(page, 'old_reader', legacyPassword);
    const oldTree = await treeData(page, '老账号的树');
    await page.click('#logout-btn');
    await loggedOut(page);

    const reader = '星河';
    const created = await nickname(page, reader);
    assert.equal(created.code, 0);
    const id = await session(page, reader, true);
    assert.equal(id, created.data.user_id);
    assert.notEqual(id, oldId);
    await checkResumeCookie(page);
    const ownTree = await treeData(page, '访客的树');
    await page.reload();
    assert.equal(await session(page, reader, true), id);
    await expireAndResume(page, reader, id);
    await onlyTree(page, ownTree);
    await page.click('#identity-btn');
    await page.waitForSelector('#guest-profile');
    await fits(page);
    const charm = created.data.charm;
    assert.ok(charm && (await page.innerText('#guest-charm')).includes(charm));
    console.log('PASS instant guest entry, private cookie and expired JWT recovery');

    const second = await newDevice();
    const phone = await second.newPage();
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.goto(origin + '/personal');
    assert.equal((await nickname(phone, reader)).code, 10002);
    await phone.waitForSelector('#register-error');
    assert.ok(!await token(phone));
    await phone.click('#auth-modal-close');
    await login(phone, reader, charm, false);
    const issued = await submit(page, 'guest/transfer', '#make-transfer');
    assert.equal((await issued.json()).code, 0);
    await page.waitForFunction(() => {
      const el = document.getElementById('guest-code');
      return el && /^\d{8}$/.test((el.value || el.textContent).replace(/\s/g, ''));
    });
    const code = await page.locator('#guest-code').evaluate(el => (el.value || el.textContent).replace(/\s/g, ''));
    assert.ok(/^\d{8}$/.test(code));
    await page.click('#guest-profile .guest-close');
    await phone.click('#login-open-btn');
    await phone.click('#auth-tab-transfer');
    await phone.fill('#transfer-code', code);
    await fits(phone);
    const redeemed = await submit(phone, 'guest/redeem', '#transfer-form [type=submit]');
    assert.equal((await redeemed.json()).code, 0);
    assert.equal(await session(phone, reader, true), id);
    await checkResumeCookie(phone);
    await onlyTree(phone, ownTree);
    // 第三台设备没有 Cookie，排除“已登录所以不能兑换”的干扰。
    const third = await newDevice();
    const replay = await third.request.post(auth + 'guest/redeem', { data: { code }, maxRedirects: 0,
      headers: { Origin: origin, 'X-Guest-Intent': '1' } });
    assert.ok([400, 401, 403, 409, 410].includes(replay.status()) ||
      (replay.ok() && (await replay.json()).code !== 0), 'Used transfer code was accepted');
    await third.close();
    console.log('PASS duplicate name rejected, charm is not a password, one-time transfer preserves tree');

    const password = randomBytes(3).toString('hex');
    await phone.click('#identity-btn');
    await phone.click('#guest-upgrade');
    await phone.fill('#upgrade-password', password.slice(1));
    await phone.fill('#upgrade-repeat', password.slice(1));
    await phone.click('#upgrade-form [type=submit]');
    await phone.waitForSelector('#guest-profile .guest-alert:visible');
    assert.match(await phone.innerText('#guest-profile .guest-alert'), /6 个字符/);
    await phone.fill('#upgrade-password', password);
    await phone.fill('#upgrade-repeat', password);
    await fits(phone);
    const upgraded = await submit(phone, 'guest/upgrade', '#upgrade-form [type=submit]');
    assert.equal((await upgraded.json()).code, 0);
    await hidden(phone, '#guest-profile');
    assert.equal(await session(phone, reader, false), id);
    await onlyTree(phone, ownTree);
    await phone.click('#logout-btn');
    await loggedOut(phone);
    await phone.reload();
    await loggedOut(phone);
    // 两个标签页都在取昵称，第一个请求挂起时提交第二份。不能把身份和设备凭据分别留给两人。
    const concurrent = await newDevice();
    const leftTab = await concurrent.newPage(), rightTab = await concurrent.newPage();
    for (const tab of [leftTab,rightTab]) {
      await tab.goto(origin + '/#start');
      await tab.fill('#register-username',tab === leftTab ? '山茶花' : '月见草');
    }
    let release;
    const blocked = new Promise(resolve => { release = resolve; });
    let requests = 0;
    concurrent.on('request', req => { if (req.method() === 'POST' && req.url() === auth+'guest') requests++; });
    await leftTab.route(auth+'guest', async route => { await blocked; await route.continue(); }, { times:1 });
    try {
      await Promise.all([leftTab.waitForRequest(auth+'guest'),leftTab.click('#register-form [type=submit]')]);
      await rightTab.click('#register-form [type=submit]');
    } finally {
      release();
    }
    const sharedId = await session(leftTab,'山茶花',true);
    assert.equal(await session(rightTab,'山茶花',true),sharedId);
    await rightTab.waitForFunction(() => !document.querySelector('#register-form').inert);
    console.log('Concurrent nickname submissions sent', requests, 'creation request(s)');
    assert.equal(requests,1);
    await rightTab.close();
    await expireAndResume(leftTab,'山茶花',sharedId);
    await concurrent.close();
    console.log('PASS simultaneous nickname requests keep a single restorable identity');
    assert.equal(await login(phone, reader, password), id);
    await onlyTree(phone, ownTree);
    await phone.click('#logout-btn');
    await loggedOut(phone);
    console.log('PASS optional upgrade retains the same user and tree after password login');

    assert.equal(await login(phone, 'old_reader', legacyPassword), oldId);
    await onlyTree(phone, oldTree);
    const oldToken = await token(phone);
    const next = randomBytes(3).toString('hex');
    await phone.click('#identity-btn');
    await phone.click('#change-password-btn');
    await phone.fill('#phrase-current', legacyPassword);
    await phone.fill('#phrase-new', next);
    await phone.fill('#phrase-repeat', next);
    await fits(phone);
    const changed = await submit(phone, 'change-password', '#phrase-change [type=submit]');
    assert.equal((await changed.json()).code, 0);
    await hidden(phone, '#phrase-change');
    assert.equal(await session(phone, 'old_reader', false), oldId);
    assert.equal((await phone.request.get(trees, {
      headers: { Authorization: oldToken }, maxRedirects: 0,
    })).status(), 401);
    await phone.click('#logout-btn');
    await loggedOut(phone);
    await login(phone, 'old_reader', legacyPassword, false);
    assert.equal(await login(phone, 'old_reader', next), oldId);
    await onlyTree(phone, oldTree);
    await phone.click('#logout-btn');
    await loggedOut(phone);
    console.log('PASS legacy account, password rotation, old token revoked and original tree untouched');

    assert.equal((await nickname(phone, '冬雪')).code, 0);
    await session(phone, '冬雪', true);
    await phone.click('#logout-btn');
    const left = await submit(phone, 'guest/leave', '#leave-confirm');
    assert.ok(left.ok());
    await loggedOut(phone);
    await phone.reload();
    await loggedOut(phone);
    assert.equal(errors, 0, 'Unexpected browser error');
    console.log('PASS confirmed logout does not resume guest on reload');
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
}

run().catch(error => {
  // Playwright 默认错误可能包含 fill 的参数。仅输出错误类型与测试位置。
  console.error(error.name, String(error.stack).split('\n').filter(line =>
    line.trim().startsWith('at ') && line.includes('guest-browser.cjs')).join('\n'));
  process.exitCode = 1;
});
