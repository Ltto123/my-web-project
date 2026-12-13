// 所有工具只在打开时订阅事件。命令行只解析本站内置指令。
(() => {
  'use strict';
  let active = null;
  function close() {
    if (!active) return;
    const previous = active;
    active = null;
    previous.controller.abort();
    if (previous.node?.open) previous.node.close();
    previous.node?.remove();
    previous.onClose();
  }
  function mount(session,node) {
    session.node = node;
    if (node instanceof HTMLDialogElement) {
      node.addEventListener('close',() => { if (active === session) close(); },session.options);
    }
    return selector => node.querySelector(selector);
  }

  function terminal(session) {
    const panel = LttoPlay.dialog('命令行','terminal',
      '<div id="tool-log" role="log" aria-label="执行结果" tabindex="0"></div>'+
      '<form id="tool-prompt"><span aria-hidden="true">›</span><input id="tool-command" aria-label="输入命令" placeholder="试试 weather winter" maxlength="80" autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="off"><button>执行</button></form>'+
      '<div class="tool-samples"><button>help</button><button>games</button><button>weather winter</button><button>cat</button><button>clear</button></div>');
    const $ = mount(session,panel);
    const log = $('#tool-log'), input = $('#tool-command');
    const commands = [], help = 'about　关于本站\ngames　打开游戏与休闲\nweather winter　切到冬天，支持 spring、summer、autumn、winter 和 art\nphysics　拆开网页　　card　做明信片\npixel　像素小人　　cat　网页小猫　　fog　擦玻璃\ntrail　我的足迹　　history　建站时间线\ninspect　开发者视图　　clear　清屏　　exit　退出';
    let index = 0;
    function write(text) {
      const line = document.createElement('p');
      line.textContent = text; log.append(line);
      if (log.childElementCount > 50) log.firstChild.remove();
      log.scrollTop = log.scrollHeight;
    }
    function run(value) {
      if (!value.trim()) return;
      commands.push(value); if (commands.length > 20) commands.shift();
      index = commands.length; input.value = ''; input.focus();
      const cmd = value.trim().toLowerCase().replace(/\s+/g,' ');
      write('› '+value);
      if (cmd === 'help') return write(help);
      if (cmd === 'about') return write('Ltto 的个人博客。这里有文章、动态、资源、学习工具和小游戏。');
      if (cmd === 'clear') return log.replaceChildren();
      if (cmd === 'exit') return close();
      if (cmd === 'games') { close(); location.assign('/lab'); return; }
      if (/^weather( (art|spring|summer|autumn|winter))?$/.test(cmd)) return LttoPlay.open('weather',{season:cmd.split(' ')[1]});
      if (['physics','card','trail','history','cat','pixel','fog','inspect'].includes(cmd)) return LttoPlay.open(cmd);
      write('没有这个命令。输入 help 查看可用命令。');
    }
    $('#tool-prompt').onsubmit = e => { e.preventDefault(); run(input.value); };
    $('.tool-samples').onclick = e => { if (e.target.matches('button')) run(e.target.textContent); };
    input.onkeydown = e => {
      if (e.isComposing || !['ArrowUp','ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      index = Math.max(0,Math.min(commands.length,index+(e.key === 'ArrowUp' ? -1 : 1)));
      input.value = commands[index] || '';
    };
    write('只支持本站命令。输入 help 查看列表，按 ↑ 找回上一条命令。');
    input.focus();
  }

  function inspect(session) {
    const box = document.createElement('aside');
    box.setAttribute('aria-label','开发者视图'); box.className = 'tool-inspect play-float';
    box.innerHTML = '<header><strong>开发者视图</strong><button aria-label="关闭" class="tool-exit">×</button></header>'+
      '<div class="tool-metrics"><span><b id="tool-fps">…</b>帧 / 秒</span><span><b id="tool-nodes"></b>页面元素</span><span><b id="tool-kb"></b>传输 KB</span></div>'+
      '<div id="tool-target">把鼠标移到页面元素上看尺寸</div>'+
      '<div class="tool-actions"><button id="tool-lines" aria-pressed="true">显示边框</button><button id="tool-power">调重力 ↗</button></div>';
    const $ = mount(session,box);
    document.body.append(box);
    const lines = $('#tool-lines'), fps = $('#tool-fps'), nodes = $('#tool-nodes'), kb = $('#tool-kb'), detail = $('#tool-target');
    const outline = enabled => {
      document.body.classList.toggle('play-inspecting',enabled);
      lines.setAttribute('aria-pressed',String(enabled));
    };
    lines.onclick = () => outline(lines.getAttribute('aria-pressed') !== 'true');
    $('#tool-power').onclick = () => LttoPlay.open('physics');
    $('.tool-exit').onclick = close; $('.tool-exit').focus({preventScroll:true});
    let last = performance.now(), frames = 0, raf = 0, target;
    function metrics() {
      nodes.textContent = document.getElementsByTagName('*').length;
      const list = [...performance.getEntriesByType('navigation'),...performance.getEntriesByType('resource')];
      kb.textContent = Math.round(list.reduce((n,item) => n + (item.transferSize || 0),0)/1024);
    }
    function covered() {
      return document.hidden || document.body.classList.contains('dialog-open') || document.querySelector('dialog[open]');
    }
    function tick(now) {
      if (covered()) return;
      frames++;
      if (now-last >= 900) {
        fps.textContent = Math.round(frames*1000/(now-last));
        last = now; frames = 0; metrics();
      }
      raf = requestAnimationFrame(tick);
    }
    function pick(e) {
      const item = e.target;
      if (!(item instanceof Element) || item === target || box.contains(item)) return;
      const r = item.getBoundingClientRect();
      target?.removeAttribute('data-play-picked');
      target = item; target.setAttribute('data-play-picked','');
      const name = item.localName+(item.id ? '#'+item.id : item.classList[0] ? '.'+item.classList[0] : '');
      detail.textContent = name.slice(0,48)+'　'+Math.round(r.width)+' × '+Math.round(r.height);
    }
    document.addEventListener('pointerover',pick,session.options);
    document.addEventListener('focusin',pick,session.options);
    document.addEventListener('keydown',e => {
      if (e.key === 'Escape' && !e.defaultPrevented && !covered()) close();
    },session.options);
    function checkVisibility() {
      cancelAnimationFrame(raf);
      if (!covered()) { frames = 0; last = performance.now(); raf = requestAnimationFrame(tick); }
    }
    const observer = new MutationObserver(checkVisibility);
    observer.observe(document.body,{attributes:true,attributeFilter:['class']});
    document.addEventListener('visibilitychange',checkVisibility,session.options);
    document.addEventListener('close',checkVisibility,{capture:true,...session.options});
    session.controller.signal.addEventListener('abort',() => {
      observer.disconnect(); cancelAnimationFrame(raf); target?.removeAttribute('data-play-picked'); outline(false);
    });
    outline(true); metrics(); raf = requestAnimationFrame(tick);
  }

  // 打开时生成一张不规则的水珠纹理。只刷新笔触遮罩，水珠本身不需要逐帧重绘。
  function droplets(pane) {
    const tile = document.createElement('canvas');
    tile.width = 680; tile.height = 810;
    const ctx = tile.getContext('2d');
    for (let i=0; i<1330; i++) {
      const x = 6+Math.random()*668, y = 10+Math.random()*790;
      const radius = .6+Math.random()**5*4.4;
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(radius,radius*(1+Math.random()*.7));
      ctx.globalAlpha = .35+Math.random()*.6;
      if (radius > 3.8 && Math.random() < .18) {
        const line = ctx.createLinearGradient(0,-10,0,0);
        line.addColorStop(0,'rgba(255,255,255,0)');
        line.addColorStop(1,'rgba(255,255,255,.45)');
        ctx.strokeStyle = line; ctx.lineWidth = .4;
        ctx.beginPath(); ctx.moveTo(0,-10); ctx.bezierCurveTo(-1,-6,.6,-4,0,0); ctx.stroke();
      }
      const shade = ctx.createLinearGradient(0,-1,0,1);
      shade.addColorStop(0,'rgba(29,55,72,.37)');
      shade.addColorStop(.57,'rgba(218,245,251,.15)');
      shade.addColorStop(1,'rgba(255,255,255,.87)');
      ctx.fillStyle = shade; ctx.beginPath(); ctx.arc(0,0,1,0,7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.86)';
      ctx.beginPath(); ctx.arc(-.28,-.44,.25,0,7); ctx.fill();
      ctx.restore();
    }
    pane.style.backgroundImage = 'url('+tile.toDataURL()+')';
  }

  function fog(session) {
    const panel = LttoPlay.dialog('雾面玻璃','fog',
      '<div id="fog-pane" aria-hidden="true"></div><div class="fog-tools">'+
      '<span>在玻璃上写字或画画</span><label>笔宽<input aria-label="笔宽" id="fog-size" type="range" min="10" max="120" value="50"></label>'+
      '<button id="fog-wipe">擦一块</button><button id="fog-reset">重新起雾</button></div>');
    const $ = mount(session,panel);
    const pane = $('#fog-pane'), width = $('#fog-size');
    const mask = document.createElement('canvas'), ctx = mask.getContext('2d');
    let scale, raf = 0, prev, down = null;
    function draw() {
      raf = 0;
      pane.style.maskImage = 'url('+mask.toDataURL()+')';
    }
    function reset() {
      scale = Math.min(.5,640/Math.max(1,panel.clientWidth,panel.clientHeight));
      mask.width = Math.max(1,Math.ceil(panel.clientWidth*scale));
      mask.height = Math.max(1,Math.ceil(panel.clientHeight*scale));
      ctx.fillRect(0,0,mask.width,mask.height);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.lineCap = 'round'; prev = null;
      if (!raf) raf = requestAnimationFrame(draw);
    }
    function stroke(x,y,size) {
      ctx.lineWidth = size*scale;
      ctx.beginPath(); ctx.moveTo((prev?.x ?? x)*scale,(prev?.y ?? y)*scale);
      ctx.lineTo((x+.01)*scale,y*scale); ctx.stroke();
      prev = {x,y};
      if (!raf) raf = requestAnimationFrame(draw);
    }
    pane.onpointerdown = e => {
      if (down !== null || e.button !== 0) return;
      down = e.pointerId; pane.setPointerCapture(down); prev = null;
      stroke(e.clientX,e.clientY,width.valueAsNumber);
    };
    pane.onpointermove = e => { if (down === e.pointerId) stroke(e.clientX,e.clientY,width.valueAsNumber); };
    pane.onlostpointercapture = () => { prev = null; down = null; };
    $('#fog-reset').onclick = reset;
    $('#fog-wipe').onclick = () => {
      prev = null;
      const x = panel.clientWidth, y = panel.clientHeight;
      for (let i=0; i<100; i++) stroke(x*(.32+.36*i/100),y*(.48-.16*i/100+.13*Math.cos(i*.25)),width.valueAsNumber*1.5);
      prev = null;
    };
    window.addEventListener('resize',reset,session.options);
    session.controller.signal.addEventListener('abort',()=>cancelAnimationFrame(raf));
    droplets(pane); reset();
  }
  function open({id,onClose}) {
    const toggle = id === active?.id;
    close();
    if (toggle) return;
    const controller = new AbortController();
    active = {id,onClose,controller,options:{signal:controller.signal}};
    ({fog,inspect,terminal})[id](active);
  }
  window.LttoExtras = {open,close,get active(){ return active?.id; }};
})();
