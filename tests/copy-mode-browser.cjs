// 本机浏览器回归，不写入业务数据。用 BLOG_TEST_ORIGIN 指定正在运行的开发站。
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

(async () => {
  const origin = new URL(process.env.BLOG_TEST_ORIGIN || 'http://127.0.0.1:8766').origin;
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname));
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--disable-background-networking', '--no-proxy-server']
  });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    await ctx.route('**/*', route => {
      const request = route.request();
      if (!request.url().startsWith(origin + '/') || request.method() !== 'GET') return route.abort();
      return route.continue();
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(4000);
    const click = selector => page.locator(selector).first().click();
    const text = selector => page.locator(selector).first().innerText();
    const open = path => page.goto(origin + path, { waitUntil:'domcontentloaded' });
    await open('/');
    assert.equal(await text('#copy-toggle'), '看诗意版');
    await page.fill('#search-input', '测试查询');
    await click('#copy-toggle');
    assert.equal(await page.inputValue('#journal #search-input'), '测试查询');
    assert.equal(await text('#copy-toggle'), '看实话版');
    await click('#appearance-btn');
    await click('[data-choose-appearance="summer"]');
    await click('[data-scene-option="meadow"]');
    await click('.appearance-done');
    await page.waitForSelector('.season-main-photo[data-scene="meadow"]');
    await click('#copy-toggle');
    assert.equal(await page.inputValue('.plain-cover #search-input'), '测试查询');
    assert.match(await page.getAttribute('.plain-landscape', 'src'), /meadow/);
    await click('#login-open-btn');
    await page.fill('#login-password', 'sample-value');
    await click('#login-form .studio-password-toggle');
    assert.equal(await page.getAttribute('#login-password','type'), 'text');
    await click('#auth-tab-register');
    assert.equal(await text('#auth-heading'), '取个名字吧');
    assert.equal(await page.getAttribute('#login-password','type'), 'password');
    await page.keyboard.press('Escape');
    await click('#login-open-btn');
    assert.equal(await page.inputValue('#login-password'), '');
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const draft = document.querySelector('#post-content');
      draft.value = '\n第一行';
      draft.setSelectionRange(0, 0);
      document.querySelector('[data-md="### "]').click();
      const node = document.createElement('div');
      node.id = 'author-test';
      node.setAttribute('data-user-content', '');
      node.innerHTML = '<span data-plain="不能替换">作者原文</span>';
      document.body.append(node);
    });
    assert.equal(await page.inputValue('#post-content'), '### \n第一行');
    const peer = await ctx.newPage();
    await peer.goto(origin + '/library');
    await peer.click('#copy-toggle');
    await page.waitForFunction(() => document.documentElement.dataset.copy === 'poetic');
    assert.equal(await text('#author-test'), '作者原文');
    await click('#copy-toggle');
    assert.equal(await text('#author-test'), '作者原文');
    await peer.close();
    for (const path of ['/', '/personal', '/library', '/vocab', '/herb', '/lab']) {
      await open(path);
      await click('#section-toggle');
      assert.equal(await page.locator('#main-nav a:visible').count(), 6);
      await page.keyboard.press('Escape');
      assert.equal(await page.getAttribute('#section-toggle', 'aria-expanded'), 'false');
      for (const width of [320, 390, 1024, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        for (const mode of ['plain', 'poetic']) {
          const issues = await page.evaluate(async mode => {
            UIcopy.apply(mode, false);
            await new Promise(requestAnimationFrame);
            const out = [];
            if (document.documentElement.scrollWidth > innerWidth + 1) out.push('overflow');
            for (const item of document.querySelectorAll('.blog-header button,#main-nav a')) {
              if (item.getBoundingClientRect().width && (item.offsetHeight < 44 || parseFloat(getComputedStyle(item).fontSize) < 16)) out.push(item.id || item.innerText);
            }
            return out;
          }, mode);
          assert.deepEqual(issues, [], path+' '+width+' '+mode+' '+issues);
        }
      }
      await page.setViewportSize({ width: 390, height: 844 });
    }
    assert.deepEqual(errors, []);
    console.log('PASS copy switching, cross-tab sync, mobile menus, 6 pages, dialogs and draft preservation');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
