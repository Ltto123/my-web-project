/* 场景统一用 1024 格正方形坐标。背景只在换景和尺寸变化时重绘。 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const stage = $('stage'), branches = $('branches'), overlay = $('placement');
  const land = $('land'), flakes = $('flakes');
  const special = [
    {id:'roadtrip', name:'小狗兜风', rect:[0,164,583,698]},
    {id:'puppy', name:'德牧宝宝', rect:[585,143,394,715]},
    {id:'drinks', name:'两杯冬日', rect:[995,145,537,699]}
  ];
  const scenes = {forest:'雪夜森林',berry:'草莓奶油',frost:'冰雪童话',hearth:'壁炉小屋',stars:'星空圣诞'};
  const choices = [...special,...TreeOrnaments.items];
  const names = new Map(choices.map(i=>[i.id,i.name]));
  const label = o => o.image ? '自制挂件' : names.get(o.kind) || '圣诞礼物';
  const clamp = (v,a,b) => Math.max(a,Math.min(v,b));
  const pixels = v => v+'px';
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const lowMotion = () => still.matches || document.documentElement.hasAttribute('data-still');
  let image, landscape, width, height, unit, left, top, moving, ghost, onPosition;
  // 存档、后端和避让算法共享同一坐标系。只在绘制和拾取时按各版树冠换算。
  function framing(id,square) {
    const original=id==='forest';
    const sx=original ? 1 : square ? .74 : .89;
    const sy=original ? 1 : id==='berry' ? .82 : .92;
    return {
      x:v=>.5+(v-.5)*sx, y:v=>.08+(v-.08)*sy,
      unx:v=>.5+(v-.5)/sx, uny:v=>.08+(v-.08)/sy,
      scale:Math.min(sx,sy), star:original ? .066 : square ? .092 : .069
    };
  }
  let view=framing('forest',false);
  let shown=[], hit, flight=-10000, joy=-5000, surprise=-5000, tick, playing=true;
  const bitmaps = new Map();
  function picture(src) {
    if (!bitmaps.has(src)) {
      const img=new Image();
      bitmaps.set(src,img);
      img.src=src;
    }
    return bitmaps.get(src);
  }
  const sheet=picture('charms.webp');
  function paint(ctx,o,x,y,size) {
    const ref = special.find(i=>i.id===o.kind);
    ctx.save(); ctx.translate(x,y); ctx.rotate((o.rotation||0)*Math.PI/180);
    if (o.image) {
      const img=picture(o.image);
      if (img.naturalWidth) {
        const k=size/Math.max(img.naturalWidth,img.naturalHeight);
        const w=k*img.naturalWidth,h=k*img.naturalHeight;
        ctx.drawImage(img,-w/2,-h/2,w,h);
      } else TreeOrnaments.draw(ctx,'gift',0,0,size);
    } else if (ref && sheet.naturalWidth) {
      const [sx,sy,sw,sh]=ref.rect.map(v=>v/2);
      const w=size*sw/sh;
      ctx.drawImage(sheet,sx,sy,sw,sh,-w/2,-size/2,w,size);
    } else if (!TreeOrnaments.draw(ctx,o.kind,0,0,size)) TreeOrnaments.draw(ctx,'gift',0,0,size);
    ctx.restore();
  }
  function icon(o,edge=120) {
    const c=document.createElement('canvas');
    c.width=c.height=edge;
    c.setAttribute('aria-hidden','true');
    const ctx=c.getContext('2d');
    const render=()=>{ctx.clearRect(0,0,edge,edge);paint(ctx,{...o,rotation:0},edge/2,edge/2,edge)};
    const asset=o.image ? picture(o.image) : special.some(i=>i.id===o.kind) ? sheet : null;
    if (asset&&!asset.complete) asset.addEventListener('load',render,{once:true});
    render();
    return c;
  }

  // 同一棵树对所有人显示相同的布置。自动挂饰从不写入心愿，也不会挤走它们。
  const layout = [
    ['roadtrip',.602,.384,1.74,-5],['puppy',.395,.544,1.87,-4],['drinks',.622,.699,1.78,-6],
    ['cane',.332,.316,.93,12],['bauble-gold',.453,.409,.60,0],['bell',.772,.456,.84,12],
    ['letter',.247,.483,.91,-12],['bauble-red',.505,.551,.74,0],['ginger',.665,.551,.88,11],
    ['bauble-red',.187,.636,.65,0],['stocking',.325,.723,1.03,12],['bauble-gold',.807,.649,.69,0],
    ['bauble-red',.478,.744,.63,0],['bauble-gold',.159,.777,.53,0],['bauble-red',.873,.78,.57,0],
    ['bauble-red',.693,.291,.49,0],['bauble-gold',.389,.814,.41,0],['bauble-gold',.735,.807,.47,0]
  ];
  const size = o=>.102*o.scale;
  const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const overlaps=(a,b)=>dist(a,b)<(size(a)+size(b))*.47;
  function decorations(seed,occupied) {
    if (!seed) return [];
    let n=seed;
    const rand=()=>((n=Math.imul(1664525,n)+1013904223>>>0)/4294967296);
    const groups=[['bauble-gold','bauble-red'],['bauble-mint','bauble-snow'],['bauble-heart','bauble-gold'],['bauble-night','star']];
    const colors=groups[seed%groups.length];
    const deck=TreeOrnaments.items.filter(o=>o.category!=='彩球灯饰').map(o=>o.id);
    const result=[];
    for (let [kind,x,y,scale,rotation] of layout) {
      if(seed!==1) {
        if(kind.startsWith('bauble')) kind=colors[rand()<.5?0:1];
        else if(scale>1.5) {
          if(seed%3!==0) {kind=deck.splice(Math.floor(rand()*deck.length),1)[0]; scale=1.2}
        } else kind=deck.splice(Math.floor(rand()*deck.length),1)[0];
        rotation+=Math.round(16*rand()-8);
        if (seed%2===0) x=1-x;
      }
      const item={kind,x,y,scale,rotation,auto:true};
      if(!occupied.some(o=>overlaps(o,item))&&!result.some(o=>overlaps(o,item))) result.push(item);
    }
    return result;
  }
  function bound(o,x,y) {
    const radius=size(o)/2;
    o.y=clamp(y,.285+radius*.6,.859-radius*.45);
    const range=Math.min(.419-radius*.45,.075+o.y*.42-radius*.52);
    o.x=clamp(x,.5-range,.5+range);
  }
  function position(item,items) {
    // 最多查看 80 个候选点，优先替换虚拟挂件，再选更宽松的树枝。
    let best=-Infinity;
    const points=layout.map(a=>[a[1],a[2]]);
    for(let row=0;row<7;row++) for(let col=-row-2;col<=row+2;col+=2) points.push([.5+col*.054,.32+row*.08]);
    for(const [x,y] of points) {
      const pos={...item};bound(pos,x,y);
      const room=Math.min(.16,...items.map(o=>dist(o,pos)-size(o)*.46));
      const score=room-Math.abs(pos.y-.48)*.06-Math.abs(pos.x-.5)*.04;
      if (score>best) { item.x=pos.x;item.y=pos.y;best=score }
    }
    return item;
  }
  function place(el,x,y,d) {
    el.style.left=pixels(left+unit*x);
    el.style.top=pixels(top+unit*y);
    el.style.width=el.style.height=pixels(unit*d);
  }
  function align() {
    for(const el of branches.children) {
      const o=el.item;
      place(el,view.x(o.x),view.y(o.y),size(o)*view.scale);
    }
    place($('star'),.5,view.star,.107);
    if(moving) moveGhost();
  }
  function make(item,editing=false) {
    const b=document.createElement(editing?'div':'button');
    b.className='charm'+(item.auto||editing?'':' real');
    b.item=item;
    b.style.setProperty('--r',item.rotation+'deg');
    b.append(icon(item,Math.ceil(size(item)*1250)));
    if(!editing) {
      b.title=item.auto ? '用「'+label(item)+'」写心愿' : label(item)+' · '+(item.nickname||'朋友');
      b.setAttribute('aria-label',b.title);
      b.onclick=()=>hit(item);
    }
    return b;
  }
  function show(tree,handler,animated=false) {
    hit=handler;
    const items=tree.items.filter(o=>o.id!==moving?.id || !moving);
    shown=[...decorations(tree.seed,moving?[...items,moving]:items),...items];
    for(const src of bitmaps.keys()) {
      if(src!=='charms.webp'&&!tree.items.some(o=>o.image===src)&&src!==moving?.image)bitmaps.delete(src);
    }
    branches.classList.toggle('arrive',animated);
    branches.replaceChildren(...shown.map((o,i)=>{
      const el=make(o); el.style.setProperty('--delay',i*33+'ms'); return el;
    }));
    setScene(tree.scene);
    align();
  }
  function moveGhost() {
    if(!moving)return;
    place(ghost,view.x(moving.x),view.y(moving.y),size(moving)*view.scale);
    ghost.style.setProperty('--r',moving.rotation+'deg');
    for(const el of branches.children) {
      if(el.item.auto)el.style.opacity=overlaps(el.item,moving)?'0':'1';
    }
  }
  function edit(o,ok) {
    moving=o;
    onPosition=ok;
    overlay.hidden=$('hint').hidden=!moving;
    overlay.replaceChildren();
    if(lowMotion())repaint();
    if(!moving)return;
    ghost=make(o,true);overlay.append(ghost);
    moveGhost();
    overlay.focus({preventScroll:true});
  }
  function move(e) {
    if(!moving)return;
    const rect=stage.getBoundingClientRect();
    bound(moving,view.unx((e.clientX-rect.left-left)/unit),view.uny((e.clientY-rect.top-top)/unit));
    moveGhost();
  }
  overlay.onpointerdown=e=>{
    if(!e.isPrimary)return;
    // 手机切到编辑布局后，第一次点击可能早于 ResizeObserver。
    if(stage.clientHeight!==height||stage.clientWidth!==width)resize();
    overlay.setPointerCapture(e.pointerId);move(e);
  };
  overlay.onpointermove=e=>{ if(overlay.hasPointerCapture(e.pointerId))move(e) };
  overlay.onkeydown=e=>{
    if(e.key==='Enter')return onPosition();
    const step=e.shiftKey ? .04 : .012;
    if(e.key.startsWith('Arrow')) {
      e.preventDefault();bound(moving,moving.x+step*((e.key==='ArrowRight')-(e.key==='ArrowLeft')),moving.y+step*((e.key==='ArrowDown')-(e.key==='ArrowUp')));moveGhost();
    }
  };

  function backdrop(ctx,img,w,h,u,l,t) {
    if(!img?.naturalWidth)return;
    const span=u*img.naturalWidth/img.naturalHeight, start=l+(u-span)/2;
    ctx.imageSmoothingEnabled=true;
    // 用同一张图的边缘衔接不同比例的工具栏，不在原画上叠加整屏色罩。
    const night=({berry:'#55301e',frost:'#26415c',hearth:'#281513',stars:'#020e29'})[landscape]||'#032840';
    ctx.fillStyle=night;ctx.fillRect(0,0,w,h);
    // 窄边仅拉伸外圈，避免镜像重复出现两盏灯、两个天文台。
    ctx.drawImage(img,start,t,span,u);
    if(start>0) {
      const edge=span*.13, strip=img.naturalWidth*.13;
      ctx.drawImage(img,0,0,strip,img.naturalHeight,0,t,start+edge,u);
      ctx.drawImage(img,img.naturalWidth-strip,0,strip,img.naturalHeight,w-start-edge,t,start+edge,u);
    }
    if(t>0) {
      ctx.drawImage(img,0,0,img.naturalWidth,img.naturalHeight*.04,Math.min(0,start),0,Math.max(w,span),t+u*.04);
      const dusk=ctx.createLinearGradient(0,0,0,t+u*.045);
      dusk.addColorStop(0,night);dusk.addColorStop(.6,night+'bb');dusk.addColorStop(1,night+'00');
      ctx.fillStyle=dusk;ctx.fillRect(0,0,w,t+u*.045);
    }
    if(t+u<h) {
      const y=t+u;
      ctx.save();ctx.translate(0,y*2);ctx.scale(1,-1);
      ctx.drawImage(img,start,y-u,span,u);
      ctx.restore();
      const shade=ctx.createLinearGradient(0,y-u*.035,0,Math.min(h,y+u*.09));
      shade.addColorStop(0,night+'00');shade.addColorStop(.29,night+'c2');shade.addColorStop(1,night);
      ctx.fillStyle=shade;ctx.fillRect(0,y-u*.035,w,h-y+u*.035);
    }
  }
  function background() {
    backdrop(land.getContext('2d'),image,width,height,unit,left,top);
  }
  let pending;
  // 短竖屏打开编辑栏时舞台会变矮，保持原先的方图。
  const useSquare=()=>width/height<1.2 || matchMedia('(orientation: portrait)').matches;
  function setScene(id,wideOnly=false) {
    if(!Object.hasOwn(scenes,id))id='forest';
    const square=!wideOnly && id!=='forest' && useSquare();
    const file=id+(square?'-mobile':'')+'.webp';
    if(pending?.getAttribute('src')===file)return;
    landscape=id;
    surprise=-5000;
    TreePuppy.setScene(id);
    stage.dataset.scene=id;
    view=framing(id,square);
    align();
    const target=new Image();
    pending=target;
    target.onload=()=>{
      if(target!==pending)return;
      image=target;background();
      frame(performance.now());
      if(!lowMotion())land.animate([{opacity:.6},{opacity:1}],{duration:360});
    };
    target.onerror=()=>{if(target===pending && id!=='forest')setScene(square?id:'forest',true)};
    target.src=file;
  }
  function resize() {
    width=stage.clientWidth;height=stage.clientHeight;
    if(!width||!height)return;
    const mobile=getComputedStyle($('world')).display==='flex';
    unit=Math.min(width*1.02, mobile?height-(moving?24:Math.min(106,height*.19)):height);
    if(!useSquare())unit=Math.min(unit,width/1.36);
    left=(width-unit)/2;
    top=mobile ? (height-unit)*.54 : (height-unit)*.56;
    const y=mobile && !moving ? Math.min(.907,(height-top-52)/unit-.07) : .907;
    // 桌面端的两个按钮位于雪地两侧，给它们留出可点击空间。
    const reach=mobile ? .37 : clamp((width/2-width*.04-175)/unit-.064,.15,.38);
    TreePuppy.layout({u:unit,l:left,t:top,home:.5+Math.min(.28,reach),reach,y});
    for(const canvas of [land,flakes]) {
      const ratio=Math.min(devicePixelRatio,canvas===flakes?1:1.7,1720/Math.max(width,height));
      canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
      canvas.getContext('2d').setTransform(ratio,0,0,ratio,0,0);
    }
    if(landscape)setScene(landscape);
    background();align();frame(performance.now());
  }
  const snow=Array.from({length:75},()=>[Math.random(),Math.random(),Math.random(),Math.random()]);
  const glow=document.createElement('canvas');
  glow.width=glow.height=72;
  const g=glow.getContext('2d'),gradient=g.createRadialGradient(36,36,0,36,36,36);
  ['#ffffea','#ffdb78a8','#ffc15237','#ffbe3300'].forEach((c,i)=>gradient.addColorStop([0,.2,.53,1][i],c));
  g.fillStyle=gradient;g.fillRect(0,0,72,72);
  function spark(ctx,x,y,r) {
    ctx.beginPath();
    ctx.moveTo(x,y-r);
    for(const [dx,dy] of [[.16,-.18],[.76,0],[.16,.18],[0,1],[-.16,.18],[-.76,0],[-.16,-.18]])ctx.lineTo(x+r*dx,y+r*dy);
    ctx.closePath();ctx.fill();
  }
  function effects(ctx,now,w,h,u,l,t,poster=false) {
    ctx.save();
    ctx.fillStyle='#fffbe2';
    for(const [i,[a,b,c,d]] of snow.entries()) {
      const y=((b+now*.00002*(1+1.8*c))%1)*h;
      const x=a*w+Math.sin(now*.00082+d*8)*12;
      if ((landscape==='hearth'||landscape==='berry')&&i>15) break;
      ctx.globalAlpha=.35+.62*d;
      if(i%9===0)spark(ctx,x,y,3+5*c);
      else ctx.fillRect(Math.floor(x),Math.floor(y),1+c*2,1+c*2);
    }
    ctx.globalCompositeOperation='lighter';
    for(const [tier,half,y,dip,num] of [[0,162,312,58,8],[1,224,445,70,10],[2,292,596,85,12],[3,345,732,84,12]]) {
      for(let i=0;i<=num;i++) {
        const p=2*i/num-1;
        const x=l+u*view.x(.5+p*half/1024),dy=t+u*view.y((y+dip*(1-p*p))/1024);
        const alpha=.5+.5*Math.sin(now*.0026+i*1.3+tier);
        const r=u*(.013+alpha*.016);
        ctx.globalAlpha=alpha*.55;
        ctx.drawImage(glow,x-r,dy-r,r*2,r*2);
        if(alpha>.92) spark(ctx,x,dy,r*.58);
      }
    }
    const z=u*(.11+.02*Math.sin(now*.002));
    ctx.globalAlpha=.43;
    ctx.drawImage(glow,l+.5*u-z,t+view.star*u-z,z*2,z*2);
    ctx.restore();
    const burst=(now-surprise)/3600;
    if(!poster && image && image===pending && !lowMotion()) {
      TreeLife.draw(ctx,{scene:landscape,now,width:w,height:h,unit:u,left:l,top:t,
        square:image.naturalHeight===image.naturalWidth,burst:burst>=0&&burst<=1 ? burst : -1});
    }
    if(poster)TreePet.draw(ctx,l+u*.78,t+u*.907,u*.138,now,now<joy?'happy':'idle');
    else TreePuppy.draw(ctx,now,lowMotion(),!!moving);
    const pass=(now-flight)/6400;
    if(!poster && pass>=0&&pass<1) {
      const x=pass*(w+u*.58)-u*.29;
      const y=t+u*(.215-.105*Math.sin(pass*Math.PI)+.02*Math.sin(pass*16));
      TreePet.sleigh(ctx,x,y,u*.365,now);
    }
  }
  function frame(time) {
    const ctx=flakes.getContext('2d');
    ctx.clearRect(0,0,width,height);
    effects(ctx,lowMotion()?0:time,width,height,unit,left,top);
  }
  const repaint=()=>frame(performance.now());
  function run() {
    clearTimeout(tick);
    if(document.hidden || !playing || lowMotion())return;
    frame(performance.now());
    tick=setTimeout(run,60);
  }
  function resume() { frame(performance.now());run() }
  function happy(fly=false) {
    joy=performance.now()+2600;TreePuppy.cheer();
    if(fly)flight=performance.now();
    if(lowMotion()) {
      const ctx=flakes.getContext('2d');
      frame(0);
      if(fly)TreePet.sleigh(ctx,width*.72,top+unit*.19,unit*.34,0);
    }
  }
  function celebrate() {
    surprise=performance.now();
    if(lowMotion())happy(true);
  }
  stage.addEventListener('click',e=>{
    if(moving||TreePuppy.playing||e.target.closest('button,a'))return;
    const rect=stage.getBoundingClientRect();
    if(e.clientY-rect.top>top+unit*.72)TreePuppy.call((e.clientX-rect.left-left)/unit);
    else celebrate();
  });
  document.addEventListener('visibilitychange',run);
  still.addEventListener('change',resume);
  new IntersectionObserver(entries=>{playing=entries[0].isIntersecting;run()}).observe(stage);
  new ResizeObserver(resize).observe(stage);
  resize();

  async function photo() {
    const bg=pending;
    const ready=shown.map(o=>o.image?picture(o.image):null).filter(Boolean);
    await Promise.all([sheet,bg,...ready].map(el=>el.decode()));
    if(bg!==pending) return photo();
    const c=document.createElement('canvas');
    c.width=1536;c.height=bg.naturalWidth===bg.naturalHeight?1536:1024;
    const u=c.height, l=(c.width-u)/2;
    const ctx=c.getContext('2d');
    backdrop(ctx,bg,c.width,u,u,l,0);
    for(const o of shown) {
      ctx.save();ctx.shadowColor='#0007';ctx.shadowBlur=6;ctx.shadowOffsetY=4;
      paint(ctx,o,l+u*view.x(o.x),u*view.y(o.y),u*size(o)*view.scale);ctx.restore();
    }
    effects(ctx,6650,c.width,u,u,l,0,true);
    return new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(new Error('图片保存失败')),'image/png'));
  }
  window.TreeStage={special,scenes,label,icon,show,edit,position,bound,moveGhost,overlaps,photo,happy,resume,setScene,repaint,celebrate};
})();
