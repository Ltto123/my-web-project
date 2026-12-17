/* 真实 FastAPI + 临时数据库。独立浏览器分别扮演桌面树主和手机访客。 */
const assert = require('node:assert/strict');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { createInterface } = require('node:readline');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ||
  path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const root = path.resolve(__dirname, '..');
const python = process.env.TREE_PYTHON ||
  path.join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const origin = 'http://127.0.0.1:8797';
const start = origin + '/games/tree/index.html';
const draft = start + '?draft=1';
const blogOwner = 'test_blog_owner';
const password = randomBytes(16).toString('hex');

// 只在隔离子进程中推进树的服务器时间，既不改系统时钟，也不在应用中增加测试路由。
const launcher = String.raw`
import asyncio, os, sys, tempfile, threading, time
from pathlib import Path
import uvicorn
with tempfile.TemporaryDirectory(prefix="tree-browser-") as temp:
    db = Path(temp) / "browser.db"
    os.environ["DATABASE_URL"] = "sqlite:///" + db.as_posix()
    from backend import main, models, tree_routes
    assert Path(main.engine.url.database).resolve() == db.resolve()
    # 博主是已存在的老账号。公开注册接口不得创建保留的博主名。
    with models.SessionLocal() as session:
        owner = os.environ["BLOG_OWNER_USERNAME"]
        session.add(models.UserModel(username=owner, email=owner+"@local",
            password_hash=main.hash_password(os.environ.pop("TEST_OWNER_PASSWORD"))))
        session.commit()
    server = uvicorn.Server(uvicorn.Config(main.app, host="127.0.0.1", port=8797,
        log_level="warning", timeout_keep_alive=1, timeout_graceful_shutdown=3))
    def commands():
        while not server.started:
            time.sleep(0.02)
        print("ready", flush=True)
        for cmd in sys.stdin:
            if cmd.strip() == "stop":
                break
            if cmd.strip() == "tomorrow":
                clock = tree_routes._now
                tree_routes._now = lambda: clock() + 86400000
                print("advanced", flush=True)
        server.should_exit = True
    threading.Thread(target=commands, daemon=True).start()
    try:
        # Windows 浏览器关闭连接时，用 Selector 避免 Proactor 未释放套接字。
        asyncio.run(server.serve(), loop_factory=asyncio.SelectorEventLoop)
    finally:
        main.engine.dispose()
`;

function serve() {
  const child = spawn(python, ['-X', 'utf8', '-B', '-u', '-c', launcher], {
    cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, PYTHON_DOTENV_DISABLED: '1', BLOG_OWNER_USERNAME: blogOwner,
      TEST_OWNER_PASSWORD: password, JWT_SECRET_KEY: randomBytes(32).toString('hex') }
  });
  const lines = createInterface({ input: child.stdout });
  const done = new Promise(resolve => {
    child.on('close', resolve);
    child.on('error', err => { console.error(err); resolve(-1); });
  });
  function waitFor(message) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(Error('Test server timeout: ' + message)), 20000);
      const read = line => { if (line === message) finish(); };
      const finish = err => {
        clearTimeout(timer);
        lines.off('line', read);
        if (err) reject(err); else resolve();
      };
      lines.on('line', read);
      done.then(code => finish(Error('Test server stopped: ' + code)));
    });
  }
  return {
    ready: waitFor('ready'),
    tomorrow() {
      const response = waitFor('advanced');
      child.stdin.write('tomorrow\n');
      return response;
    },
    async close() {
      if (child.exitCode === null) child.stdin.end('stop\n');
      assert.equal(await done, 0, 'Test server did not shut down normally');
    }
  };
}

const click = (p, name) => p.locator('#sheet').getByRole('button', { name, exact: true }).click();
const count = (p, n) => p.locator('#amount').getByText(String(n), { exact: true }).waitFor();
const entry = async (p, name) => {
  await p.click('#letters');
  await p.locator('#sheet .entry').filter({ hasText: name }).click();
};
const identity = (p, label) => p.locator('#identity').filter({ hasText: label }).waitFor();
const editCurrent = p => click(p, '继续修改这棵树');
const makeAnother = p => click(p, '给另一位朋友做新树');
async function treeSettings(p) {
  await p.click('#settings');
  await click(p, '树的设置');
  await editCurrent(p);
}
async function saveSettings(p) {
  await p.click('#config [type=submit]');
  await p.locator('#sheet').waitFor({ state: 'hidden' });
}
async function visitTree(p, input, url) {
  await p.click('#visit');
  await p.fill('#visit-code', input);
  await p.click('#visit-form [type=submit]');
  await p.waitForURL(url);
}
async function checkFeatured(p, page, url) {
  const request = listen(p, 'GET', origin + '/api/v1/trees/featured');
  await p.goto(origin + page);
  const featured = await success(await request);
  const link = p.locator('#featured-tree');
  if (url) {
    assert.equal(featured.path, new URL(url).pathname);
    await link.waitFor();
    assert.equal(await link.getAttribute('href'), featured.path);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  } else {
    assert.equal(featured, null);
    assert.ok(await link.isHidden());
    assert.equal(await link.getAttribute('href'), null);
  }
}
const listen = (p, method, url) => p.waitForResponse(r => r.request().method() === method && r.url() === url);
async function success(response) {
  const result = await response.json();
  assert.equal(response.status(), 200, result.detail || result.msg);
  assert.equal(result.code, 0);
  return result.data;
}

