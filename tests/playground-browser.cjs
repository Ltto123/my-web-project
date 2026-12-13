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
    const errors = [], audio = [], loaded = [];
    const cards = new Map(), reads = [];
    let writes = 0, offline = false;
    const handle = route=>{
      const request = route.request();
      const url = new URL(request.url());
      if(url.origin!==origin) return route.abort();
      if(url.pathname==='/api/v1/postcards' && request.method()==='POST'){
        writes++;
        if(offline) return route.abort('internetdisconnected');
        const code = 'card_-'+String(writes).padStart(6,'0');
        cards.set(code,request.postDataJSON());
        return route.fulfill({json:{code:0,data:{code,path:'/c/'+code}}});
      }
      const lookup = url.pathname.match(/^\/api\/v1\/postcards\/([A-Za-z0-9_-]{12})$/);
      if(lookup && request.method()==='GET'){
        const code = lookup[1];
        reads.push(code);
        if(!cards.has(code)) return route.fulfill({status:404,json:{detail:'明信片不存在。'}});
        return route.fulfill({json:{code:0,data:cards.get(code)}});
      }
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
    };
    // 每个接收方都有独立的浏览器存储，只有接口里的明信片共享。
    const newPage = async ()=>{
      const target = await browser.newPage({viewport:{width:1366,height:850}});
      target.setDefaultTimeout(5500);
      target.on('pageerror',err => errors.push(String(err)));
      await target.route('**/*',handle);
      return target;
    };
    const page = await newPage();
    await page.addInitScript(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw Error('blocked');}}});
    });
    const click = selector=>page.locator(selector).click();
    const shortCode = url=>{
      assert.equal(new URL(url).origin,origin);
      assert.match(url.slice(origin.length),/^\/c\/[A-Za-z0-9_-]{12}$/);
      return url.slice(-12);
    };
    // Playwright 的路由拦截不覆盖 302 后续请求。直接模拟服务端的最终地址，保持完全离线。
    const openShort = (target,url)=>target.goto(origin+'/#c='+shortCode(url));
    const share = async ()=>{
      await click('#pc-share');
      await page.locator('#pc-link:visible').waitFor();
      return page.inputValue('#pc-link');
    };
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
    await page.fill('#pc-text','周末去看海吧。🌊\u0085<img src=x>');
    assert.equal(await page.inputValue('#pc-text'),'周末去看海吧。🌊 <img src=x>');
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
    assert.equal(writes,0,'编辑、试听和下载图片均不保存卡片到服务器');
    const url = await share();
    const original = cards.get(shortCode(url));
    assert.deepEqual(original,{text:'周末去看海吧。🌊 <img src=x>',scene:3,sound:3,effect:0,post_id:0});
    assert.equal(await share(),url);
    assert.equal(writes,1,'重复复制沿用已生成的短链接');
    await page.fill('#pc-text','修改后的明信片');
    offline = true;
    const previousHint = await page.textContent('.play-card .play-hint');
    await click('#pc-share');
    await page.waitForFunction(before=>!document.querySelector('#pc-share').disabled &&
      document.querySelector('.play-card .play-hint').textContent!==before,previousHint);
    assert.equal(await page.isVisible('#pc-link'),false,'保存失败时不显示旧链接或包含原文的长链接');
    assert.equal(writes,2);
    offline = false;
    const changed = await share();
    assert.notEqual(changed,url);
    assert.equal(cards.get(shortCode(changed)).text,'修改后的明信片');
    assert.equal(writes,3);
    await page.keyboard.press('Escape');
    await page.locator('.play-card').waitFor({state:'detached'});
    const recipient = await newPage();
    await recipient.addInitScript(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copied=value;}}});
    });
    // 短码查询未完成时点“做明信片”，不能用一张空白新卡覆盖正在打开的卡片。
    let releaseLookup;
    const gate = new Promise(resolve=>{ releaseLookup=resolve; });
    const lookupPath = origin+'/api/v1/postcards/'+shortCode(url);
    await recipient.route(lookupPath,async route=>{await gate; await route.fallback();},{times:1});
    const loading = recipient.waitForRequest(lookupPath);
    await openShort(recipient,url);
    await loading;
    await recipient.click('.play-quick [data-play=card]');
    assert.equal(await recipient.locator('.play-card').count(),0);
    releaseLookup();
    await recipient.locator('.play-card').waitFor();
    assert.deepEqual(reads,[shortCode(url)]);
    assert.equal(await recipient.inputValue('#pc-text'),original.text);
    assert.equal(await recipient.inputValue('#pc-audio'),'海浪');
    assert.equal(await recipient.inputValue('#pc-scene'),'秋天');
    assert.equal(await recipient.getAttribute('[data-fx="0"]','aria-pressed'),'true');
    assert.equal(await recipient.locator('.play-card img').count(),0);
    assert.equal(audio.length,1);
    await recipient.click('#pc-share');
    await recipient.waitForFunction(expected=>window.copied===expected,url);
    assert.equal(writes,3,'接收方转发未修改的卡片也无需重新保存');
    await recipient.keyboard.press('Escape');
    await recipient.waitForFunction(()=>location.href===location.origin+'/');
    await openShort(page,changed);
    await page.locator('.play-card').waitFor();
    assert.equal(await page.inputValue('#pc-text'),'修改后的明信片');
    const next = origin+'/#card='+encodeURIComponent(JSON.stringify([1,'另一张明信片',3,4,4,0]));
    await page.goto(next);
    await page.waitForFunction(()=>document.querySelector('.play-card[open] #pc-text')?.value==='另一张明信片');
    assert.equal(writes,3,'兼容旧链接，只有点击分享才可提交文字');
    const converted = await share();
    assert.equal(writes,4);
    assert.deepEqual(cards.get(shortCode(converted)),{text:'另一张明信片',effect:3,scene:4,sound:4,post_id:0});
    await click('.play-card .play-close');
    await page.waitForFunction(()=>!location.hash);
    await openShort(page,origin+'/c/notfound_-00');
    await page.locator('.play-note:visible').waitFor();
    assert.equal(reads.at(-1),'notfound_-00');
    assert.equal(await page.locator('.play-card').count(),0);
    await page.goto(origin+'/?check=bad#c=bad');
    await page.locator('.play-note:visible').waitFor();
    assert.equal(await page.locator('.play-card').count(),0);
    await page.goto(origin+'/#card='+encodeURIComponent(JSON.stringify([1,'bad',0,1,3,'//other'])));
    await page.locator('.play-note:visible').waitFor();
    assert.equal(await page.locator('.play-card').count(),0);
    await page.goto(origin+'/?post=3');
    await click('.reader-quote');
    await page.locator('#pc-text').waitFor();
    assert.equal(await page.inputValue('#pc-text'),'下周六去海边。');
    assert.equal(await page.getAttribute('#pc-source','href'),'/?post=3');
    const quote = await share();
    assert.equal(cards.get(shortCode(quote)).post_id,3);
    await openShort(recipient,quote);
    assert.equal(await recipient.getAttribute('#pc-source','href'),'/?post=3');
    await recipient.click('#pc-source');
    await recipient.locator('[data-blog-detail="3"]').waitFor();
    await recipient.close();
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
    console.log('Playground passed: lazy assets, postcard, single audio, export, short links, legacy links, offline retry, reader, tools, six pages, phone.');
  } finally {await browser.close();}
}
run().catch(error=>{console.error(error); process.exitCode = 1;});
