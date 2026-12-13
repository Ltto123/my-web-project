// 分享使用本站短码。旧的长链接只读兼容，打开和编辑均不自动保存到服务器。
(() => {
  'use strict';
  const images = ['utopia/botanical','seasons/spring-v5','seasons/sea','seasons/autumn-v2','seasons/winter-v2'];
  const scenes = ['花园','春天','夏天','秋天','冬天'];
  const sounds = ['', 'rain-window','birds','ocean','chimes','fire','paper','crickets','river'];
  const effects = ['吹散','落沙','雨滴','萤火'];
  const W = 1080, H = 648;
  const font = getComputedStyle(document.documentElement).getPropertyValue('--paper-body').trim() || '"Times New Roman",SimSun,serif';
  const plain = text => Array.from(String(text).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ')).slice(0,60).join('');
  const validId = n => Number.isSafeInteger(n) && n > 0;
  function read(data) {
    try {
      const card = data.postcard;
      const pack = data.shortCode
        ? [1,card.text,card.effect,card.scene,card.sound,card.post_id]
        : JSON.parse(decodeURIComponent(data.shared));
      if (!Array.isArray(pack) || pack.length !== 6) return;
      const [v,text,e,s,a,id] = pack;
      if (v !== 1 || typeof text !== 'string' || !text.trim() || plain(text) !== text || (id !== 0 && !validId(id))) return;
      if (![e,s,a].every((n,i) => Number.isInteger(n) && n >= 0 && n < [effects,scenes,sounds][i].length)) return;
      return {text,e,s,a,id};
    } catch { /* 无效链接只显示提示 */ }
  }
  function layer(forReading = false) {
    const el = document.createElement('canvas');
    el.width = W; el.height = H;
    return el.getContext('2d',{willReadFrequently:forReading});
  }
  // 按实际字宽换行，保留所有中英文和表情。
  function typeset(ctx,text) {
    ctx.clearRect(0,0,W,H);
    const chars = Array.from(text);
    let size = 82, rows;
    for (; size >= 24; size -= 2) {
      ctx.font = '600 '+size+'px '+font;
      rows = [''];
      for (const c of chars) {
        if (ctx.measureText(rows.at(-1)+c).width > W-152) rows.push(c);
        else rows[rows.length-1] += c;
      }
      if (size*1.45*rows.length <= 384) break;
    }
    ctx.fillStyle = 'white'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    rows.forEach((line,i) => ctx.fillText(line.trim(),W/2,H/2+(i-(rows.length-1)/2)*size*1.45));
  }
  function sample(ctx) {
    const alpha = ctx.getImageData(0,0,W,H).data;
    const dots = [];
    // 雨滴先沿字的纵向笔画滑到边缘，再落下。
    for (let x=40; x<W-40; x+=3) {
      let edge = 0;
      for (let y=H-40; y>40; y-=3) {
        if (alpha[(x+y*W)*4+3] < 90) { edge = 0; continue; }
        if (!edge) edge = y;
        dots.push({x,y,edge,r:Math.random(),angle:Math.random()*6.28});
      }
    }
    if (dots.length > 5600) return dots.filter((p,i) => i % Math.ceil(dots.length/5600) === 0);
    return dots;
  }
  function artwork(ctx,image,scene) {
    ctx.fillStyle = 'rgb(41,65,69)'; ctx.fillRect(0,0,W,H);
    if (image?.naturalWidth) {
      const scale = Math.max(W/image.width,H/image.height);
      const w = image.width*scale, h = image.height*scale;
      ctx.drawImage(image,(W-w)/2,(H-h)/2,w,h);
    }
    const shade = ctx.createLinearGradient(0,0,0,H);
    shade.addColorStop(0,'rgba(17,24,30,.35)');
    shade.addColorStop(.5,'rgba(13,25,28,.53)');
    shade.addColorStop(1,'rgba(13,24,30,.43)');
    ctx.fillStyle = shade; ctx.fillRect(0,0,W,H);
    ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(255,255,247,.67)';
    ctx.strokeRect(24,24,W-48,H-48);
    ctx.fillStyle = 'white'; ctx.font = '26px '+font;
    ctx.fillText('L T T O    /    POSTCARD',60,79);
    ctx.fillText(scenes[scene]+'   ·   0'+(scene+1),60,H-54);
    // 邮戳与波纹线
    ctx.beginPath(); ctx.arc(W-100,103,50,0,7); ctx.stroke();
    ctx.beginPath(); ctx.arc(W-100,103,43,0,7); ctx.stroke();
    ctx.font = 'italic 31px "Times New Roman"'; ctx.fillText('Ltto',W-128,113);
    for (let i=0; i<3; i++) {
      const y = 98+i*12;
      ctx.beginPath(); ctx.moveTo(W-255,y); ctx.bezierCurveTo(W-215,y-21,W-186,y+21,W-137,y); ctx.stroke();
    }
    for (let i=0; i<3; i++) ctx.strokeRect(W-245+i*64,H-82,43,34);
  }
  function open(data) {
    const shared = data.cardHash ? read(data) : null;
    if (data.cardHash && !shared) { LttoPlay.notify('明信片链接不完整，请重新复制。'); data.onClose(); return; }
    const scene = Math.max(0,['art','spring','summer','autumn','winter'].indexOf(document.documentElement.dataset.appearance));
    const state = shared || {text:plain(data.text || '有空一起去看海吧。'),e:0,s:scene,a:[4,2,3,1,5][scene],id:validId(data.postId) ? data.postId : 0};
    const panel = LttoPlay.dialog('文字特效与明信片','card',
      '<div class="pc-grid"><div class="pc-view"><canvas width="1080" height="648" role="img"></canvas>'+
      '<div class="pc-row"><button id="pc-repeat">重播特效</button><button id="pc-still">还原文字</button><a id="pc-source" hidden>阅读原文 ↗</a></div></div>'+
      '<div class="pc-settings"><label for="pc-text">写一句话 <span id="pc-length"></span></label><textarea rows="3" id="pc-text" placeholder="想对谁说点什么？"></textarea>'+
      '<div class="pc-effects" role="group" aria-label="文字特效">'+effects.map((name,i)=>'<button data-fx="'+i+'">'+name+'</button>').join('')+'</div>'+
      '<label>背景<select id="pc-scene">'+scenes.map(name=>'<option>'+name+'</option>').join('')+'</select></label>'+
      '<label>声音<select id="pc-audio">'+['无声','窗边雨','鸟鸣','海浪','风铃','炉火','翻书','虫鸣','溪流'].map(name=>'<option>'+name+'</option>').join('')+'</select><button id="pc-listen">播放</button></label>'+
      '<div class="pc-row"><button class="play-primary" id="pc-share">复制卡片链接</button><button id="pc-save">保存图片</button></div>'+
      '<input readonly aria-label="卡片链接" id="pc-link" hidden><p class="play-hint" role="status"></p></div></div>');
    const $ = s => panel.querySelector(s);
    const canvas = $('canvas'), ctx = canvas.getContext('2d'), bg = layer(), glyph = layer(true);
    const input = $('#pc-text'), listen = $('#pc-listen'), status = $('.play-hint'), link = $('#pc-link');
    const reduced = matchMedia('(prefers-reduced-motion:reduce)');
    const events = new AbortController();
    let dots = [], engine, image, raf = 0, start = 0, last = 0, pointer = null;
    const share = $('#pc-share');
    const serialize = () => JSON.stringify({
      text:state.text, effect:state.e, scene:state.s, sound:state.a, post_id:state.id
    });
    const shortUrl = path => new URL(path,location.origin).href;
    let saved = data.shortCode ? {body:serialize(),url:shortUrl('/c/'+data.shortCode)} : null;
    let saving;
    const hint = '在卡片上划一下试试。复制链接时，本站会保存这张卡片。拿到链接的人都能打开。';
    status.textContent = hint;
    input.value = state.text;
    if (state.id) {
      const source = $('#pc-source');
      source.href = '/?post='+state.id; source.hidden = false;
      if (!shared && data.postId) {
        source.textContent = '返回原文';
        source.onclick = e => {
          if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
          e.preventDefault(); panel.close();
        };
      }
    }
    function paint(alpha = 1) {
      ctx.drawImage(bg.canvas,0,0);
      if (alpha <= 0) return;
      ctx.save(); ctx.globalAlpha = alpha;
      ctx.shadowColor = 'rgba(12,20,24,.6)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 3;
      ctx.drawImage(glyph.canvas,0,0); ctx.restore();
    }
    function still() {
      cancelAnimationFrame(raf); raf = 0;
      pointer = null; paint();
    }
    function frame(now) {
      if (document.hidden || !panel.open) { still(); return; }
      if (now - last < 32) { raf = requestAnimationFrame(frame); return; }
      last = now;
      const t = (now-start)/1000;
      if (t >= 3.65) { still(); return; }
      const envelope = Math.min(1,t*3.6,(3.65-t)*2.2);
      const fx = state.e;
      paint(1-envelope*(fx === 2 ? .6 : 1));
      ctx.save();
      ctx.fillStyle = ['white','rgb(255,226,171)','rgb(207,237,255)','rgb(255,245,162)'][fx];
      for (const p of dots) {
        const local = Math.max(0, t-p.r*.66), k = Math.min(1,local*.75);
        const move = k * Math.min(1,Math.max(0,(3.65-t)/1.18)) ** 2;
        let x = p.x, y = p.y, w = 3, h = 3;
        if (fx === 0) {
          const reach = pointer ? Math.max(0,1-Math.hypot(p.x-pointer.x,p.y-pointer.y)/235) : 0;
          const push = move*(.25+reach*1.7+p.r);
          x += push*(pointer ? (p.x-pointer.x)*1.2 : 205)+Math.sin(p.angle+t*2)*push*95;
          y += push*(Math.cos(p.angle+t)*94-42);
        } else if (fx === 1) {
          y += move*move*(H-53-p.y-p.r*29); x += Math.sin(p.angle+local*2)*move*32;
        } else if (fx === 2) {
          const fall = Math.max(0,local*130-(p.edge-y));
          const target = Math.min(p.edge,y+local*130) + .015*fall*fall;
          y += (Math.min(H-28,target)-y)*Math.min(1,move*2);
          w = 2; h = 3+Math.min(12,fall/6)*move;
        } else {
          x += Math.cos(p.angle+t*.8)*move*122; y += (Math.sin(p.angle+local*2)*76-92)*move;
          w = h = 2+2*Math.sin(p.angle+t*4)**2;
        }
        ctx.globalAlpha = envelope*(fx === 3 ? .6+.4*Math.sin(t*5+p.angle) : .9);
        ctx.fillRect(x,y,w,h);
      }
      ctx.restore(); raf = requestAnimationFrame(frame);
    }
    function play() {
      if (!state.text.trim() || document.hidden) return;
      if (!dots) dots = sample(glyph);
      cancelAnimationFrame(raf); start = performance.now(); last = 0; raf = requestAnimationFrame(frame);
    }
    function changeScene() {
      image = new Image();
      const next = image;
      artwork(bg,null,state.s); paint();
      next.onload = () => {
        if (image !== next || !panel.open) return;
        artwork(bg,next,state.s); if (!raf) paint();
      };
      next.src = 'assets/'+images[state.s]+'.webp';
    }
    function edited() {
      saving?.abort(); saving = null;
      link.hidden = true; link.value = ''; status.textContent = hint;
      share.disabled = !state.text.trim();
      share.textContent = '复制卡片链接';
    }
    function refresh() {
      state.text = plain(input.value);
      if (input.value !== state.text) input.value = state.text;
      $('#pc-length').textContent = Array.from(state.text).length+' / 60';
      canvas.setAttribute('aria-label','明信片上的话　'+state.text);
      $('#pc-save').disabled = $('#pc-share').disabled = $('#pc-repeat').disabled = !state.text.trim();
      typeset(glyph,state.text); dots = null; still();
    }
    input.oninput = event => { if (!event.isComposing) { edited(); refresh(); } };
    input.oncompositionend = () => { edited(); refresh(); };
    panel.querySelectorAll('[data-fx]').forEach((button,i) => {
      button.setAttribute('aria-pressed',i === state.e);
      button.onclick = () => {
        $('[aria-pressed=true][data-fx]').setAttribute('aria-pressed','false');
        button.setAttribute('aria-pressed','true'); state.e = i; edited(); pointer = null; play();
      };
    });
    $('#pc-repeat').onclick = () => { pointer = null; play(); };
    $('#pc-still').onclick = still;
    function touch(event) {
      const r = canvas.getBoundingClientRect();
      pointer = {x:(event.clientX-r.left)*W/r.width,y:(event.clientY-r.top)*H/r.height};
      if (!raf || performance.now()-start > 2400) play();
    }
    canvas.onpointerdown = touch;
    canvas.onpointermove = event => { if (event.buttons || (state.e === 0 && !reduced.matches)) touch(event); };
    $('#pc-scene').selectedIndex = state.s;
    $('#pc-scene').onchange = e => { state.s = e.target.selectedIndex; edited(); changeScene(); };
    $('#pc-audio').selectedIndex = state.a;
    $('#pc-audio').onchange = e => {
      engine?.pause(); state.a = e.target.selectedIndex; edited(); listen.disabled = !state.a;
    };
    // 先准备播放器脚本，只有按下播放才获取所选的一条录音。
    function prepare() {
      listen.disabled = true;
      LttoPlay.sound().then(lib => {
        if (!panel.open) return;
        engine = new lib.SoundEngine({
          createContext:() => new (window.AudioContext || window.webkitAudioContext)({sampleRate:32000}),
          fetchAudio:(src,init) => fetch('games/sound/'+src,init),
          onState:mode => {
            listen.textContent = ['playing','starting','loading'].includes(mode) ? '暂停' : '播放';
            if (mode === 'error') status.textContent = '声音没能播放，请再试一次。';
          }
        });
        listen.disabled = !state.a;
      }).catch(() => { status.textContent = '声音加载失败，点击播放可重试。'; listen.disabled = !state.a; });
    }
    listen.onclick = () => {
      if (!engine) { prepare(); return; }
      if (engine.desired) { engine.pause(); return; }
      engine.setMix({master:55,tracks:{[sounds[state.a]]:82}});
      engine.play();
    };
    share.onclick = async () => {
      if (saving || !state.text.trim()) return;
      const job = saving = new AbortController();
      const current = () => saving === job && panel.open && !job.signal.aborted;
      const body = serialize();
      share.disabled = true;
      link.hidden = true;
      try {
        if (saved?.body !== body) {
          share.textContent = '生成链接中…';
          const {data:record} = await requestJson(API_BASE+'/api/v1/postcards',{
            method:'POST', headers:{'Content-Type':'application/json'}, body,
            signal:job.signal, timeout:10000
          });
          if (!current()) return;
          if (!/^\/c\/[A-Za-z0-9_-]{12}$/.test(record?.path) || record.path !== '/c/'+record.code) {
            throw new Error('无效的短链接');
          }
          saved = {body,url:shortUrl(record.path)};
        }
        link.value = saved.url;
        try {
          await navigator.clipboard.writeText(saved.url);
          if (current()) status.textContent = '短链接已复制，可以发给朋友了。';
        } catch {
          if (!current()) return;
          link.hidden = false; link.focus(); link.select();
          status.textContent = '短链接已生成，请手动复制。';
        }
      } catch (error) {
        if (current()) status.textContent = error.message.includes('频繁')
          ? '分享太频繁了，请稍后重试。' : '短链接生成失败，请重试。也可以先保存图片。';
      } finally {
        if (current()) {
          saving = null; share.disabled = !state.text.trim(); share.textContent = '复制卡片链接';
        }
      }
    };
    $('#pc-save').onclick = async () => {
      const selected = image;
      try { await selected.decode(); } catch { /* 背景不可用时保留纯色卡片 */ }
      if (!panel.open || selected !== image) return;
      still();
      canvas.toBlob(blob => {
        if (!blob || !panel.open) return;
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob); a.download = 'Ltto-明信片.png'; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href),2000);
      });
    };
    const pause = () => { still(); engine?.pause('hidden'); };
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); },{signal:events.signal});
    window.addEventListener('pagehide',pause,{signal:events.signal});
    window.addEventListener('popstate',() => {
      // 浏览器可能紧接着触发新卡片的 hashchange，先移走旧节点，避免重复的控件 ID。
      pause(); panel.close(); panel.remove();
    },{signal:events.signal});
    panel.addEventListener('close',() => {
      events.abort(); saving?.abort(); cancelAnimationFrame(raf); engine?.destroy(); image.onload = null;
      if (shared && location.hash === data.cardHash) history.replaceState(history.state,'',location.pathname+location.search);
      data.onClose();
    },{once:true});
    refresh(); changeScene(); prepare();
    if ((shared || data.postId) && !reduced.matches && !document.body.classList.contains('garden-motion-off')) play();
  }
  window.LttoCard = {open};
})();
