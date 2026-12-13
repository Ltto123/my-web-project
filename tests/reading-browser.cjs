// 离线浏览器回归。文章接口和剪贴板在隔离上下文中模拟。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const root = path.resolve(__dirname, '../frontend');
const origin = 'http://127.0.0.1:8765';
const articles = [
  ['秋天的银杏', '小路上铺满银杏叶。傍晚经过这里，听见落叶沙沙响。\n\n' + '🍂'.repeat(80) + '\n\n' + '沿着河岸走过小桥。\n\n'.repeat(110)],
  ['银杏树下 <img src=x>', '午后的树影。'],
  ['咖啡豆', '产地和烘焙程度。']
].map(([title, content], i) => ({ id: i + 1, title, content, author:'Ltto', created_at:'2026-10-02T12:00:00Z' }));

async function run() {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || path.join(os.homedir(), 'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
    args: ['--disable-background-networking', '--no-proxy-server']
  });
  try {
    const page = await browser.newPage({ reducedMotion:'reduce' });
    const errors = [];
    page.setDefaultTimeout(5000);
    page.on('pageerror', error => errors.push(error.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname.startsWith('/api/')) {
        let data = {};
        if (url.pathname.endsWith('/posts')) data = { posts:articles, total:articles.length, total_pages:1 };
        if (url.pathname.endsWith('/comments')) data = [];
        if (/posts\/\d+$/.test(url.pathname)) data = articles[Number(url.pathname.split('/').pop()) - 1];
        return route.fulfill({ json:{ code:0, data } });
      }
      const file = path.resolve(root, url.pathname === '/' ? 'BLOG.html' : '.' + url.pathname);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({status:404});
      return route.fulfill({ path:file });
    });
    await page.addInitScript(() => {
      window.addEventListener('ltto-reader-ready', e => { window.ready = e.detail; });
      window.addEventListener('ltto-quote', e => { window.quote = e.detail; });
      Object.defineProperty(navigator, 'clipboard', { value:{ writeText:async url => { window.copied = url; } } });
    });
    const waitReader = id => page.waitForFunction(id => window.ready?.postId === id && window.ready.body.isConnected, id);
    const close = async () => {
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('[data-blog-detail]') && !location.search.includes('post='));
    };
    const first = page.locator('.card-open-btn').first();
    await page.goto(origin + '/?audit=keep');
    const title = await page.title();
    await first.focus();
    await page.keyboard.press('Enter');
    await waitReader(1);
    assert.equal(page.url(), origin + '/?post=1');
    assert.match(await page.title(), /银杏/);
    assert.equal(await page.locator('.reader-related a').count(), 1);
    assert.equal(await page.locator('.reader-related img').count(), 0);
    await page.locator('.reader-share').click();
    assert.equal(await page.evaluate(() => window.copied), page.url());
    await page.evaluate(() => {
      navigator.clipboard.writeText = async () => { throw Error('denied'); };
      document.execCommand = () => false;
    });
    await page.locator('.reader-share').click();
    assert.equal(await page.locator('.reader-link').inputValue(), page.url());
    await page.keyboard.press('Tab');
    await page.locator('.reader-quote').click();
    assert.deepEqual(await page.evaluate(() => window.quote), { title:articles[0].title, text:'小路上铺满银杏叶。', postId:1, url:page.url() });
    assert.equal(await page.locator('#pc-text').inputValue(), '小路上铺满银杏叶。');
    await page.keyboard.press('Escape');
    await waitReader(1);
    await page.evaluate(() => window.getSelection().selectAllChildren(window.ready.body.querySelectorAll('p')[1]));
    await page.locator('.reader-quote').click();
    assert.equal(await page.evaluate(() => window.quote.text), '🍂'.repeat(60));
    assert.equal(await page.locator('#pc-text').inputValue(), '🍂'.repeat(60));
    await page.keyboard.press('Escape');
    await page.evaluate(() => { window.ready.panel.scrollTop = 1200; });
    await close();
    assert.equal(page.url(), origin + '/?audit=keep');
    assert.equal(await page.title(), title);
    assert.ok(await first.evaluate(node => document.activeElement === node));
    assert.match(await page.locator('.read-full-btn').first().textContent(), /继续阅读/);
    await page.goForward();
    await waitReader(1);
    assert.ok(Math.abs(await page.evaluate(() => window.ready.panel.scrollTop) - 1200) < 60);
    await page.reload();
    await waitReader(1);
    assert.ok(Math.abs(await page.evaluate(() => window.ready.panel.scrollTop) - 1200) < 60);
    await page.locator('.reader-top').click();
    assert.equal(await page.evaluate(() => window.ready.panel.scrollTop), 0);
    await page.locator('.reader-related a').click();
    await waitReader(2);
    await page.goBack();
    await waitReader(1);
    await page.goForward();
    await waitReader(2);
    await close();
    assert.equal(page.url(), origin + '/?audit=keep');
    await page.goto(origin + '/?post=3');
    await waitReader(3);
    assert.equal(await page.locator('.reader-related').count(), 0);
    await close();
    assert.equal(page.url(), origin + '/');
    await page.goto(origin + '/?post=2&post=1');
    assert.equal(page.url(), origin + '/');
    await page.goto(origin + '/?post=404');
    await page.waitForSelector('[data-blog-detail] .load-error');
    await close();
    // 图文文章之前已读到一半。再次打开时模拟所有图片仍在加载，不能误判正文已经读完。
    articles.push({ ...articles[2], id:4, title:'六张照片', content:'![照片](/slow-photo.webp)\n\n'.repeat(6) });
    let release;
    let wait = Promise.resolve();
    await page.route('**/slow-photo.webp', async route => {
      await wait;
      await route.fulfill({ path:path.join(root,'assets/seasons/spring-v5.webp') });
    });
    await page.goto(origin+'/?post=4');
    await waitReader(4);
    await page.waitForFunction(()=>window.ready.body.querySelector('img')?.naturalWidth>0);
    await page.evaluate(()=>{ window.ready.panel.scrollTop=window.ready.panel.scrollHeight/2; });
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('blog_reading_v1') || '[]').some(([id])=>id.startsWith('4:')));
    const before = await page.evaluate(()=>localStorage.getItem('blog_reading_v1'));
    wait = new Promise(resolve=>{release=resolve;});
    await page.reload({waitUntil:'domcontentloaded'});
    await waitReader(4);
    await page.waitForTimeout(450);
    await close();
    assert.equal(await page.evaluate(()=>localStorage.getItem('blog_reading_v1')),before);
    release();
    await page.setViewportSize({width:320,height:620});
    for (const look of ['art','spring','summer','autumn','winter']) {
      for (const dark of [true,false]) {
        await page.evaluate(([look, dark]) => {
          localStorage.setItem('blog_appearance', look);
          localStorage.setItem('dark_mode_active', dark);
        }, [look,dark]);
        await page.goto(origin + '/?post=1');
        await waitReader(1);
        assert.ok(await page.evaluate(() => {
          const {panel,body} = window.ready;
          const bar = panel.querySelector('.reader-tools');
          return [panel,body,bar].every(node => node.scrollWidth <= node.clientWidth)
            && [...bar.querySelectorAll('button')].every(btn => btn.offsetHeight >= 44);
        }), look + ' mobile layout');
      }
    }
    assert.deepEqual(errors, []);
    console.log('Reading passed: sharing, quote, Esc, history, progress, related, invalid posts, 5 looks × 2 tones.');
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