// 同一账号先后送给两个朋友。原树有答题信、访客照片和私信。
async function independentGifts(maker, first, second, original) {
  const originalUrl = origin + original.path;
  const rootApi = origin + '/api/v1/trees';
  const originalApi = rootApi + '/' + original.code;
  const writes = [];
  const track = request => {
    if (request.url().startsWith(rootApi) && request.method() !== 'GET') {
      writes.push([request.method(), request.url()]);
    }
  };
  maker.on('request', track);
  const cancelEdit = async () => {
    await maker.getByRole('button', { name: '继续修改这棵树', exact: true }).waitFor();
    await maker.click('#close');
  };
  // 重开受保护的原树，连自动装饰和取下挂件也必须先做选择。
  for (const selector of ['#automatic', '#custom', '#favorites [aria-label="德牧宝宝"]']) {
    await maker.click(selector);
    await cancelEdit();
  }
  await entry(maker, '匿名');
  await click(maker, '取下挂件');
  await cancelEdit();
  await maker.click('#new-tree');
  await maker.locator('#new-tree-form').waitFor();
  await maker.click('#close');
  await maker.click('#share');
  assert.equal(await maker.inputValue('#invite-url'), originalUrl);
  await makeAnother(maker);
  await maker.fill('#new-tree-name', '取消这次制作');
  await maker.click('#close');
  assert.equal(maker.url(), originalUrl);
  assert.deepEqual(writes, [], '取消编辑或取消另做时，不应发送写请求');

  await maker.click('#automatic');
  await makeAnother(maker);
  await maker.fill('#new-tree-name', '送给第二位朋友');
  const created = listen(maker, 'POST', rootApi);
  await maker.click('#new-tree-form [type=submit]');
  const response = await created;
  assert.equal(response.status(), 200);
  const payload = response.request().postDataJSON();
  assert.equal(payload.scene, original.scene);
  assert.equal(payload.seed, original.seed);
  assert.deepEqual(payload.items ?? [], []);
  assert.ok(!payload.primary && !payload.featured && !payload.invitation);
  await maker.waitForURL(u => u.href !== originalUrl && /^\/t\/[\w-]{12}$/.test(u.pathname));
  await maker.locator('#title').filter({ hasText: '送给第二位朋友' }).waitFor();
  await count(maker, 0);
  assert.ok(await maker.isHidden('#sheet'));
  assert.deepEqual(writes, [['POST', rootApi]]);
  const secondUrl = maker.url();
  const secondApi = rootApi + '/' + new URL(secondUrl).pathname.slice(3);
  assert.notEqual(secondApi, originalApi);
  await maker.click('#favorites [aria-label="德牧宝宝"]');
  await maker.click('#write');
  await maker.fill('#message', '只放在第二棵树');
  await maker.fill('#author', '第二份礼物');
  // 模拟在写信过程中切去微信，返回时不能直接写入，也不能丢掉已输入的内容。
  await maker.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await maker.click('#letter [type=submit]');
  await maker.click('#resume-edit [value=cancel]');
  await maker.locator('#feedback').waitFor();
  assert.equal(await maker.inputValue('#message'), '只放在第二棵树');
  assert.deepEqual(writes, [['POST', rootApi]]);
  await maker.click('#letter [type=submit]');
  await maker.click('#resume-edit [value=continue]');
  await count(maker, 1);
  await maker.click('#share');
  assert.equal(await maker.inputValue('#invite-url'), secondUrl);
  await maker.click('#close');
  await maker.click('#automatic');
  await cancelEdit();
  assert.deepEqual(writes, [['POST', rootApi], ['POST', secondApi + '/items']]);
  maker.off('request', track);

  const received = listen(second, 'GET', secondApi);
  await second.goto(secondUrl);
  const newTree = await success(await received);
  assert.equal(newTree.name, '送给第二位朋友');
  assert.equal(newTree.items.length, 1);
  assert.ok(!newTree.featured && !newTree.invitation);
  await identity(second, '朋友的树');
  assert.ok(await second.isHidden('#new-tree'));
  await entry(second, '第二份礼物');
  await click(second, '拆开心愿');
  assert.equal(await second.innerText('.message'), '只放在第二棵树');
  const oldVisit = listen(first, 'GET', originalApi);
  await first.reload();
  const oldTree = await success(await oldVisit);
  assert.equal(oldTree.name, original.name);
  assert.equal(oldTree.invitation, original.invitation);
  assert.equal(oldTree.scene, original.scene);
  assert.equal(oldTree.seed, original.seed);
  assert.deepEqual(oldTree.items.map(i => i.id), original.items.map(i => i.id));
  await entry(first, '冬日双杯');
  await click(first, '抹茶');
  assert.equal(await first.innerText('.message'), '我们明年还去喝！');
  await first.click('#close');
  // 两棵树都在时重新进入实验室，仍能直接回到首棵主树，列表里可找到新树。
  await maker.goto(start);
  await maker.waitForURL(originalUrl);
  await identity(maker, '我的主树');
  await maker.click('#identity');
  await maker.locator('#sheet .entry').filter({ hasText: '送给第二位朋友' }).click();
  await maker.waitForURL(secondUrl);
  await count(maker, 1);
  await maker.click('#settings');
  await click(maker, '删除这棵树');
  await click(maker, '确认删除');
  await maker.waitForURL(originalUrl);
  await identity(maker, '我的主树');
  await count(maker, 2);
  await second.context().close();
  console.log('PASS mobile separate trees, cancelled edits, post-share protection and independent invitations');
}

