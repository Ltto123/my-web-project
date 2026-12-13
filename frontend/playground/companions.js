/* 网页伙伴。画布只容纳一个 32 × 24 的角色，静止时不刷新。 */
(() => {
  'use strict';
  if (window.LttoCompanions) return;
  let session;
  const clamp = (n,min,max) => Math.max(min,Math.min(n,max));

  // 同一张像素画既能画在网页小画布上，也能画在小院的格子里。
  function paint(ctx,id,pose,step,accent) {
    const colors = {
      o:'rgb(62, 42, 38)', t:'rgb(241, 152, 60)', c:'rgb(255, 205, 107)', w:'rgb(255, 247, 221)',
      d:'rgb(193, 91, 46)', p:'rgb(251, 148, 135)', b:'rgb(51, 70, 84)', r:'rgb(224, 79, 53)',
      g:'rgb(92, 166, 79)', h:'rgb(188, 218, 92)', a:accent
    };
    const block = (key,x,y,w=1,h=1) => {
      ctx.fillStyle = colors[key];
      ctx.fillRect(x,y,w,h);
    };
    const stamp = (x,y,rows) => rows.forEach((row,i) => {
      for (let j=0;j<row.length;j++) if (row[j]!=='.') block(row[j],x+j,y+i);
    });
    const moving = pose==='run';
    if (id==='cat') {
      const sleeping = pose==='sleep';
      const stride = moving ? (step ? 2 : -1) : 0;
      const lift = sleeping ? 3 : step && moving ? -1 : 0;
      // 尾巴、后腿和背部斑纹。
      stamp(1,sleeping ? 15 : step ? 9 : 8,sleeping ? [
        '...oo...', '..owwo..', '.owwo...', '.owto...', '..ottooo', '...otttt', '....oooo'
      ] : [
        '.oooo....', 'owwwo....', 'owwoo....', 'ottto....', '.odto....', '.otto....',
        '..ottoo..', '...otttto', '....ooooo'
      ]);
      stamp(6,10+lift,[
        '....ooooooooo...', '..ootttctdtdtoo.', '.otctdtdttttttto', 'otttttttttttttto',
        'otttttttttttwwwo', 'otttttttwwwwwwwo', 'odtttwwwwwwwwwwo', '.odwwwwwwwwoooo.',
        '..ooooooooo.....'
      ]);
      if (!sleeping) {
        stamp(8-stride,17,['ottto','ottoo','owwwo','owwwo','ooooo']);
        stamp(18+stride,17,['ottto','ottto','owwwo','owwwo','ooooo']);
        block('o',14,15+lift,8,3); block('a',15,16+lift,6,1);
      } else {
        block('o',10,20,16,2); block('w',12,20,13);
      }
      stamp(14,4+lift,[
        '.oo........oo.', '.oto......oto.', '.optooooootpo.', '.opttdtdtttpo.',
        '.otttctctttto.', 'otttttttttttto', 'ottttttwwtttto', 'otttttwwwwttto',
        'otppwwwwwwppto', '.owwwwwpwwwwo.', '..owwwowowwo..', '...oooooooo...'
      ]);
      for (const x of [17,24]) {
        if (sleeping) block('o',x-1,11+lift,3);
        else block('o',x,10+lift,1,2);
      }
      for (const x of [13,27]) { block('o',x,13+lift,2); block('o',x,15+lift,2); }
      if (sleeping) {
        stamp(8,4,['aaaa','..a.','.a..','aaaa']);
        stamp(14,1,['aaa','.a.','aaa']);
      }
    } else {
      const leap = pose==='jump';
      const lift = moving && step ? 1 : 0;
      // 发芽的帽子、围巾、背包和靴子。
      stamp(10,lift,[
        '.......ooo.', '..ooo.ogho.', '..ohgoogo..', '...oogoo...',
        '..ooooooooo', '.oghhhhhhgoo', 'oghgggggggggo', 'oggggoooooooo',
        'ooggoowwwwwwo', '.oggoowwowowo', '.oggoowwowowo', '..ooowpwwwwpo',
        '....oooooooo.'
      ]);
      stamp(9,13+lift,['.ooooooooooo.', 'obborrrrrrrro', 'obbooggggooo.', 'obboggghhgo..', '.oooggggggo..', '...ooooooo...']);
      stamp(4,leap || step ? 12 : 14,['.oooo.ooo','orrrrorrr','..oorrooo','....oo...']);
      stamp(17,leap ? 13 : 15+lift,leap ? ['...ooo','..ogwo','.oggoo','ooo...'] : ['ooo..','oggoo','.owwo','..oo.']);
      if (leap || (moving && step)) {
        stamp(8,18,['ooo.oo..oooooo.','obbooo..obbboo.','.obbo......oowo','..oo........ooo']);
      } else {
        stamp(12,18+lift,['obboobbo.', 'obboobbo.', 'owwooowwo', 'oooo.oooo']);
      }
    }
  }

  function open({id,onClose}={}) {
    if (!['cat','pixel'].includes(id)) return;
    const previous = session?.id;
    session?.close();
    if (previous===id) return;
    const isCat = id==='cat';
    const root = document.createElement('div');
    root.className = 'ltto-companion';
    root.dataset.companion = id;
    root.innerHTML = '<canvas width="32" height="24" aria-hidden="true"></canvas>' +
      '<div class="companion-tools" role="group"><button type="button" data-pet="play"></button>' +
      (isCat ? '<a href="/games/garden/index.html#guest=cat" title="带小猫去像素小院">去小院 ↗</a>' : '') +
      '<button type="button" data-pet="close">关闭</button></div>';
    const canvas = root.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法绘制像素角色');
    const tools = root.querySelector('.companion-tools');
    const button = tools.querySelector('[data-pet="play"]');
    tools.setAttribute('aria-label',isCat ? '网页小猫' : '像素小人');
    document.body.append(root);
    session = {id,close};
    const events = new AbortController();
    const listen = (el,type,fn) => el.addEventListener(type,fn,{signal:events.signal,passive:true});
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('garden-motion-off');
    let paused = reduced, raf = 0, lastFrame = 0, timer, layoutTimer, route, index = 0;
    let x = 0, y = 0, face = 1, destination, jump, savedFrame, accent, covered, spriteWidth, spriteHeight;
    const busy = () => document.hidden || covered;
    const checkOverlay = () => {
      covered = document.body.classList.contains('dialog-open') || Boolean(document.querySelector('dialog[open],.appearance-overlay:not([hidden]),.study-overlay:not([hidden])'));
    };
    const bound = (x,y) => ({x:clamp(x,spriteWidth/2,innerWidth-spriteWidth/2),y:clamp(y,spriteHeight,innerHeight-8)});
    function landings() {
      const places = [];
      // 优先沿着正在阅读的内容走，不滚动页面，也不更改原有控件。
      const selector = isCat
        ? '#search-btn, #garden-write-btn, .play-quick button, main button, #play-open'
        : '.blog-header, main h1, .season-hero-display, main h2, main h3, .play-quick button, #search-btn, main .nav-link';
      const elements = document.querySelectorAll(selector);
      for (const el of elements) {
        const r = el.getBoundingClientRect();
        if (r.width<20 || r.height<10 || r.left>=innerWidth || r.right<0 || r.top>innerHeight-24 || r.bottom<0) continue;
        const header = el.matches('.blog-header');
        const top = header ? r.bottom : r.top;
        if (top<spriteHeight-6 || top>innerHeight-12) continue;
        const center = header ? (el.querySelector('.logo,.lab-brand')?.getBoundingClientRect().right || innerWidth*.2) :
          r.left + Math.min(r.width/2, Math.max(66,r.width*.25));
        places.push({...bound(center,top+2),el,left:r.left,right:r.right});
        if (places.length===14) break;
      }
      if (isCat) {
        const favorite = places.find(p=>p.el.matches('#search-btn, #garden-write-btn, .play-quick button'));
        if (favorite) return [favorite];
      }
      places.sort((a,b) => a.y-b.y || a.x-b.x);
      const points = places.filter((p,i) => !i || Math.abs(p.y-places[i-1].y)>22 || Math.abs(p.x-places[i-1].x)>100);
      if (points.length < (isCat ? 1 : 2)) {
        const dock = tools.getBoundingClientRect();
        points.push(bound(dock.left+dock.width/2,dock.top+2));
        if (!isCat && points.length<2) points.unshift(bound(innerWidth*.7,innerHeight*.45));
      }
      return points;
    }
    function draw(pose,step=false) {
      const key = pose+step;
      if (savedFrame!==key) {
        ctx.clearRect(0,0,32,24);
        paint(ctx,id,pose,step,accent);
        savedFrame=key;
        canvas.dataset.pose=pose;
      }
      canvas.style.transform='translate3d('+Math.round(x)+'px,'+Math.round(y)+'px,0) translate(-50%,-92%) scaleX('+face+')';
    }
    function schedule() {
      if (!raf && !paused && !document.hidden) raf=requestAnimationFrame(tick);
    }
    function tick(time) {
      raf=0;
      if (paused || busy()) return;
      if (lastFrame && time-lastFrame<1000/36) {schedule();return;}
      const dt = lastFrame ? Math.min((time-lastFrame)*.001,.05) : .026;
      lastFrame=time;
      if (isCat) {
        const dx=destination.x-x,dy=destination.y-y;
        if (Math.abs(dx)>2) face=dx<0 ? -1 : 1;
        if (Math.hypot(dx,dy)<1.5) {
          x=destination.x;y=destination.y;
          draw(destination===route[0]?'sleep':'rest');
          lastFrame=0;
          return;
        }
        const move = Math.min(dt*7,dt*1000/Math.hypot(dx,dy));
        x+=dx*move; y+=dy*move;
        draw('run',Math.floor(time/110)%2);
      } else {
        if (!jump) return;
        jump.elapsed+=dt;
        // 起跳前在真实标题或导航底沿助跑。只在规划落点时读取布局。
        if (jump.elapsed<jump.runTime) {
          x=jump.start+(jump.x-jump.start)*jump.elapsed/jump.runTime;
          draw('run',Math.floor(time/95)%2);
          schedule();
          return;
        }
        const p=Math.min(1,(jump.elapsed-jump.runTime)/jump.duration);
        x=jump.x+(destination.x-jump.x)*p;
        y=jump.y+(destination.y-jump.y)*p-4*jump.lift*p*(1-p);
        draw('jump',Math.floor(time/120)%2);
        if (p>=1) {
          jump=null;
          draw('rest');
          lastFrame=0;
          if (index<route.length-1) timer=setTimeout(nextJump,430);
          else updateButton();
          return;
        }
      }
      schedule();
    }
    function nextJump() {
      if (paused || busy()) return;
      const from=route[index];
      index=(index+1)%route.length;
      destination=route[index];
      const distance=Math.hypot(x-destination.x,y-destination.y);
      face=destination.x<x ? -1 : 1;
      const space=(face>0 ? from.right-x : x-from.left) || 0;
      const run=Math.max(0,Math.min(space-10,Math.abs(destination.x-x)*.45,125));
      const lift=Math.max(0,Math.min(42+distance*.16,Math.min(y,destination.y)-spriteHeight*.8,130));
      jump={start:x,x:x+face*run,y,lift,runTime:run/210,duration:clamp(.36+distance/1200,.42,.95),elapsed:0};
      schedule();
    }
    function chase(event) {
      if (paused || event.target.closest?.('.ltto-companion,dialog') || busy()) return;
      destination=bound(event.clientX+34,event.clientY+26);
      clearTimeout(timer);
      timer=setTimeout(()=>{destination=route[0];schedule();},1800);
      schedule();
    }
    function stop() {
      clearTimeout(timer);
      clearTimeout(layoutTimer);
      cancelAnimationFrame(raf);
      lastFrame=raf=0;
      jump=null;
    }
    function updateButton() {
      const finished = !isCat && index===route.length-1 && !jump;
      button.textContent = isCat ? (paused?'跟着我':'让猫休息') : (paused?'开始跑酷':finished?'再跑一次':'暂停跑酷');
    }
    function reset() {
      stop();
      checkOverlay();
      spriteWidth=canvas.offsetWidth;
      spriteHeight=canvas.offsetHeight;
      accent=getComputedStyle(document.body).getPropertyValue('--c-primary').trim();
      savedFrame=null;
      route=landings();
      index=0;
      destination=route[0];
      x=destination.x;y=destination.y;face=1;
      draw(isCat?'sleep':'rest');
      updateButton();
      if (!paused && !isCat && !busy()) timer=setTimeout(nextJump,600);
    }
    function relayout() {
      stop();
      checkOverlay();
      if (!busy()) layoutTimer=setTimeout(reset,120);
    }
    listen(button,'click',()=>{
      if (isCat) { paused=!paused;reset();return; }
      if (!paused && index===route.length-1 && !jump) { reset();return; }
      paused=!paused;
      if (paused) {clearTimeout(timer);cancelAnimationFrame(raf);lastFrame=raf=0;}
      else if (jump) schedule();
      else nextJump();
      updateButton();
    });
    listen(tools.querySelector('[data-pet="close"]'),'click',close);
    if (isCat) {
      listen(document,'pointermove',e=>{ if (e.pointerType!=='touch' && e.isPrimary) chase(e); });
      listen(document,'pointerdown',e=>{ if (e.isPrimary) chase(e); });
    }
    listen(document,'keydown',e=>{if(e.key==='Escape' && !busy() && !e.defaultPrevented) close();});
    listen(window,'pagehide',close);
    listen(window,'resize',relayout);
    listen(window,'scroll',()=>{
      stop();
      if (!busy()) layoutTimer=setTimeout(reset,120);
    });
    listen(document,'copy-changed',relayout);
    listen(document,'visibilitychange',relayout);
    const changes=new MutationObserver(relayout);
    changes.observe(document.documentElement,{attributes:true,attributeFilter:['data-appearance','data-tone']});
    changes.observe(document.body,{attributes:true,attributeFilter:['class'],childList:true});
    function close() {
      if (session?.close!==close) return;
      session=null;
      events.abort();
      changes.disconnect();
      stop();
      root.remove();
      onClose?.();
    }
    reset();
  }
  window.LttoCompanions = Object.freeze({
    open, close:() => session?.close(), get active() {return session?.id;},
    drawGuest(ctx,x,y,accent) {
      ctx.save();
      ctx.translate(x,y+5);
      paint(ctx,'cat','sleep',false,accent);
      ctx.restore();
    }
  });
})();
