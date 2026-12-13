/* 仅在点击“打破第四面墙”后加载。原网页始终留在原处，舞台只显示文字与图片的副本。 */
(() => {
  'use strict';
  if (window.LttoPhysics) return;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const random = (a, b) => a + Math.random() * (b - a);
  const modes = { earth: '地球', moon: '月球', zero: '失重', attract: '黑洞', repel: '排斥' };
  const tips = {
    earth: '拖住文字或图片，松手把它丢出去。',
    moon: '这里的重力更小，试试往上抛。',
    zero: '轻轻一推，它就会在空中飘。',
    attract: '移动鼠标或手指，把碎片吸过来。',
    repel: '移动鼠标或手指，把碎片推开。'
  };
  let session;

  function buildPieces(stage, width, height) {
    const pieces = [];
    const room = Math.min(1, width / 600, height / 450);
    const maxHeight = Math.min(128, height * .25);
    const inView = r => r.width && r.height && r.right > 0 && r.bottom > 0 && r.left < width && r.top < height;
    const find = selector => Array.from(document.querySelectorAll(selector)).filter(el => inView(el.getBoundingClientRect()) && !el.closest('[hidden]'));
    const part = (kind, x, y, w, h, text, size) => {
      w = Math.min(w, width * .65);
      h = Math.min(h, maxHeight);
      const node = document.createElement('div');
      node.className = 'lt-physics-piece';
      node.setAttribute('aria-hidden','true');
      node.dataset.part = kind;
      node.style.width = w + 'px';
      node.style.height = h + 'px';
      if (text) {
        const label = document.createElement('span');
        label.textContent = text;
        node.append(label);
        node.style.fontSize = size + 'px';
      }
      const piece = {
        node, x:clamp(x,w/2,width-w/2), y:clamp(y,h/2,height-h/2),
        vx:random(-75,75), vy:random(-90,18), angle:0, spin:random(-.35,.35),
        w:w/2, h:h/2, weight:1 / Math.max(.65, Math.sqrt(w*h) / 48)
      };
      pieces.push(piece);
      return node;
    };
    // 取实际排版后的字框；只读取文本，不复制链接、表单值或文章 HTML。
    const heading = find('.plain-cover h1, .season-hero-display, .hero-wordmark, .plain-strip + .lab-intro h1, .inner-intro h1, .lab-intro h1, #journal-title')[0];
    if (heading) {
      const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      while (walker.nextNode() && pieces.length < 12) {
        const text = walker.currentNode;
        let index = 0;
        for (const letter of text.data) {
          range.setStart(text, index);
          index += letter.length;
          range.setEnd(text, index);
          const rect = range.getBoundingClientRect();
          if (!inView(rect) || !letter.trim() || pieces.length >= 12) continue;
          const size = clamp(parseFloat(getComputedStyle(text.parentElement).fontSize), 20, Math.min(maxHeight * .86, 86));
          const node = part('letter', rect.left+rect.width/2,rect.top+rect.height/2,
            clamp(rect.width+3, 19, size*1.1),size*1.16,letter,size);
          if (text.parentElement.tagName === 'EM') node.style.fontStyle = 'italic';
        }
      }
    }
    if (!pieces.length) {
      const brand = document.querySelector('.brand-name')?.firstChild?.textContent?.trim() || 'Ltto';
      Array.from(brand).slice(0,8).forEach((letter,i) => part('letter',width*.18+i*36,height*.18,32,54,letter,44));
    }

    // 同一份封面切成小版画，共享浏览器已有的图片缓存。
    const image = find('.plain-landscape, .season-main-photo, .hero-art img')[0];
    if (image?.complete && image.naturalWidth && image.currentSrc && new URL(image.currentSrc).origin === location.origin) {
      const rect = image.getBoundingClientRect();
      const columns = width > 720 ? 4 : 3, rows = 2;
      const w = Math.min(rect.width, width * (width > 720 ? .48 : .77));
      const h = Math.min(rect.height, maxHeight*rows, height*.34);
      const left = clamp(rect.left+(rect.width-w)/2,0,width-w);
      const top = clamp(rect.top+(rect.height-h)/2,0,height-h);
      const crop = getComputedStyle(image).objectPosition;
      for (let j=0;j<rows;j++) for (let i=0;i<columns;i++) {
        const tile = part('photo', left+(i+.5)*w/columns, top+(j+.5)*h/rows, w/columns, h/rows);
        const img = new Image();
        img.alt = ''; img.draggable = false; img.src = image.currentSrc;
        Object.assign(img.style,{ width:w+'px', height:h+'px', objectPosition:crop, left:-i*w/columns+'px', top:-j*h/rows+'px' });
        tile.append(img);
      }
    }

    const addLabel = (el, kind) => {
      const rect = el.getBoundingClientRect();
      const label = el.innerText.trim().replace(/\s+/g,' ').slice(0, 18);
      if (!label) return;
      const size = clamp(parseFloat(getComputedStyle(el).fontSize),14,20);
      part(kind,rect.left+rect.width/2,rect.top+rect.height/2,clamp(rect.width+12,54,145),clamp(rect.height,32,44),label,size);
    };
    find('.blog-header .logo, .blog-header .nav-link, #section-toggle, #copy-toggle, #appearance-btn, #search-btn, #garden-write-btn, .plain-summer button').slice(0,12)
      .forEach(el => addLabel(el,el.matches('button') ? 'button' : 'nav'));
    // 即使窄屏菜单收起，也保留几个可抓取的栏目。
    if (pieces.length < 14) {
      Array.from(document.querySelectorAll('#main-nav .nav-link')).slice(0,4).forEach((link,index) => {
        part('nav',width*(.18+index*.21),height*.47,Math.min(88,width*.24),33,link.textContent.trim(),14);
      });
    }
    const cards = find('.blog-card, .world-link, .lab-game, .resource-card').slice(0,width>720 ? 3 : 2);
    for (const card of cards) {
      const rect = card.getBoundingClientRect();
      const title = card.querySelector('.card-title, h3, h2')?.innerText.trim();
      if (!title) continue;
      const copy = part('card',rect.left+rect.width/2,rect.top+rect.height/2,clamp(rect.width-10,120,185*room+40),70,title.slice(0,50),16);
      const line = document.createElement('small');
      line.textContent = card.querySelector('.card-date, p')?.innerText.trim().slice(0,32) || 'Ltto';
      copy.append(line);
    }
    if (!cards.length) {
      const labels = Array.from(document.querySelectorAll('.world-name h3, .lab-game-title h3')).slice(0,2);
      labels.forEach((el,index) => {
        const copy = part('card',width*(.27+.46*index),height*.72,Math.min(154,width*.38),58,el.innerText.trim() || el.textContent.trim(),16);
        const line = document.createElement('small');
        line.textContent = el.closest('a')?.querySelector('.world-action')?.textContent || 'Ltto';
        copy.append(line);
      });
    }
    stage.append(...pieces.map(p => p.node));
    return pieces;
  }

  // 矩形近似碰撞。拖住的物体视为无限质量，松开时继承指针速度。
  function separate(a,b,held) {
    const dx = b.x-a.x, px = a.w+b.w-Math.abs(dx);
    if (px<=0) return;
    const dy = b.y-a.y, py = a.h+b.h-Math.abs(dy);
    if (py<=0) return;
    const horizontal = px < py;
    const dir = (horizontal ? dx : dy) < 0 ? -1 : 1;
    const aw = a === held ? 0 : a.weight, bw = b === held ? 0 : b.weight;
    const push = dir * (horizontal ? px : py) / (aw+bw);
    const axis = horizontal ? 'x' : 'y', velocity = horizontal ? 'vx' : 'vy';
    a[axis] -= push*aw; b[axis] += push*bw;
    const speed = b[velocity]-a[velocity];
    if (speed * dir >= 0) return;
    const impulse = speed * (Math.abs(speed)>80 ? 1.34 : 1) / (aw+bw);
    a[velocity] += impulse*aw; b[velocity] -= impulse*bw;
    if (!horizontal) {
      if (a!==held) a.vx *= .955;
      if (b!==held) b.vx *= .955;
    }
    if (Math.abs(speed)>55) {
      const twist = clamp(speed*.001,-.7,.7);
      if (a!==held) a.spin += twist;
      if (b!==held) b.spin -= twist;
    }
  }

  function update(state, dt) {
    const { pieces, mode, pointer, tilt, width, height, held } = state;
    const gravity = state.power * (mode === 'earth' ? 1120 : mode === 'moon' ? 186 : 0);
    for (const p of pieces) {
      if (p === held) continue;
      p.vx += gravity*tilt.x*dt;
      p.vy += gravity*tilt.y*dt;
      if (mode==='attract' || mode==='repel') {
        const dx = pointer.x-p.x, dy = pointer.y-p.y;
        const d = Math.max(20,Math.hypot(dx,dy));
        const acc = state.power * (mode==='attract' ? 1330 : -1850) * dt / (d*(1+d/450));
        p.vx += dx*acc; p.vy += dy*acc;
      }
      const damping = mode==='zero' ? .999 : gravity ? .997 : .975;
      p.vx = clamp(p.vx*damping,-1300,1300);
      p.vy = clamp(p.vy*damping,-1300,1300);
      p.x += p.vx*dt; p.y += p.vy*dt;
      p.spin = (p.spin-p.angle*dt*8)*.935;
      p.angle = clamp(p.angle+p.spin*dt,-.13,.13);
    }
    for (let pass=0;pass<3;pass++) {
      for (let i=0;i<pieces.length;i++) {
        for (let j=i+1;j<pieces.length;j++) separate(pieces[i],pieces[j],held);
      }
      for (const p of pieces) {
        if (p === held) continue;
        const bounce = mode==='zero' ? .91 : .49;
        if (p.x<p.w || p.x>width-p.w) {
          p.x = clamp(p.x,p.w,width-p.w);
          if ((p.x===p.w) === (p.vx<0)) p.vx = Math.abs(p.vx)<48 ? 0 : -p.vx*bounce;
        }
        if (p.y<p.h || p.y>height-p.h) {
          p.y = clamp(p.y,p.h,height-p.h);
          if ((p.y===p.h) === (p.vy<0)) p.vy = Math.abs(p.vy)<48 ? 0 : -p.vy*bounce;
          if (gravity) p.vx *= .89;
        }
      }
    }
  }

  // 保留原点和近期采样，旧轨迹折半抽样，长时间玩也不无限增加内存。
  function remember(state) {
    const { history, pieces } = state;
    if (history.length>=256) {
      for (let i=1;i<128;i++) history[i] = history[2*i];
      history.length = 128;
    }
    const frame = new Float32Array(pieces.length*3);
    for (let i=0;i<pieces.length;i++) {
      const p = pieces[i];
      frame[3*i] = p.x; frame[3*i+1] = p.y; frame[3*i+2] = p.angle;
    }
    history.push(frame);
  }

  function draw(state) {
    for (const p of state.pieces) {
      p.node.style.transform = 'translate3d('+(p.x-p.w).toFixed(2)+'px,'+(p.y-p.h).toFixed(2)+'px,0) rotate('+p.angle.toFixed(4)+'rad)';
    }
  }

  function rewindFrame(state, fraction) {
    const pos = (1-fraction) * (state.history.length-1);
    const a = state.history[Math.floor(pos)], b = state.history[Math.ceil(pos)];
    const amount = pos-Math.floor(pos);
    const value = i => a[i] + (b[i]-a[i])*amount;
    for (let i=0;i<state.pieces.length;i++) {
      const p = state.pieces[i];
      p.x = value(3*i); p.y = value(3*i+1); p.angle = value(3*i+2);
    }
    draw(state);
  }

  function open({onClose} = {}) {
    if (session) return;
    const dialog = document.createElement('dialog');
    dialog.id = 'ltto-physics';
    dialog.setAttribute('aria-label','打破第四面墙');
    dialog.innerHTML = '<div class="lt-physics-stage"><div class="lt-physics-note" aria-hidden="true"><strong>Ltto.</strong></div><div class="lt-physics-target" hidden></div></div>' +
      '<div class="lt-physics-tip" role="status"></div>' +
      '<div class="lt-physics-toolbar"><strong>打破第四面墙</strong><div class="lt-physics-forces" role="group" aria-label="重力模式"></div>' +
      '<label class="lt-physics-power"><span>重力</span><input type="range" min="25" max="200" value="100" step="5" data-physics="power"><span aria-hidden="true">100%</span></label>' +
      '<div class="lt-physics-controls"><button data-physics="tilt" aria-pressed="false" hidden>倾斜</button><button data-physics="kick">震一下</button>' +
      '<button data-physics="pause">暂停</button><button data-physics="rewind"><span class="lt-physics-mark" aria-hidden="true">↶</span>时间倒流</button><button data-physics="close">退出</button></div></div>';
    for (const [mode,name] of Object.entries(modes)) {
      const button = document.createElement('button');
      button.dataset.force = mode;
      button.textContent = name;
      dialog.querySelector('.lt-physics-forces').append(button);
    }
    const stage = dialog.querySelector('.lt-physics-stage');
    const note = dialog.querySelector('[role="status"]');
    const target = dialog.querySelector('.lt-physics-target');
    const control = key => dialog.querySelector('[data-physics="'+key+'"]');
    const tiltButton = control('tilt');
    const strength = control('power');
    const pausedByDefault = matchMedia('(prefers-reduced-motion: reduce)').matches || document.body.classList.contains('garden-motion-off');
    const prevFocus = document.activeElement;
    const events = new AbortController();
    const listen = (el,event,fn,options={}) => el.addEventListener(event,fn,{...options,signal:events.signal});
    tiltButton.hidden = !(window.DeviceOrientationEvent && navigator.maxTouchPoints);
    document.body.append(dialog);
    dialog.showModal();
    document.documentElement.classList.add('lt-physics-open');
    const width = stage.clientWidth, height = stage.clientHeight;
    const state = session = {
      width,height,mode:'earth',power:1,held:null,history:[],pieces:buildPieces(stage,width,height),
      pointer:{x:width/2,y:height/2},tilt:{x:0,y:1},close
    };
    let paused = pausedByDefault, rewinding = false, tilting = false, haveTilt = false;
    let raf = 0, lastTime = 0, lastSample = 0, idleTime = 0, reverseTime = 0, tiltTimeout;
    let grab;
    remember(state);
    draw(state);
    changeMode('earth',false);
    syncPause();

    function schedule() {
      if (!raf && !document.hidden && (!paused || rewinding) && session===state) raf = requestAnimationFrame(tick);
    }
    function wake() {
      idleTime = 0;
      schedule();
    }
    function tick(time) {
      raf = 0;
      if (session!==state || document.hidden || (paused && !rewinding)) return;
      if (lastTime && time-lastTime<1000/50) { schedule(); return; }
      const dt = lastTime ? Math.min(.045,(time-lastTime)*.001) : .016;
      lastTime = time;
      if (rewinding) {
        reverseTime += dt;
        const fraction = Math.min(1,reverseTime/clamp(state.history.length*.018,.48,2.35));
        rewindFrame(state,fraction);
        if (fraction===1) { close(); return; }
      } else {
        const steps = Math.ceil(dt*100);
        for (let i=0;i<steps;i++) update(state,dt/steps);
        draw(state);
        if (time-lastSample>=55) {
          const prev=state.history[state.history.length-1];
          // 堆叠中的物体可能仍有微小的重力冲量，只按实际位移判断是否可以停画。
          const calm=!state.held && state.pieces.every((p,i) =>
            Math.abs(p.x-prev[3*i])+Math.abs(p.y-prev[3*i+1])<.85 && Math.abs(p.angle-prev[3*i+2])<.015);
          idleTime = calm ? idleTime+Math.min(.1,(time-lastSample)*.001) : 0;
          remember(state); lastSample=time;
        }
        if (idleTime>.6) { lastTime=0; return; }
      }
      schedule();
    }
    function syncPause() {
      control('pause').textContent = paused ? '继续' : '暂停';
      note.textContent = paused ? '已暂停。点“继续”或切换模式。' : tips[state.mode];
      lastTime=0;
      wake();
    }
    function kick() {
      for (const p of state.pieces) {
        const power = state.mode==='zero' ? state.power : 1;
        p.vx = power*random(-330,330);
        p.vy = -power*Math.sqrt(height)*random(12,37);
        p.spin = random(-1.1,1.1);
      }
      paused=false;
      syncPause();
    }
    function changeMode(mode, scatter = true) {
      state.mode = dialog.dataset.mode = mode;
      strength.previousElementSibling.textContent = ({zero:'推力',attract:'吸力',repel:'斥力'})[mode] || '重力';
      for (const b of dialog.querySelectorAll('[data-force]')) b.setAttribute('aria-pressed',String(b.dataset.force===mode));
      target.hidden = mode!=='attract' && mode!=='repel';
      target.style.transform = 'translate('+state.pointer.x+'px,'+state.pointer.y+'px)';
      if (mode!=='earth' && mode!=='moon') stopTilt();
      if (scatter) kick();
      note.textContent = tips[mode];
    }
    listen(strength,'input',() => {
      const multiplier = strength.valueAsNumber/100;
      if (state.mode==='zero') {
        for (const p of state.pieces) {
          p.vx *= multiplier/state.power;
          p.vy *= multiplier/state.power;
        }
      }
      state.power = multiplier;
      strength.nextElementSibling.textContent = strength.value + '%';
      strength.setAttribute('aria-valuetext',strength.value + '%');
      wake();
    });
    function position(e) {
      const {x,y} = stage.getBoundingClientRect();
      state.pointer.x = clamp(e.clientX-x,0,width);
      state.pointer.y = clamp(e.clientY-y,0,height);
      if (!target.hidden) {
        target.style.transform = 'translate('+state.pointer.x+'px,'+state.pointer.y+'px)';
        wake();
      }
    }
    function release(e) {
      if (!grab || (e && e.pointerId!==grab.id)) return;
      const p = state.held;
      if (e && (e.type==='pointercancel' || e.timeStamp-grab.time>100)) p.vx=p.vy=0;
      p.node.classList.remove('is-held');
      if (stage.hasPointerCapture(grab.id)) stage.releasePointerCapture(grab.id);
      state.held=null;
      grab=null;
      wake();
    }
    listen(stage,'pointerdown',e => {
      if (grab || rewinding || !e.isPrimary || e.button!==0) return;
      position(e);
      const p = state.pieces.find(piece => piece.node===e.target.closest('.lt-physics-piece'));
      if (!p) return;
      state.held = p;
      p.vx=p.vy=p.spin=0;
      p.node.classList.add('is-held');
      grab = {id:e.pointerId,dx:p.x-state.pointer.x,dy:p.y-state.pointer.y,time:e.timeStamp};
      stage.setPointerCapture(e.pointerId);
      wake();
    });
    listen(stage,'pointermove',e => {
      if (rewinding || !e.isPrimary || (!grab && target.hidden) || (grab && e.pointerId!==grab.id)) return;
      position(e);
      if (!grab) return;
      const p = state.held;
      const x = clamp(state.pointer.x+grab.dx,p.w,width-p.w), y = clamp(state.pointer.y+grab.dy,p.h,height-p.h);
      const interval = Math.max(.008,(e.timeStamp-grab.time)*.001);
      p.vx = clamp((x-p.x)/interval,-1150,1150);
      p.vy = clamp((y-p.y)/interval,-1150,1150);
      p.x=x; p.y=y; grab.time=e.timeStamp;
      if (paused) { draw(state); remember(state); }
    });
    for (const type of ['pointerup','pointercancel','lostpointercapture']) listen(stage,type,release);

    function orientation(e) {
      if (document.hidden || !Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return;
      haveTilt=true;
      const angle = (screen.orientation?.angle || window.orientation || 0)*Math.PI/180;
      const sx = Math.sin(e.gamma*Math.PI/180), sy = Math.sin(e.beta*Math.PI/180);
      const x = sx*Math.cos(angle)+sy*Math.sin(angle), y = sy*Math.cos(angle)-sx*Math.sin(angle);
      if (Math.hypot(x-state.tilt.x,y-state.tilt.y)>.03) {
        state.tilt={x,y}; wake();
      }
    }
    function stopTilt() {
      clearTimeout(tiltTimeout);
      window.removeEventListener('deviceorientation',orientation);
      tiltButton.setAttribute('aria-pressed','false');
      tilting=false;
      state.tilt={x:0,y:1};
    }
    async function toggleTilt() {
      if (tilting) { stopTilt(); note.textContent=tips[state.mode]; wake(); return; }
      try {
        const sensor = window.DeviceOrientationEvent;
        if (sensor.requestPermission && await sensor.requestPermission()!=='granted') throw new Error();
        if (session!==state || rewinding) return;
        if (state.mode!=='moon') changeMode('earth',false);
        haveTilt=false; tilting=true; paused=false;
        tiltButton.setAttribute('aria-pressed','true');
        listen(window,'deviceorientation',orientation);
        syncPause();
        note.textContent='倾斜手机就能改变重力方向。';
        tiltTimeout = setTimeout(() => {
          if (haveTilt || !tilting) return;
          stopTilt(); note.textContent='没有检测到倾斜信号，可以直接拖动。';
        },2500);
      } catch (_) { if (session===state && !rewinding) note.textContent='没有获取倾斜权限，可以直接拖动。'; }
    }
    listen(dialog,'click',e => {
      const button = e.target.closest('button');
      if (!button) return;
      if (button.dataset.physics==='close') { close(); return; }
      if (rewinding) return;
      if (button.dataset.force) { changeMode(button.dataset.force); return; }
      switch (button.dataset.physics) {
        case 'kick': kick(); break;
        case 'pause': paused=!paused; syncPause(); break;
        case 'tilt': toggleTilt(); break;
        case 'rewind':
          release(); stopTilt(); remember(state); rewinding=true; target.hidden=true;
          strength.disabled=true;
          note.textContent='正在还原网页…';
          for (const b of dialog.querySelectorAll('button')) b.disabled=b!==control('close');
          control('close').focus({preventScroll:true});
          lastTime=0; wake(); break;
      }
    });
    listen(dialog,'cancel',e => { e.preventDefault(); close(); });
    listen(dialog,'close',close);
    listen(document,'visibilitychange',() => {
      if (document.hidden) { release(); cancelAnimationFrame(raf); raf=0; }
      else { lastTime=0; wake(); }
    });
    // 设备旋转后旧轨迹不再对应原页面，恢复原网页，避免内容落到屏幕外。
    listen(window,'resize',() => {
      if (Math.abs(stage.clientWidth-width)>2 || Math.abs(stage.clientHeight-height)>100) close();
    });
    listen(window,'pagehide',close);
    function close() {
      if (session!==state) return;
      session=null;
      stopTilt(); events.abort(); cancelAnimationFrame(raf);
      dialog.close(); dialog.remove();
      document.documentElement.classList.remove('lt-physics-open');
      if (prevFocus?.isConnected) prevFocus.focus({preventScroll:true});
      onClose?.();
    }
  }
  window.LttoPhysics = {open, close:() => session?.close()};
})();