async function run() {
  const server = serve();
  let browser;
  const errors = [];
  try {
    await server.ready;
    browser = await chromium.launch({
      headless: true, args: ['--no-proxy-server', '--disable-background-networking'],
      executablePath: process.env.CHROMIUM_PATH ||
        path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe')
    });
    async function session(width, height) {
      const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: width < 500 });
      const p = await context.newPage();
      p.setDefaultTimeout(6500);
      p.on('pageerror', e => errors.push(e.message));
      await p.route('**/*', route => {
        const url = new URL(route.request().url());
        if (url.origin === origin || url.protocol === 'data:') return route.continue();
        errors.push('unexpected network origin ' + url.origin);
        return route.abort();
      });
      return p;
    }
    const owner = await session(1280, 860);
    const visitor = await session(390, 844);
    async function signIn(p) {
      await p.locator('#access').waitFor();
      if (await p.isHidden('#password')) await p.click('#access [data-access-mode="login"]');
      await p.fill('#account', blogOwner);
      await p.fill('#password', password);
      await p.click('#access [type=submit]');
    }
    async function transferCode(p) {
      const value = await p.evaluate(async () => {
        const { data } = await requestJson('/api/v1/auth/guest/transfer', {
          method: 'POST', headers: { ...getAuthHeaders(), 'X-Guest-Intent': '1' },
          cache: 'no-store', body: '{}',
        });
        return data.code;
      });
      assert.ok(typeof value === 'string' && value.length > 0);
      return value;
    }
    async function redeem(p, value) {
      await p.click('#access [data-access-mode="transfer"]');
      await p.fill('#transfer-code', value);
      await p.click('#access [type=submit]');
    }
    await owner.goto(start);
    await identity(owner, '游客体验');
    await owner.click('#host-tree');
    await owner.getByText('博主还没有展示圣诞树', {exact:true}).waitFor();
    await owner.click('#close');
    await owner.click('#favorites [aria-label="两杯冬日"]');
    await owner.click('#write');
    await owner.fill('#message', '我们明年还去喝！');
    await owner.fill('#author', '冬日双杯');
    await owner.check('#quiz');
    await owner.selectOption('#type', 'choice');
    await owner.fill('#question', '绿色那杯是什么？');
    await owner.fill('#answers', '抹茶\n芒果');
    await owner.fill('#answer', '抹茶');
    await owner.click('#letter [type=submit]');
    await count(owner, 1);
    await owner.reload();
    await count(owner, 1);
    await owner.click('#share');
    await signIn(owner);
    await owner.fill('#tree-name', '一棵共享树');
    assert.ok(!await owner.isChecked('#featured'), '普通分享不应自动展示');
    await owner.fill('#intro', '一起挂心愿');
    await owner.click('#config [type=submit]');
    const url = await owner.locator('#invite-url').inputValue();
    assert.equal(new URL(url).origin, origin);
    assert.match(new URL(url).pathname, /^\/t\/[a-zA-Z0-9_-]{12}$/);
    assert.equal(new URL(url).search + new URL(url).hash, '');
    const api = origin + '/api/v1/trees/' + new URL(url).pathname.slice(3);
    await owner.click('#close');
    await identity(owner, '我的主树');
    await visitor.goto(start);
    const visit = listen(visitor, 'GET', api);
    await visitTree(visitor, new URL(url).pathname.slice(3), url);
    const tree = await success(await visit);
    assert.equal(tree.owner, false);
    assert.equal(tree.authenticated, false);
    assert.equal(tree.featured, false);
    assert.equal(tree.members_only, false);
    assert.equal(tree.name, '一棵共享树');
    assert.equal(tree.items.length, 1);
    assert.equal('answer' in tree.items[0], false);
    assert.equal('message' in tree.items[0], false);
    await identity(visitor, '朋友的树');
    assert.equal(await visitor.locator('#automatic').isVisible(), false);
    console.log('PASS draft, existing account sign-in, publish, mobile short link');

    await visitor.click('#visit');
    await click(visitor, '收藏这棵树');
    await visitor.goto(start);
    await visitor.click('#visit');
    await visitor.locator('#bookmarks button.entry').filter({ hasText: '一棵共享树' }).click();
    await visitor.waitForURL(url);
    await count(visitor, 1);
    console.log('PASS mobile invitation code and explicit bookmark across page loads');

    await entry(visitor, '冬日双杯');
    await click(visitor, '芒果');
    await visitor.locator('#feedback').waitFor();
    assert.match(await visitor.innerText('#feedback'), /还没猜对/);
    assert.equal(await visitor.locator('.message').count(), 0);
    await click(visitor, '抹茶');
    assert.equal(await visitor.innerText('.message'), '我们明年还去喝！');
    await visitor.click('#close');
    console.log('PASS incorrect and correct answers');

    // 从同一幅小图分别制作公开挂件和私密信内照片，确保两者采用不同的数据路径。
    async function photo(selector) {
      await visitor.click(selector);
      await visitor.setInputFiles('.tw-workshop input[type=file]', path.join(root, 'frontend/games/tree/forest-mini.webp'));
      await visitor.click('.tw-workshop [data-save]');
    }
    await photo('#custom');
    await visitor.click('#write');
    await visitor.fill('#message', '请树主保密');
    await visitor.fill('#author', '署名不应出现');
    await visitor.check('#anonymous');
    assert.ok(await visitor.isChecked('#private'));
    await photo('#attach');
    const added = listen(visitor, 'POST', api + '/items');
    await visitor.click('#letter [type=submit]');
    const hidden = await success(await added);
    assert.match(hidden.undo_token, /^[\w-]{43}$/);
    assert.equal(hidden.nickname, '匿名');
    assert.ok(hidden.private && hidden.has_gift && hidden.image && !hidden.can_open);
    assert.equal('gift' in hidden, false);
    assert.doesNotMatch(JSON.stringify(hidden), /请树主保密|署名不应出现/);
    await count(visitor, 2);
    await entry(visitor, '我送的');
    assert.match(await visitor.innerText('#contents'), /仅树主可见/);
    await visitor.getByRole('button', { name: '撤回我的挂件', exact: true }).waitFor();
    await visitor.click('#close');
    await owner.reload();
    await count(owner, 2);
    await entry(owner, '匿名');
    await click(owner, '拆开心愿');
    assert.equal(await owner.innerText('.message'), '请树主保密');
    await owner.waitForFunction(() => document.querySelector('.gift')?.naturalWidth > 0);
    await owner.click('#close');
    console.log('PASS private anonymous letter, DIY ornament and enclosed photo');

    // 在独立设备上先以访客身份试换景，再从私信入口登录为树主。
    const other = await session(390, 844);
    await other.goto(url);
    await count(other, 2);
    await other.click('#scene');
    await click(other, '星空圣诞');
    assert.equal(await other.innerText('#scene span'), '星空圣诞');
    await entry(other, '匿名');
    assert.doesNotMatch(await other.innerText('#contents'), /撤回我的挂件|请树主保密/);
    await click(other, '我是树主，登录拆信');
    await signIn(other);
    await other.locator('#automatic').waitFor();
    await other.click('#close');
    assert.equal(await other.innerText('#scene span'), '雪夜森林');
    await other.click('#scene');
    await editCurrent(other);
    await click(other, '草莓奶油');
    await other.locator('#sheet').waitFor({ state: 'hidden' });
    assert.equal(await other.innerText('#scene span'), '草莓奶油');
    const changedSeed = listen(other, 'PATCH', api);
    await other.click('#automatic');
    assert.notEqual((await success(await changedSeed)).seed, tree.seed);
    const original = listen(other, 'GET', api);
    await other.reload();
    await count(other, 2);
    assert.equal(await other.innerText('#scene span'), '草莓奶油');
    console.log('PASS guest preview resets when signing in as tree owner');
    await independentGifts(other, visitor, await session(320, 680), await success(await original));

    // 已有个人草稿时取消分享，后续编辑只能进入账号草稿。重新分享时只发送访客草稿。
    await other.goto(start);
    await other.waitForURL(url);
    await identity(other, '我的主树');
    await other.goto(draft);
    await identity(other, '我的草稿');
    await other.click('#favorites [aria-label="德牧宝宝"]');
    await other.click('#hang');
    await count(other, 1);
    const logout = async () => {
      await other.click('#settings');
      await click(other, '退出当前身份');
      await identity(other, '游客体验');
    };
    await logout();
    await count(other, 0);
    await other.click('#favorites [aria-label="两杯冬日"]');
    await other.click('#hang');
    await count(other, 1);
    await other.click('#share');
    await signIn(other);
    await other.locator('#config').waitFor();
    assert.match(await other.innerText('#contents'), /访客草稿/);
    await other.click('#close');
    await other.click('#favorites [aria-label="小狗兜风"]');
    await other.click('#write');
    await other.fill('#message', '只保存到我的草稿');
    await other.check('#private');
    await other.click('#letter [type=submit]');
    await count(other, 2);
    await logout();
    await count(other, 1);
    assert.doesNotMatch(await other.evaluate(() => localStorage.getItem('ltto.wish-tree.v1.guest')), /只保存到我的草稿/);
    await other.click('#share');
    await signIn(other);
    await other.check('#primary');
    const published = listen(other, 'POST', origin + '/api/v1/trees');
    await other.click('#config [type=submit]');
    // 发布后立刻跳转，旧页面的响应正文可能已被 Chromium 回收。
    const response = await published;
    assert.equal(response.status(), 200);
    assert.deepEqual(response.request().postDataJSON().items.map(i => i.kind), ['drinks']);
    const selected = await other.locator('#invite-url').inputValue();
    assert.notEqual(selected, url);
    assert.equal(await other.locator('#branches .real').evaluate(el => el.item.kind), 'drinks');
    await other.click('#close');
    await other.goto(start);
    await other.waitForURL(selected);
    await identity(other, '我的主树');
    await count(other, 1);
    await other.click('#settings');
    await click(other, '删除这棵树');
    await click(other, '确认删除');
    await other.waitForURL(url);
    await identity(other, '我的主树');
    await other.click('#settings');
    await click(other, '打开本机草稿');
    await other.waitForURL(draft);
    await identity(other, '我的草稿');
    await count(other, 2);
    assert.equal(await other.evaluate(() => localStorage.getItem('ltto.wish-tree.v1.guest')), null);
    // 旧页面发布两枚挂件，另一标签页新加的第三枚仍应存在本机草稿里。
    const newer=await other.context().newPage();
    await newer.goto(draft);
    await count(newer, 2);
    await newer.click('#favorites [aria-label="两杯冬日"]');
    await newer.click('#hang');
    await count(newer, 3);
    await other.click('#share');
    await other.click('#config [type=submit]');
    const remaining = await other.locator('#invite-url').inputValue();
    assert.notEqual(remaining, url);
    await count(other, 2);
    await newer.reload();
    await count(newer, 3);
    await newer.close();
    await other.close();
    console.log('PASS account draft isolated on guest cancellation, publish and reload');

    await visitor.click('#favorites [aria-label="小狗兜风"]');
    await visitor.click('#write');
    await visitor.uncheck('#private');
    await visitor.fill('#author', '定时信');
    await visitor.fill('#message', '现在是明天啦');
    await visitor.check('#quiz');
    await visitor.fill('#question', '现在是什么时候？');
    await visitor.fill('#answer', '明天');
    await visitor.check('#timed');
    const date = await visitor.evaluate(() => {
      const later = new Date(Date.now() + 3600000);
      return new Date(later.getTime() - later.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    });
    await visitor.fill('#date', date);
    const lock = listen(visitor, 'POST', api + '/items');
    await visitor.click('#letter [type=submit]');
    const timed = await success(await lock);
    assert.ok(timed.locked && timed.has_question && !timed.question && !timed.message);
    await owner.reload();
    await count(owner, 3);
    await entry(owner, '定时信');
    await owner.locator('.countdown').waitFor();
    assert.doesNotMatch(await owner.innerText('#contents'), /现在是明天啦|现在是什么时候/);
    await owner.click('#close');
    await server.tomorrow();
    await owner.reload();
    await count(owner, 3);
    await entry(owner, '定时信');
    await owner.fill('#guess', '明天');
    await click(owner, '看看猜对了吗');
    assert.equal(await owner.innerText('.message'), '现在是明天啦');
    await click(owner, '调整位置');
    await editCurrent(owner);
    await owner.focus('#placement');
    await owner.keyboard.press('ArrowLeft');
    await owner.click('#hang');
    await owner.locator('#editor').waitFor({ state: 'hidden' });
    await entry(owner, '定时信');
    await click(owner, '取下挂件');
    await click(owner, '确认取下');
    await count(owner, 2);
    console.log('PASS timed letter, reveal after server date change, move and remove');

    // 全新的浏览器用链接串门。访客能撤回本机发送的挂件，但不能读私信或替其他人撤回。
    const member = await session(360, 800);
    await member.goto(start);
    await member.click('#visit');
    await member.fill('#visit-code', 'https://unrelated.invalid' + new URL(url).pathname);
    await member.click('#visit-form [type=submit]');
    await member.locator('#feedback').waitFor();
    assert.equal(member.url(), start);
    await member.click('#close');
    await visitTree(member, url, url);
    await count(member, 2);
    await member.click('#share');
    await member.fill('#message', '只有树主能读这封信');
    await member.fill('#author', '不公开的署名');
    assert.ok(await member.isChecked('#private'));
    await member.click('#letter [type=submit]');
    await count(member, 3);
    await visitor.reload();
    await count(visitor, 3);
    await visitor.click('#letters');
    const inbox = visitor.locator('#sheet .entry');
    assert.equal(await inbox.filter({ hasText: '我送的' }).count(), 1);
    assert.doesNotMatch(await visitor.innerText('#contents'), /不公开的署名/);
    await inbox.filter({ hasText: '仅树主可见', hasNotText: '我送的' }).click();
    assert.doesNotMatch(await visitor.innerText('#contents'), /只有树主能读这封信|撤回我的挂件/);
    await visitor.click('#close');
    await member.reload();
    await count(member, 3);
    await entry(member, '我送的');
    await click(member, '撤回我的挂件');
    await click(member, '确认撤回');
    await count(member, 2);
    await owner.reload();
    await count(owner, 2);
    console.log('PASS same-site link, reject external URL, guest receipt survives reload, sender-only withdrawal');

    // 博主需明确选择展示，开启后从实验室和个人动态均可串门，即使对方不接受游客留言。
    const reader = await session(375, 812);
    await checkFeatured(reader, '/lab', null);
    const stale = await owner.context().newPage();
    await stale.goto(url);
    await treeSettings(stale);
    await treeSettings(owner);
    assert.ok(!await owner.isChecked('#featured'));
    await owner.check('#featured');
    await owner.check('#members');
    await saveSettings(owner);
    await stale.fill('#tree-name', '改名不改变收件权限');
    const patchName = listen(stale, 'PATCH', api);
    await saveSettings(stale);
    const renamed = await success(await patchName);
    assert.ok(renamed.members_only && renamed.featured);
    assert.equal(renamed.name, '改名不改变收件权限');
    await stale.close();
    await checkFeatured(reader, '/lab', url);
    await checkFeatured(reader, '/personal', url);
    assert.ok(await reader.isHidden('#manage-tree'));
    await reader.click('#featured-tree');
    await reader.waitForURL(url);
    await identity(reader, '博主的树');
    await reader.click('#host-tree');
    await identity(reader, '游客体验');
    assert.equal(await reader.innerText('#host-tree'), '去看博主的树');
    await reader.click('#host-tree');
    await reader.waitForURL(url);
    await identity(reader, '博主的树');
    await count(reader, 2);
    await reader.click('#share');
    await reader.locator('#access').waitFor();
    assert.ok(await reader.isVisible('#account') && await reader.isHidden('#password'));
    assert.equal(await reader.locator('#access input:visible').count(), 1);
    assert.ok(await reader.isVisible('#access [data-access-mode="login"]'));
    assert.ok(await reader.isVisible('#access [data-access-mode="transfer"]'));
    assert.equal(await reader.locator('#letter').count(), 0);
    await reader.click('#close');
    console.log('PASS explicit blogger feature on lab and personal pages, visitors can read before login');

    // 只填昵称即可回到原信件。访客身份不会获得树主权限。
    await member.reload();
    await identity(member, '有昵称可送');
    await member.click('#share');
    const friend = '冬雪';
    await member.fill('#account', friend);
    assert.ok(await member.isHidden('#password'));
    await member.click('#access [type=submit]');
    assert.equal(await member.inputValue('#author'), friend);
    const friendId = await member.evaluate(() => currentUser.is_guest && currentUser.user_id);
    assert.ok(friendId);
    assert.ok(await member.isChecked('#private'));
    await member.fill('#message', '登录后继续写完');
    await member.click('#letter [type=submit]');
    await count(member, 3);
    await member.click('#settings');
    await member.locator('#sheet').getByRole('button', { name: '我的身份', exact: true }).waitFor();
    assert.doesNotMatch(await member.innerText('#contents'), /删除这棵树|树的设置/);
    await member.click('#close');
    await owner.reload();
    await count(owner, 3);
    await entry(owner, friend);
    await click(owner, '拆开心愿');
    assert.equal(await owner.innerText('.message'), '登录后继续写完');
    await owner.click('#close');
    await member.goto(start);
    await identity(member, '我的草稿');
    await count(member, 0);
    await member.click('#share');
    await member.fill('#tree-name', '朋友自己的树');
    await member.click('#config [type=submit]');
    const mine = await member.locator('#invite-url').inputValue();
    assert.notEqual(mine, url);
    // 模拟短会话到期，保留本机身份标记。恢复完成后应打开原主树。
    await member.evaluate(() => {
      const { user_id, username, is_guest } = currentUser;
      localStorage.setItem('blog_token', JSON.stringify({ user_id, username, is_guest }));
    });
    await member.goto(start);
    await member.waitForURL(mine);
    await identity(member, '我的主树');
    assert.equal(await member.evaluate(() => currentUser.user_id), friendId);
    await treeSettings(member);
    assert.ok(await member.locator('#featured').isHidden());
    await member.click('#close');
    await member.click('#identity');
    await member.locator('#sheet .entry').filter({ hasText: '朋友自己的树' }).waitFor();
    assert.equal(await member.locator('#sheet .entry').count(), 1);
    await member.click('#close');
    console.log('PASS nickname resumes gated wish, device restores primary tree without blogger rights');
    await member.click('#host-tree');
    await member.waitForURL(url);
    await identity(member, '博主的树');
    await member.click('#host-tree');
    await member.waitForURL(mine);
    await identity(member, '我的主树');

    // 在另一标签页退出时，原先准备放进私信的照片、表单和撤回权限均不能留在界面上。
    const moveCode = await transferCode(member);
    const peer = await member.context().newPage();
    await peer.goto(url);
    await peer.click('#share');
    await peer.click('#attach');
    await peer.locator('dialog.tw-workshop[open]').waitFor();
    await member.click('#settings');
    await click(member, '退出当前身份');
    await member.click('#leave-confirm');
    // 发出退出请求时照片编辑器和心愿弹窗同时打开，等待两者都关闭。
    await peer.waitForFunction(() => !document.querySelector('dialog[open]'));
    await peer.locator('#share').filter({ hasText:'取昵称送祝福' }).waitFor();
    await peer.click('#letters');
    assert.doesNotMatch(await peer.innerText('#contents'), /我送的|登录后继续写完/);
    await peer.close();
    // 新设备通过一次性码接回同一个身份和云端树。旧设备上的私信撤回凭据不随身份迁移。
    const receiver = await session(320, 680);
    await receiver.goto(start);
    await receiver.click('#identity');
    await redeem(receiver, moveCode);
    await receiver.locator('#sheet .entry').filter({ hasText: '朋友自己的树' }).click();
    await receiver.waitForURL(mine);
    await identity(receiver, '我的主树');
    assert.equal(await receiver.evaluate(() => currentUser.user_id), friendId);
    await receiver.goto(url);
    await count(receiver, 3);
    await receiver.click('#letters');
    assert.doesNotMatch(await receiver.innerText('#contents'), /我送的|登录后继续写完/);
    await receiver.click('#close');
    await member.goto(url);
    await member.click('#share');
    await redeem(member, moveCode);
    await member.locator('#feedback').waitFor();
    assert.ok(!await member.evaluate(() => isLoggedIn()), 'The same transfer code was accepted twice');
    const returnCode = await transferCode(receiver);
    await receiver.context().close();
    await member.fill('#transfer-code', returnCode);
    await member.click('#access [type=submit]');
    await member.locator('#letter').waitFor();
    assert.equal(await member.inputValue('#author'), friend);
    assert.equal(await member.evaluate(() => currentUser.user_id), friendId);
    await member.fill('#message', '升级身份也要保留这段未发出的心愿');
    // 在同设备另一页设置密码。身份 ID、云端树、本机草稿及编辑中的信件都不得变化。
    const profile = await member.context().newPage();
    await profile.goto(draft);
    await identity(profile, '我的草稿');
    await profile.click('#favorites [aria-label="德牧宝宝"]');
    await profile.click('#hang');
    await count(profile, 1);
    await profile.click('#settings');
    await click(profile, '我的身份');
    await profile.click('#guest-upgrade');
    const accountPassword = randomBytes(16).toString('hex');
    await profile.fill('#upgrade-password', accountPassword);
    await profile.fill('#upgrade-repeat', accountPassword);
    await profile.click('#upgrade-form [type=submit]');
    await member.waitForFunction(() => isLoggedIn() && !currentUser.is_guest);
    assert.equal(await member.evaluate(() => currentUser.user_id), friendId);
    assert.equal(await member.inputValue('#message'), '升级身份也要保留这段未发出的心愿');
    await profile.reload();
    await identity(profile, '我的草稿');
    await count(profile, 1);
    await profile.goto(start);
    await profile.waitForURL(mine);
    await identity(profile, '我的主树');
    await profile.close();
    await member.click('#close');
    await member.click('#cancel');
    console.log('PASS cross-tab logout, single-use device transfer and upgrade preserving tree, draft and letter');

    await treeSettings(owner);
    await owner.uncheck('#accept');
    assert.ok(await owner.isDisabled('#members'));
    await owner.uncheck('#featured');
    await saveSettings(owner);
    await checkFeatured(reader, '/personal', null);
    await checkFeatured(reader, '/lab', null);
    await member.goto(url);
    await count(member, 3);
    await identity(member, '暂停收件');
    assert.ok(await member.isDisabled('#custom'));
    await entry(member, '我送的');
    await click(member, '撤回我的挂件');
    await click(member, '确认撤回');
    await count(member, 2);
    await visitor.reload();
    await count(visitor, 2);
    assert.ok(await visitor.isDisabled('#custom'));
    await visitor.click('#favorites [aria-label="德牧宝宝"]');
    assert.match(await visitor.innerText('#notice'), /关闭|暂停/);
    await owner.click('#settings');
    await click(owner, '删除这棵树');
    await click(owner, '确认删除');
    await owner.waitForURL(remaining);
    await identity(owner, '我的主树');
    const deleted = listen(visitor, 'GET', api);
    await visitor.reload();
    assert.equal((await deleted).status(), 404);
    await visitor.locator('#sheet').waitFor();
    assert.match(await visitor.innerText('#contents'), /找不到这棵树/);
    // 个人空间可选择已有树或展示草稿，不应在进入页面时自动公开。
    await owner.goto(origin+'/personal');
    await owner.click('#manage-tree');
    await owner.getByText('选择要展示的圣诞树', {exact:true}).waitFor();
    assert.ok((await owner.innerText('#sheet .entry')).includes(remaining.slice(-4)));
    await owner.click('#sheet .entry');
    await owner.locator('#featured').waitFor();
    assert.ok(await owner.isChecked('#featured'));
    assert.ok((await owner.innerText('#config')).includes(remaining.slice(-4)));
    assert.equal(await owner.locator('#tree-name, #intro').count(), 0);
    await owner.click('#close');
    await checkFeatured(reader,'/personal',null);
    await owner.click('#settings');
    await click(owner,'删除这棵树');
    await click(owner,'确认删除');
    await identity(owner,'我的草稿');
    assert.equal(await owner.innerText('#host-tree'),'展示到个人空间');
    // 零云端树的博主从游客体验登录，不要把刚摆好的草稿换成空树。
    const firstVisit=await session(320,680);
    await firstVisit.goto(start);
    await firstVisit.click('#favorites [aria-label="德牧宝宝"]');
    await firstVisit.click('#hang');
    await count(firstVisit,1);
    await firstVisit.click('#host-tree');
    await click(firstVisit,'我是博主，登录展示');
    await signIn(firstVisit);
    await click(firstVisit,'展示登录前的草稿（1 件）');
    assert.ok(await firstVisit.isChecked('#featured'));
    assert.match(await firstVisit.innerText('#contents'),/访客草稿（1 件）/);
    await firstVisit.click('#close');
    await firstVisit.click('#host-tree');
    await click(firstVisit,'展示账号草稿（0 件）');
    assert.ok(await firstVisit.isChecked('#featured'));
    await firstVisit.close();
    await checkFeatured(reader,'/personal',null);
    await owner.click('#host-tree');
    assert.ok(await owner.isChecked('#featured'));
    await owner.click('#close');
    await owner.goto(origin+'/personal');
    await owner.click('#manage-tree');
    await owner.locator('#featured').waitFor();
    assert.ok(await owner.isChecked('#featured'));
    await owner.fill('#tree-name','博主的第一棵树');
    await click(owner,'创建并展示');
    await owner.getByText('已展示到个人空间',{exact:true}).waitFor();
    const displayed=owner.url();
    await owner.click('#contents a.primary');
    await owner.locator('#manage-tree .tree-manage-label').waitFor();
    await checkFeatured(reader,'/personal',displayed);
    await reader.goto(start);
    await reader.click('#host-tree');
    await reader.waitForURL(displayed);
    await identity(reader,'博主的树');
    assert.equal(await reader.innerText('#title'),'博主的第一棵树');
    const limited=await session(320,640);
    await limited.addInitScript(()=>Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Blocked','SecurityError')}}));
    await limited.goto(start);
    await limited.click('#favorites [aria-label="小狗兜风"]');
    await limited.click('#hang');
    await count(limited,1);
    await limited.click('#host-tree');
    await limited.locator('#sheet a[target="_blank"]').waitFor();
    assert.equal(limited.url(),start);
    await click(limited,'留在当前页');
    await count(limited,1);
    await limited.close();
    console.log('PASS featured tree direct access, return home, owner zero-tree setup and privacy before confirmation');
    assert.deepEqual(errors, []);
    console.log('PASS pause contributions, delete tree and reload expired invite');
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
}

run().catch(error => {
  // Playwright 的错误消息可能含有口令，只输出测试位置。
  console.error(error.name, String(error.stack).split('\n').filter(line =>
    line.trim().startsWith('at ') && line.includes('tree-share-browser.cjs')).join('\n'));
  process.exitCode = 1;
});
