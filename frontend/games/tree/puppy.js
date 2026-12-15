/* 小狗只跟着场景时钟走。坐标相对树高，切换屏幕和挂件时不改心愿存档。 */
(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const pet=$('pet'),field=$('dog-field'),boxes=$('hiding-places'),club=$('dog-club');
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  const places=[.23,.5,.77];
  const finds={
    forest:['squirrel','松鼠'],berry:['strawberry','草莓'],frost:['gem','冰晶'],
    hearth:['train','火车'],stars:['shooting-star','流星']
  };
  const prefix='ltto.tree.souvenir.';
  const captions={
    walk:'点一下树下，或左右拖动，带它散步。',
    fetch:'点画面扔球，等小狗叼回来。',
    hunt:'小狗在闻哪一盒？点开礼盒找宝物。'
  };
  const marks=[];
  let enabled=false,scene='forest',mode='walk',hooks,geo,still=false,drag=null;
  let x=.78,face=-1,clock=0,last,until=1450,mood='idle',job=null,prize=-1;
  let nextIdle=0,streak=0,foundAt=-5000,foodAt=-5000,previousX,handleX=.5,handleY=.69;

  function say(text) {
    if(enabled)$('dog-status').textContent=text;
  }
  function paintIcon(canvas,kind) {
    const c=canvas.getContext('2d'),n=canvas.width;
    if(kind==='ball') TreePet.ball(c,n/2,n/2,n*.79,-.45);
    else if(kind==='bone') bone(c,n/2,n/2,n*.91);
    else TreeOrnaments.draw(c,kind,n/2,n/2,n*.91);
  }
  function bone(c,x0,y0,d) {
    c.save();c.translate(x0,y0);c.rotate(-.57);c.scale(d/32,d/32);
    for(let i=0;i<3;i++) {
      c.fillStyle=['#52272a','#c3763a','#ffce7d'][i];
      c.fillRect(-10,-4+i,20,10-i*2);
      for(const p of [-1,1]) for(const q of [-1,1]) {
        c.beginPath();c.arc(p*10,q*4+1-i*.45,5.7-i,0,Math.PI*2);c.fill();
      }
    }
    c.fillStyle='#fff1bd';c.fillRect(-6,-2,10,1.5);c.fillRect(-12,-6,4,2);
    c.fillStyle='#a75c31';for(const j of [-4,0,4])c.fillRect(j,1,1.7,1.7);
    c.restore();
  }
  function pouch() {
    let count=0;
    for(const b of $('souvenirs').children) {
      const id=b.dataset.place, collected=safeStorage.getItem(prefix+id)==='1';
      const title=TreeStage.scenes[id], label=finds[id][1];
      if(collected)count++;
      b.classList.toggle('locked',!collected);
      b.setAttribute('aria-current',String(id===scene));
      b.title=collected?'挂上'+label:'在「'+title+'」里找'+label;
      b.setAttribute('aria-label',b.title);
    }
    $('dog-count').textContent=count+' / 5';
    $('dog-scene').querySelector('span').textContent=TreeStage.scenes[scene];
    $('dog-finale').hidden=count!==5;
  }
  function select(next) {
    mode=next;drag=null;job=null;prize=-1;
    boxes.hidden=next!=='hunt';field.hidden=!enabled||next==='hunt';
    for(const key of ['walk','fetch','hunt'])$('dog-'+key).setAttribute('aria-pressed',String(key===next));
    $('dog-hunt').querySelector('span').textContent=next==='hunt'?'结束寻宝':'一起寻宝';
    field.setAttribute('aria-label',next==='walk'?'点画面或按左右键遛狗':'点画面或按空格扔球');
    say(captions[next]);
  }
  function showField() {
    if(window.scrollY>0 && getComputedStyle($('world')).display==='flex')window.scrollTo(0,0);
  }
  function faceAt(target) { if(target!==x)face=target>x?1:-1 }
  function rest(state,ms) {
    mood=state;until=clock+ms;job=null;
  }
  function start(kind,target,speed) {
    faceAt(target);
    job={kind,from:x,target,started:clock,speed};
  }
  function otherSide() {return x>.5 ? .19 : .81}
  function walk(to) {
    if(still) {x=to;rest('idle',1800);say('走到啦。点另一个地方再走走。')}
    else start('walk',to,.27);
  }
  function toss(to) {
    if(mode!=='fetch')select('fetch');
    if(Math.abs(to-x)<.16)to=otherSide();
    if(still) {faceAt(to);rest('fetch',1600);caught()}
    else {
      start('chase',to,.83);
      say('追上去，叼回来！');
    }
  }
  function caught() {
    streak++;
    say('第 '+streak+' 次捡回来啦！点画面再扔一次。');
    if(streak%3===0)hooks.celebrate();
  }
  function love() {
    if(mode==='hunt'||mode==='fetch')select('walk');
    rest('happy',1800);foodAt=-5000;
    say('它把爪子搭在你手上了。');
  }
  function feed() {
    select('walk');face=x>.5?-1:1;foodAt=clock;
    rest('eat',1500);say('咔嚓，连饼干屑也吃干净了。');
  }
  function hunt() {
    select('hunt');showField();
    prize=Math.floor(Math.random()*3);
    for(const b of boxes.children)b.disabled=false;
    boxes.firstElementChild.focus({preventScroll:true});
    const target=places[prize]+(prize===2?-.12:.12);
    if(still) {x=target;faceAt(places[prize]);rest('sniff',2000)}
    else start('hunt',target,.35);
  }
  function openBox(i) {
    if(prize<0)return;
    if(i!==prize) {
      boxes.children[i].disabled=true;
      say('这盒空了。再看看'+(i<prize?'右':'左')+'边的礼物。');
      if(!still)start('hunt',places[prize]+(prize===2?-.12:.12),.38);
      boxes.querySelector('button:not(:disabled)').focus({preventScroll:true});
      return;
    }
    const again=safeStorage.getItem(prefix+scene)==='1';
    safeStorage.setItem(prefix+scene,'1');
    x=places[i];foundAt=clock;
    select('walk');rest('happy',2350);pouch();
    say((again?'又发现了':'找到了')+finds[scene][1]+'！点宝物袋里的它，挂到树上吧。');
    hooks.celebrate();
    $('dog-hunt').focus({preventScroll:true});
  }
  function toggle(on,focus=true) {
    if(on===enabled)return;
    enabled=on;
    $('world').classList.toggle('playing',on);
    $('play-dog').setAttribute('aria-expanded',String(on));
    $('palette').hidden=on;club.hidden=!on;$('branches').inert=on;
    pet.tabIndex=on?-1:0;
    select('walk');marks.length=0;foundAt=foodAt=-5000;
    if(on) {
      pouch();rest('beg',1250);
      if(!still)walk(otherSide());
      $('shelf').scrollTop=0;
      showField();
    } else {
      x=geo.home;rest('idle',1500);
    }
    if(focus)$(on?'dog-walk':'play-dog').focus({preventScroll:true});
    hooks.paint();
  }
  function layout(d) {
    if(!geo)x=d.home;
    geo=d;
    const side=clamp(d.u*.113,42,108);
    for(let i=0;i<3;i++) {
      const style=boxes.children[i].style;
      style.left=d.l+places[i]*d.u+'px';style.top=d.t+d.u*.906+'px';
      style.width=style.height=side+'px';
    }
    pet.style.width=pet.style.height=Math.max(42,d.u*.132)+'px';
    previousX=null;
  }
  function setScene(key) {
    if(key===scene)return;
    scene=key;foundAt=foodAt=-5000;
    if(enabled){pouch();select('walk');rest('beg',1200);showField()}
  }
  function moveDog(dt) {
    if(!job) {
      if(clock<until||drag!==null)return;
      if(mode==='hunt') {rest('sniff',1200);return}
      if(enabled) {rest(mode==='fetch'?'beg':'idle',2900);return}
      // 留给布置和读信足够的安静间隔。
      const routine=['walk','sniff','idle','walk','beg','sleep'];
      const action=routine[nextIdle++%routine.length];
      if(action==='walk')start('roam',clamp(otherSide(),.5-geo.reach,.5+geo.reach),.125);
      else rest(action,action==='sleep'?4200:2100);
      return;
    }
    const {kind,target,speed,from,started}=job;
    const age=clock-started;
    if(kind==='chase'&&age<165) {mood='beg';return}
    const dist=target-x;
    const fast=kind==='chase'||kind==='return'||(kind==='walk'&&Math.abs(dist)>.32);
    mood=kind==='return'?'fetch':fast?'run':'walk';
    const step=dt*(fast?Math.max(speed,.47):speed);
    if(Math.abs(dist)>step) {
      x+=Math.sign(dist)*step;
      const lastMark=marks.at(-1);
      if(!lastMark||Math.abs(lastMark.x-x)>.053) {
        if(marks.length>=9)marks.shift();
        marks.push({x,at:clock,side:face});
      }
      return;
    }
    x=target;
    if(kind==='chase') {
      mood='sniff';
      if(age>=880)start('return',from,.56);
    } else if(kind==='return') {
      rest('happy',1450);caught();
    } else if(kind==='hunt') {
      faceAt(places[prize]);rest('sniff',2100);
    } else rest('sniff',kind==='roam'?1100:900);
  }
  function treats(c,cx,cy,size) {
    const time=clock-foodAt;
    if(time>=1500)return;
    const bite=still ? .1 : Math.min(1,time/1330);
    const tx=cx+face*size*.43,ty=cy+size*(.33-.5*(1-Math.min(1,bite*3))**2);
    bone(c,tx,ty,size*.39*(1-bite));
    c.fillStyle='#ffdc8d';
    for(let i=0;i<6;i++){
      const t=(bite+i/6)%1;
      c.fillRect(tx+Math.cos(i*3.7)*size*.23*t,ty+size*(t*t*.36-.3*t),size*.043,size*.04);
    }
  }
  function leash(c,cx,cy,size) {
    const {u,l,t}=geo;
    const tx=l+(drag===null ? job?.target??x : handleX)*u,ty=t+(drag===null ? .71 : handleY)*u;
    const dx=tx-cx,slack=Math.max(0,.12*u-Math.abs(dx)*.28);
    c.lineCap='round';c.lineJoin='round';
    c.beginPath();c.moveTo(cx,cy);
    c.quadraticCurveTo(cx+dx*.56,(cy+ty)*.5+slack,tx,ty);
    for(const [stroke,ratio] of [['#5a1b26',.046],['#fc7059',.025]]) {
      c.lineWidth=Math.max(1.8,ratio*size);
      c.strokeStyle=stroke;c.stroke();
    }
    c.beginPath();c.ellipse(tx,ty-size*.08,size*.12,size*.085,-.42,0,Math.PI*2);
    c.lineWidth=Math.max(2,size*.035);c.strokeStyle='#ffdb82';c.stroke();
  }
  function draw(c,now,reduced,editing) {
    if(!geo)return;
    const {u,l,t,home,y,reach}=geo;
    const dt=clamp((now-(last??now))/1000,0,.105);
    last=now;
    if(reduced!==still) {
      still=reduced;marks.length=0;
      if(still) {
        const dest=job?.target;
        if(mode==='hunt') {x=dest??x;faceAt(places[prize]);rest('sniff',1000)}
        else {if(!enabled)x=home;rest('idle',1200)}
      }
    }
    if(editing)return;
    if(!still) {clock+=dt*1000;moveDog(dt)}
    const ground=enabled ? .908 : y;
    const px=enabled?x:clamp(x,.5-reach,.5+reach);
    const size=u*(enabled ? .148 : .132);
    const cx=l+px*u,cy=t+ground*u;
    // 点击范围随小狗移动，原地时不重复写样式。
    if(!enabled && cx!==previousX) {
      pet.style.left=cx+'px';pet.style.top=cy+'px';previousX=cx;
    }
    if(pet.dataset.action!==mood)pet.dataset.action=mood;
    c.save();
    for(const m of marks) {
      const fade=1-(clock-m.at)/1150;
      if(fade<=0)continue;
      c.globalAlpha=fade*.62;c.fillStyle=scene==='frost'||scene==='forest'?'#446080':'#ffe3a4';
      const dx=l+m.x*u,dy=cy+size*(.41+.045*Math.sin(m.x*58)),r=Math.max(1.4,u*.004);
      c.fillRect(dx-r,dy-r,2*r,2*r);
      for(const k of [-1,0,1])c.fillRect(dx+m.side*r*1.4,dy+k*r*1.38,r,r);
    }
    c.globalAlpha=1;
    c.fillStyle='#1c132952';c.beginPath();c.ellipse(cx,cy+.425*size,size*.42,size*.074,0,0,Math.PI*2);c.fill();
    if(enabled && mode==='walk' && (drag!==null || job?.kind==='walk'))leash(c,cx,cy,size);
    TreePet.draw(c,cx,cy,size,still?0:clock,mood,face);
    if(job?.kind==='chase') {
      const age=clock-job.started,progress=Math.min(1,age/790);
      const k=progress<.72?progress/.72:(progress-.72)/.28;
      const h=(progress<.72 ? .224 : .052)*4*k*(1-k);
      const bx=l+u*(job.from+(job.target-job.from)*(1-(1-progress)**1.48));
      TreePet.ball(c,bx,cy+size*(.31-.28*(1-progress))-u*h,.24*size,progress*8);
    }
    if(mood==='eat')treats(c,cx,cy,size);
    if(clock-foundAt<2100 && mood==='happy') {
      const k=(clock-foundAt)/2100;
      c.globalAlpha=clamp(4*(1-k),0,1);
      TreeOrnaments.draw(c,finds[scene][0],cx,cy-size*(.91+.32*k),size*.72);
    }
    c.restore();
  }
  function init(callbacks) {
    hooks=callbacks;
    for(const [key,kind] of Object.entries({walk:'scarf',fetch:'ball',feed:'bone',love:'heart',hunt:'gift'})) {
      paintIcon($('dog-'+key).querySelector('canvas'),kind);
    }
    for(const [key,[kind,title]] of Object.entries(finds)) {
      const b=document.createElement('button');b.dataset.place=key;
      b.innerHTML='<canvas width="88" height="88" aria-hidden="true"></canvas>';
      paintIcon(b.firstChild,kind);b.append(title);
      b.onclick=()=>{
        if(b.classList.contains('locked')) {
          if(key===scene){hunt();hooks.paint()}
          else say('去「'+TreeStage.scenes[key]+'」点「一起寻宝」，就能找到'+title+'。');
        } else hooks.hang(kind);
      };
      $('souvenirs').append(b);
    }
    $('play-dog').onclick=()=>toggle(true);
    $('stop-play').onclick=()=>toggle(false);
    $('dog-scene').onclick=hooks.scenes;
    $('dog-walk').onclick=()=>{select('walk');walk(otherSide());hooks.paint()};
    $('dog-fetch').onclick=()=>{toss(otherSide());hooks.paint()};
    $('dog-feed').onclick=()=>{feed();hooks.paint()};
    $('dog-love').onclick=()=>{love();hooks.paint()};
    $('dog-hunt').onclick=()=>{
      if(mode==='hunt'){select('walk');rest('idle',850)}
      else hunt();
      hooks.paint();
    };
    $('dog-finale').onclick=()=>{
      showField();love();hooks.finale();say('五件宝物都找到了，快看天空！');
    };
    pet.onclick=()=>{love();hooks.pet();hooks.paint()};
  }
  function pointerX(e) {
    const box=field.getBoundingClientRect();
    handleX=(clamp(e.clientX-box.left,12,box.width-12)-geo.l)/geo.u;
    handleY=(clamp(e.clientY-box.top,12,box.height-12)-geo.t)/geo.u;
    return clamp(handleX,.115,.885);
  }
  field.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    field.setPointerCapture(e.pointerId);
    drag=e.pointerId;
    if(mode==='walk') {walk(pointerX(e));hooks.paint()}
  };
  field.onpointermove=e=>{
    if(drag===e.pointerId&&mode==='walk'){walk(pointerX(e));if(still)hooks.paint()}
  };
  field.onpointerup=e=>{
    if(drag!==e.pointerId)return;
    drag=null;
    if(mode==='fetch') {toss(pointerX(e));hooks.paint()}
    else if(still)hooks.paint();
  };
  field.onlostpointercapture=e=>{
    if(drag!==e.pointerId)return;
    drag=null;
    if(still)hooks.paint();
  };
  field.onclick=e=>{
    if(e.detail!==0||e.pointerType)return;
    if(mode==='walk')walk(otherSide());else toss(otherSide());
    hooks.paint();
  };
  field.onkeydown=e=>{
    if(!['ArrowRight','ArrowLeft'].includes(e.key))return;
    e.preventDefault();
    const to=e.key==='ArrowRight' ? .83 : .17;
    if(mode==='walk')walk(to);else toss(to);
    hooks.paint();
  };
  document.addEventListener('keydown',e=>{
    if(enabled&&e.key==='Escape'&&!document.querySelector('dialog[open]'))toggle(false);
  });
  for(let i=0;i<3;i++) {
    const b=document.createElement('button');
    b.setAttribute('aria-label','打开'+['左边','中间','右边'][i]+'的礼盒');
    b.innerHTML='<canvas width="90" height="90" aria-hidden="true"></canvas>';
    paintIcon(b.firstChild,'gift');
    b.onclick=()=>{openBox(i);hooks.paint()};
    boxes.append(b);
  }
  window.TreePuppy={init,layout,draw,setScene,close:()=>toggle(false,false),
    call:to=>{walk(clamp(to,.5-geo.reach,.5+geo.reach));hooks.paint()},
    cheer:()=>{if(!enabled)rest('happy',1800)},get playing(){return enabled}};
})();
