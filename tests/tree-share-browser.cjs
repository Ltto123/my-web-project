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

// 只在隔离子进程中推进树的服务器时间，既不改系统时钟，也不在应用中增加测试路由。
const launcher = String.raw`
import asyncio, os, sys, tempfile, threading, time
from pathlib import Path
import uvicorn
with tempfile.TemporaryDirectory(prefix="tree-browser-") as temp:
    db = Path(temp) / "browser.db"
    os.environ["DATABASE_URL"] = "sqlite:///" + db.as_posix()
    from backend import main, tree_routes
    assert Path(main.engine.url.database).resolve() == db.resolve()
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
      JWT_SECRET_KEY: randomBytes(32).toString('hex') }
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
async function treeSettings(p) {
  await p.click('#settings');
  await click(p, '树的设置');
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
    const password = randomBytes(16).toString('hex');
    async function signIn(p, user = blogOwner) {
      await p.fill('#account', user);
      await p.fill('#password', password);
      await p.click('#access [type=submit]');
    }
    await owner.goto(start);
    await identity(owner, '游客体验');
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
    await click(owner, '还没有账号？注册');
    await signIn(owner);
    await owner.fill('#tree-name', '一棵共享树');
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
    console.log('PASS draft, register, sign in, publish, mobile short link');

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
    await click(other, '草莓奶油');
    await other.locator('#sheet').waitFor({ state: 'hidden' });
    assert.equal(await other.innerText('#scene span'), '草莓奶油');
    await other.reload();
    await count(other, 2);
    assert.equal(await other.innerText('#scene span'), '草莓奶油');
    console.log('PASS guest preview resets when signing in as tree owner');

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
      await other.evaluate(() => localStorage.removeItem('blog_token'));
      await other.reload();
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
    await reader.click('#featured-tree');
    await reader.waitForURL(url);
    await identity(reader, '博主的树');
    await count(reader, 2);
    await reader.click('#share');
    await reader.locator('#access').waitFor();
    assert.equal(await reader.locator('#letter').count(), 0);
    await reader.click('#close');
    console.log('PASS explicit blogger feature on lab and personal pages, visitors can read before login');

    // 普通账号从送祝福入口注册并返回原信件，登录状态不代表树主权限。
    await member.reload();
    await identity(member, '登录可送');
    await member.click('#share');
    await click(member, '还没有账号？注册');
    const friend = 'test_tree_friend';
    await signIn(member, friend);
    assert.equal(await member.inputValue('#author'), friend);
    assert.ok(await member.isChecked('#private'));
    await member.fill('#message', '登录后继续写完');
    await member.click('#letter [type=submit]');
    await count(member, 3);
    await member.click('#settings');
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
    await member.goto(start);
    await member.waitForURL(mine);
    await identity(member, '我的主树');
    await treeSettings(member);
    assert.ok(await member.locator('#featured').isHidden());
    await member.click('#close');
    await member.click('#identity');
    await member.locator('#sheet .entry').filter({ hasText: '朋友自己的树' }).waitFor();
    assert.equal(await member.locator('#sheet .entry').count(), 1);
    await member.click('#close');
    console.log('PASS registration resumes gated wish, independent primary tree, no access to blogger settings');

    // 在另一标签页退出时，原先准备放进私信的照片、表单和撤回权限均不能留在界面上。
    const peer = await member.context().newPage();
    await peer.goto(url);
    await peer.click('#share');
    await peer.click('#attach');
    await peer.locator('dialog.tw-workshop[open]').waitFor();
    await member.click('#settings');
    await click(member, '退出登录');
    await peer.locator('dialog[open]').waitFor({ state: 'hidden' });
    await peer.locator('#share').filter({ hasText:'登录送祝福' }).waitFor();
    await peer.click('#letters');
    assert.doesNotMatch(await peer.innerText('#contents'), /我送的|登录后继续写完/);
    await peer.close();
    await member.goto(url);
    await member.click('#share');
    await signIn(member, friend);
    await member.locator('#letter').waitFor();
    await member.click('#close');
    await member.click('#cancel');
    console.log('PASS stale settings preserve permissions and cross-tab logout closes photo editor');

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
    assert.deepEqual(errors, []);
    console.log('PASS pause contributions, delete tree and reload expired invite');
  } finally {
    try { await browser?.close(); } finally { await server.close(); }
  }
}

run().catch(e => { console.error(e); process.exitCode = 1; });
