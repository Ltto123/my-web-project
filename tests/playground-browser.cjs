// 全程拦截请求，只用仓库静态资源和内存响应，禁止写入真实文章或访问外部服务。
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const root = path.resolve(__dirname,'../frontend');
const origin = 'http://127.0.0.1:8988';
const routes = { '/':'BLOG.html', '/lab':'LAB.html', '/library':'library.html', '/vocab':'VOCAB.html', '/herb':'HERB.html', '/personal':'personal.html' };
const post = {id:3,title:'出发的日子',content:'下周六去海边。带上相机。',author:'Ltto',created_at:'2026-10-05T03:00:00Z'};
async function run() {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || path.join(os.homedir(),'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
    args:['--disable-background-networking','--no-proxy-server']});
  try {
    const page = await browser.newPage({viewport:{width:1366,height:850}});
    const errors = [], audio = [], loaded = [];
    page.setDefaultTimeout(5500);
    page.on('pageerror',err => errors.push(String(err)));
    await page.route('**/*',route=>{
      const url = new URL(route.request().url());
      if(url.origin!==origin) return route.abort();
      if(url.pathname.startsWith('/api/')){
        let data = [];
        if(url.pathname.endsWith('/site-config')) data = {};
        if(url.pathname.endsWith('/posts')) data = {posts:[post],total:1,total_pages:1};
        if(url.pathname.endsWith('/posts/3')) data = post;
        return route.fulfill({json:{code:0,data}});
      }
      const file = path.resolve(root,routes[url.pathname] || '.'+url.pathname);
      if(!file.startsWith(root+path.sep) || !fs.existsSync(file)) return route.fulfill({status:404});
      if(file.endsWith('.mp3')) audio.push(url.pathname);
      if(url.pathname.startsWith('/playground/')) loaded.push(path.basename(file));
      return route.fulfill({path:file});
    });
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('blocked');}}});
    });
    const click = selector=>page.locator(selector).click();
    const shot = async name => {
      if(process.env.PLAY_SHOTS) await page.screenshot({path:path.join(os.tmpdir(),'ltto-play-'+name+'.png')});
    };
    const item = async id => {
      await click('#play-open');
      await click('.play-menu [data-play="'+id+'"]');
    };
    const noOverflow = async selector=>{
      const size = await page.locator(selector).evaluate(el=>[el.clientWidth,el.scrollWidth]);
      assert.ok(size[0]+1>=size[1],selector+' '+size);
    };
    await page.goto(origin);
    assert.deepEqual(loaded.sort(),['play.css','play.js']);
    assert.equal(audio.length,0);
    await page.keyboard.press('Alt+j');
    await page.locator('.play-menu').waitFor();
    await shot('menu');
    await click('.play-menu [data-play=card]');
    await page.locator('#pc-text').waitFor();
    await page.selectOption('#pc-scene',{index:3});
    await page.waitForFunction(()=>document.querySelector('#pc-listen')?.disabled===false);
    await shot('card');
    assert.equal(audio.length,0);
    await click('#pc-listen');
    await page.waitForFunction(()=>document.querySelector('#pc-listen').textContent==='暂停');
    await page.waitForFunction(()=>performance.getEntriesByType('resource').some(r=>r.name.endsWith('.mp3')));
    assert.equal(audio.length,1);
    await click('#pc-listen');
    const msg = '夏天的风。🌊 <img src=x> '+ '夕'.repeat(55);
    await page.fill('#pc-text',msg);
    assert.equal(Array.from(await page.inputValue('#pc-text')).length,60);
    await page.fill('#pc-text','周末去看海吧。🌊 <img src=x>');
    await page.selectOption('#pc-audio',{index:3});
    for (const id of [1,2,3,0]) {
      await click('[data-fx="'+id+'"]');
      await page.waitForFunction(()=>{
        const c = document.querySelector('.pc-view canvas');
        const bytes = c.getContext('2d').getImageData(280,170,520,300).data;
        return bytes.some((v,i)=>i%4===0 && v>243);
      });
      await click('#pc-still');
    }
    const download = page.waitForEvent('download');
    await click('#pc-save');
    const png = await download;
    assert.ok(png.suggestedFilename().endsWith('.png'));
    assert.ok(fs.statSync(await png.path()).size>10000);
    await click('#pc-share');
    await page.locator('#pc-link:visible').waitFor();
    const url = await page.inputValue('#pc-link');
    assert.ok(url.startsWith(origin+'/#card='));
    await page.keyboard.press('Escape');
    await page.locator('.play-card').waitFor({state:'detached'});
    await page.goto(url);
    await page.locator('.play-card').waitFor();
    assert.equal(await page.inputValue('#pc-text'),'周末去看海吧。🌊 <img src=x>');
    assert.equal(await page.inputValue('#pc-audio'),'海浪');
    assert.equal(await page.inputValue('#pc-scene'),'秋天');
    assert.equal(await page.locator('.play-card img').count(),0);
    assert.equal(audio.length,1);
    const next = origin+'/#card='+encodeURIComponent(JSON.stringify([1,'另一张明信片',2,4,3,0]));
    await page.goto(next);
    await page.waitForFunction(()=>document.querySelector('.play-card[open] #pc-text')?.value==='另一张明信片');
    await click('.play-card .play-close');
    await page.waitForFunction(()=>!location.hash);
    await page.goto(origin+'/#card='+encodeURIComponent(JSON.stringify([1,'bad',0,1,3,'//other'])));
    await page.locator('.play-note:visible').waitFor();
    assert.equal(await page.locator('.play-card').count(),0);
    await page.goto(origin+'/?post=3');
    await click('.reader-quote');
    await page.locator('#pc-text').waitFor();
    assert.equal(await page.inputValue('#pc-text'),'下周六去海边。');
    assert.equal(await page.getAttribute('#pc-source','href'),'/?post=3');
    await page.keyboard.press('Escape');
    await page.locator('.play-card').waitFor({state:'detached'});
    assert.equal(await page.locator('[data-blog-detail]').count(),1);
    await page.keyboard.press('Escape');
    await page.locator('[data-blog-detail]').waitFor({state:'detached'});
    await click('.card-open-btn');
    await click('.reader-quote');
    await click('#pc-source');
    await page.locator('.play-card').waitFor({state:'detached'});
    await click('.reader-quote');
    await page.locator('.play-card').waitFor();
    await page.goBack();
    await page.locator('.play-card').waitFor({state:'detached'});
    await page.locator('[data-blog-detail]').waitFor({state:'detached'});
    await item('fog');
    await page.waitForFunction(()=>document.querySelector('#fog-pane')?.style.maskImage);
    const mask = await page.locator('#fog-pane').evaluate(el=>el.style.maskImage);
    await page.mouse.move(200,200); await page.mouse.down(); await page.mouse.move(400,550,{steps:5}); await page.mouse.up();
    await page.waitForFunction(before=>document.querySelector('#fog-pane').style.maskImage!==before,mask);
    await shot('fog');
    await click('#fog-reset');
    await page.keyboard.press('Escape');
    await item('terminal');
    await page.fill('#tool-command','<img src=x onerror="alert(1)">');
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#tool-log img').count(),0);
    await click('.tool-samples button:text("weather winter")');
    await page.locator('#weather-panel').waitFor();
    assert.equal(await page.evaluate(()=>document.documentElement.dataset.appearance),'winter');
    await click('#weather-close');
    await item('inspect');
    await page.waitForFunction(()=>Number(document.querySelector('#tool-fps')?.textContent)>0);
    await click('#login-open-btn');
    await page.locator('.tool-inspect').waitFor({state:'hidden'});
    await page.keyboard.press('Escape');
    await click('#tool-lines');
    await click('#tool-power');
    await page.locator('#ltto-physics').waitFor();
    assert.equal(await page.locator('.play-inspecting').count(),0);
    await click('[data-physics="close"]');
    await page.setViewportSize({width:360,height:780});
    await page.goto(origin);
    await shot('home-phone');
    await page.evaluate(()=>{ document.body.style.minHeight='2400px'; window.scrollTo(0,700); });
    await page.waitForSelector('#back-to-top.visible');
    const top = await page.locator('#back-to-top').boundingBox(), opener = await page.locator('#play-open').boundingBox();
    assert.ok(top.y+top.height<opener.y);
    await page.goto(origin+'/#play');
    await page.locator('.play-menu').waitFor();
    await page.keyboard.press('Escape');
    await page.evaluate(()=>{ window.scrollTo(0,0); BlogAppearance.apply('winter',false); });
    await page.waitForSelector('.season-atmosphere[data-running="true"]',{state:'attached'});
    await item('physics');
    await page.waitForSelector('#ltto-physics');
    await page.waitForSelector('.season-atmosphere[data-running="false"]',{state:'attached'});
    await click('[data-physics="close"]');
    await page.waitForSelector('.season-atmosphere[data-running="true"]',{state:'attached'});
    for(const id of ['card','fog','terminal','history','trail']) {
      await item(id);
      await page.locator('.play-'+id+'[open]').waitFor();
      await page.waitForSelector('.season-atmosphere[data-running="false"]',{state:'attached'});
      await noOverflow('.play-'+id);
      await shot(id+'-phone');
      await click('.play-'+id+' .play-close');
      await page.waitForSelector('.season-atmosphere[data-running="true"]',{state:'attached'});
    }
    for(const slug of Object.keys(routes)){
      await page.goto(origin+slug);
      if(!await page.locator('#play-open').isVisible()) throw Error('入口不可见 '+slug);
      await click('#play-open');
      await noOverflow('.play-menu');
      await page.keyboard.press('Escape');
      if(slug==='/vocab'){
        await page.evaluate(()=>document.body.classList.add('vocab-focus-mode'));
        await page.locator('#play-open').waitFor({state:'hidden'});
        await page.keyboard.press('Alt+j');
        assert.equal(await page.locator('dialog[open]').count(),0);
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Playground passed: lazy assets, postcard, single audio, export, share, reader, tools, six pages, phone.');
  } finally {await browser.close();}
}
run().catch(error=>{console.error(error); process.exitCode = 1;});
