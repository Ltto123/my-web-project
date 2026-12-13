/* 本地字体与移动端排版。文章由内存返回，Chrome 报告实际用于绘制文字的字体。 */
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || path.join(os.homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright'));
const origin = 'http://127.0.0.1:8981';
const root = path.resolve(__dirname,'../frontend');
const pages = { '/':'BLOG.html','/personal':'personal.html','/lab':'LAB.html','/herb':'HERB.html','/vocab':'VOCAB.html','/library':'library.html' };
const post = {id:7, title:'四季与时间 2026',author:'Ltto',created_at:'2026-12-01T12:00:00Z',
  content:'今天是 12 月的第一个星期天。雨停以后，屋檐下还在滴水。Keep reading 123。 \n\n## 冬天的声音\n\n温度降了下来，推开窗户就能听见树上的鸟叫。'};
async function run(){
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || path.join(os.homedir(),'AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe'),
    args:['--disable-background-networking','--no-proxy-server']});
  try {
    const page = await browser.newPage({reducedMotion:'reduce'});
    page.setDefaultTimeout(4800);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin) return route.abort();
      if(url.pathname.startsWith('/assets/fonts/')) errors.push('多余的字体下载 '+url.pathname);
      if(url.pathname.startsWith('/api/')) {
        const data = url.pathname.endsWith('/posts') ? {posts:[post],total:1,total_pages:1} :
          url.pathname.endsWith('/posts/7') ? post : url.pathname.endsWith('/site-config') ? {} : [];
        return route.fulfill({json:{code:0,data}});
      }
      const file=path.resolve(root,pages[url.pathname] || '.'+url.pathname);
      if(!file.startsWith(root+path.sep) || !fs.existsSync(file)) return route.fulfill({status:404});
      return route.fulfill({path:file});
    });
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    async function fonts(selector) {
      const {root}=await cdp.send('DOM.getDocument');
      const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector});
      const {fonts}=await cdp.send('CSS.getPlatformFontsForNode',{nodeId});
      return fonts.map(f=>f.familyName);
    }
    const shot=async name=>{
      if(process.env.PLAY_SHOTS) await page.screenshot({path:path.join(os.tmpdir(),'ltto-play-'+name+'.png')});
    };
    await page.goto(origin+'/?post=7');
    await page.waitForSelector('.reader-tools');
    await page.evaluate(()=>document.fonts.ready);
    await shot('paper-article');
    const paragraph=await fonts('.reader-overlay .modal-body p');
    const title=await fonts('.reader-overlay h1');
    console.log({paragraph,title});
    if(process.platform==='win32' && fs.existsSync('C:/Windows/Fonts/simsun.ttc') && fs.existsSync('C:/Windows/Fonts/simhei.ttf')){
      assert.match(paragraph.join(','),/SimSun|宋体/i);
      assert.match(title.join(','),/SimHei|黑体/i);
      assert.ok([paragraph,title].every(list=>list.includes('Times New Roman')));
    }
    await page.keyboard.press('Escape');
    await page.waitForSelector('.reader-tools',{state:'detached'});
    await page.click('#play-open');
    await shot('paper-menu');
    await page.keyboard.press('Escape');
    for (const slug of Object.keys(pages)) {
      await page.goto(origin+slug);
      for (const width of [320,390,1024,1440]) {
        await page.setViewportSize({width,height:850});
        const issues=await page.evaluate(async()=>{
          const issues=[];
          for (const appearance of ['art','spring','summer','autumn','winter']) {
            BlogAppearance.apply(appearance,false);
            for (const mode of ['plain','poetic']) {
              UIcopy.apply(mode,false);
              await new Promise(requestAnimationFrame);
              if(document.documentElement.scrollWidth > innerWidth+1) issues.push([appearance,mode,'页面溢出']);
              const dot=document.querySelector('.wordmark-period');
              if(dot?.getClientRects().length && dot.getBoundingClientRect().right>innerWidth+1) issues.push([appearance,mode,'首页标题被截断']);
              for(const el of document.querySelectorAll('main h1,main h2,main h3,.blog-header button,#search-input,.play-quick button')){
                if(!el.getClientRects().length) continue;
                const font=getComputedStyle(el).fontFamily;
                const heading=el.matches('h1,h2,h3');
                if(el.matches('.inner-intro h1,.lab-direct-title,.lab-game h3') && mode==='plain' && Number(getComputedStyle(el).fontWeight)<600) issues.push([appearance,mode,el.className,'标题字重不足']);
                if(!font.startsWith('"Times New Roman"') || !font.includes(heading?'SimHei':'SimSun')) issues.push([appearance,mode,el.localName,el.className,font]);
              }
            }
          }
          return issues;
        });
        assert.deepEqual(issues.slice(0,3),[],slug+' '+width+' '+JSON.stringify(issues.slice(0,3)));
      }
    }
    assert.deepEqual(errors,[]);
    console.log('Paper fonts passed: article, six pages, 5 looks, 2 copy modes, 4 sizes; no font downloads.');
  } finally { await browser.close(); }
}
run().catch(e=>{console.error(e); process.exitCode=1;});
