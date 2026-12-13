import {RideGame, FINISH_DISTANCE} from './game-core.js';
import {CoastView} from './scene.js';
import {readBest,saveBest} from './storage.js';

const $=id=>document.getElementById(id);
const view=new CoastView($('scene'));
const game=new RideGame({onEvent:handleEvent});
let storage=null;
try { storage=window.localStorage; } catch { /* 浏览器可禁用本地存储。 */ }
const sessionBest={easy:readBest(storage,'easy'),challenge:readBest(storage,'challenge')};
let raf=0,lastFrame=0,hudAt=0,toastUntil=0,contextLost=false;
let audioEnabled=false,audioContext=null,pointerStart=null;
let modalFocus=null;
const canvas=$('scene').querySelector('canvas');
canvas.tabIndex=0;
canvas.setAttribute('aria-label','骑行画面：方向键换道，空格跳跃，P暂停');

function tone(frequency=600,duration=.1) {
  if(!audioEnabled||game.phase!=='playing'||document.hidden) return;
  try {
    audioContext??=new (window.AudioContext||window.webkitAudioContext)();
    audioContext.resume().catch(()=>{});
    const oscillator=audioContext.createOscillator(),gain=audioContext.createGain();
    const now=audioContext.currentTime;
    oscillator.frequency.setValueAtTime(frequency,now);
    oscillator.frequency.exponentialRampToValueAtTime(frequency*.6,now+duration);
    gain.gain.setValueAtTime(.045,now);gain.gain.exponentialRampToValueAtTime(.001,now+duration);
    oscillator.connect(gain);gain.connect(audioContext.destination);
    oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};
    oscillator.start(now);oscillator.stop(now+duration);
  } catch { /* 无音频设备时继续游玩。 */ }
}
function silence(){audioContext?.suspend().catch(()=>{});}
function toast(text){$('toast').textContent=text;$('toast').hidden=false;toastUntil=game.elapsed+2.5;}
function bestSummary(){const b=sessionBest[$('mode').value];$('best-summary').textContent=`个人最佳：${b.score.toLocaleString()} 分`;}
function updateHud(){
  $('distance').textContent=Math.floor(game.distance).toLocaleString();
  $('fish').textContent=game.fish;
  $('hearts').textContent='♥ '.repeat(game.lives)+'♡ '.repeat(3-game.lives);
  $('hearts').setAttribute('aria-label',`${game.lives}颗爱心`);
  $('stage').textContent=game.mode==='easy'?'轻松骑行':`挑战 ${Math.min(8,1+Math.floor(game.distance/300))} 段 · ${game.speed.toFixed(0)} m/s`;
  $('route-label').textContent=game.mode==='easy'?'灯塔终点 · 1.2 km':game.distance>=2100?'最高巡航 · 28 m/s':`下一段 · ${(Math.floor(game.distance/300)+1)*300} m`;
  $('progress').max=game.mode==='easy'?FINISH_DISTANCE:300;
  $('progress').value=game.mode==='easy'?game.distance:game.distance%300;
  $('progress').setAttribute('aria-label',game.mode==='easy'?'灯塔终点进度':'当前挑战路段进度');
}
function stopLoop(){if(raf)cancelAnimationFrame(raf);raf=0;lastFrame=0;}
function schedule(){if(!raf&&game.phase==='playing'&&!document.hidden&&!contextLost)raf=requestAnimationFrame(frame);}
function frame(now){
  raf=0;
  if(game.phase!=='playing'||document.hidden||contextLost)return;
  if(!lastFrame)lastFrame=now;
  const elapsed=(now-lastFrame)/1000;
  if(elapsed<(view.lowCost?1/30:1/60)-.001){schedule();return;}
  const dt=Math.min(elapsed,.05);lastFrame=now;
  game.step(dt);
  view.render(game,dt);
  if(game.elapsed>=hudAt){updateHud();hudAt=game.elapsed+.1;}
  if(game.elapsed>=toastUntil)$('toast').hidden=true;
  schedule();
}
function lockBackground(locked){
  for(const element of document.querySelectorAll('.coast-topbar,.heading,.ride-toolbar,.rules,.footnote,#intro,#hud,#route,#touch-controls,#scene'))element.inert=locked;
}
function closeModal(){
  $('modal').hidden=true;lockBackground(false);
  if(modalFocus?.isConnected&&!modalFocus.disabled)modalFocus.focus({preventScroll:true});
  else canvas.focus({preventScroll:true});
}
function modalCopy(kind){
  const paused=kind==='pause';
  $('modal-title').textContent=paused?UIcopy.text('骑行已暂停', '海风等你一会儿。'):kind==='win'?UIcopy.text('到达终点', '把好心情带回家。'):UIcopy.text('本局结束', '歇一歇，再出发。');
  $('modal-description').textContent=paused?'骑行已暂停，继续时从原处出发。':kind==='win'?'灯塔到了，你完成了 1.2 km 海岸骑行！':UIcopy.text('爱心已用完，可以重试或更换路线。', '这趟海岸旅行结束了，下次再多骑一点。');
  $('continue').textContent=paused?'继续骑行':'再骑一趟';
}
function showModal(kind){
  modalFocus=document.activeElement;$('modal').hidden=false;lockBackground(true);
  $('modal').dataset.kind=kind;
  modalCopy(kind);
  const paused=kind==='pause';
  $('restart').hidden=!paused;$('choose-mode').hidden=paused;
  $('result').hidden=paused;$('best-result').hidden=paused;
  if(!paused){
    const saved=saveBest(storage,game.mode,game);
    if(saved.score>sessionBest[game.mode].score)sessionBest[game.mode]=saved;
    const score=Math.floor(game.distance)+game.fish*10;
    $('result').textContent=`${Math.floor(game.distance)} m · ${game.fish} 条鱼 · ${score} 分`;
    $('best-result').textContent=`${game.mode==='easy'?'轻松':'挑战'}个人最佳：${sessionBest[game.mode].score} 分`;
    try { window.Arcade?.recordBest({value:score,label:`${score} 分 · ${Math.floor(game.distance)} m`,mode:game.mode,higherIsBetter:true}); } catch { /* 公共纪录不可用不阻断游戏。 */ }
    bestSummary();
  }
  $('continue').focus({preventScroll:true});
}
function handleEvent(event){
  if(event.type==='start'){
    closeModal();$('intro').hidden=true;
    for(const id of ['hud','route','touch-controls'])$(id).hidden=false;
    $('mode').disabled=true;$('pause').disabled=false;$('restart-top').disabled=false;
    hudAt=0;toast('跟着普通小鱼走 · 路锥能跳，高木箱要换道');updateHud();
  }else if(event.type==='fish')tone(880,.09);
  else if(event.type==='hit'){tone(150,.2);toast(`注意路障，还有 ${game.lives} 颗爱心`);}
  else if(event.type==='pause'){stopLoop();silence();$('toast').hidden=true;showModal('pause');}
  else if(event.type==='resume'){closeModal();lastFrame=0;schedule();}
  else if(event.type==='win'||event.type==='over'){stopLoop();silence();$('toast').hidden=true;updateHud();showModal(event.type);}
}
function startRide(){
  if(contextLost||document.hidden)return;
  stopLoop();silence();view.reset();game.start($('mode').value);view.render(game,0);
  canvas.focus({preventScroll:true});tone(450,.14);schedule();
}
function resume(){if(!contextLost&&!document.hidden)game.resume();}
function jump(){if(game.jump())tone(350,.12);}
$('start').addEventListener('click',startRide);
$('restart-top').addEventListener('click',startRide);
$('restart').addEventListener('click',startRide);
$('continue').addEventListener('click',()=>game.phase==='paused'?resume():startRide());
$('pause').addEventListener('click',()=>game.pause());
$('sound').addEventListener('click',()=>{
  audioEnabled=!audioEnabled;$('sound').textContent=`音效：${audioEnabled?'开':'关'}`;
  $('sound').setAttribute('aria-pressed',String(audioEnabled));if(audioEnabled)tone();else silence();
});
function updateRoute(){
  bestSummary();$('mode-description').textContent=$('mode').value==='easy'?UIcopy.text('沿海岸骑行 1,200 米到达终点。', '到达 1,200 米的灯塔，享受一趟轻松骑行。'):UIcopy.text('每 300 米提速一次，爱心用完时结束。', '一路向前，每 300 米温和提速，直到爱心用完。');
}
$('mode').addEventListener('change',updateRoute);
$('choose-mode').addEventListener('click',()=>{
  closeModal();game.prepare();view.reset();view.render(game,0);
  $('intro').hidden=false;for(const id of ['hud','route','touch-controls'])$(id).hidden=true;
  $('mode').disabled=false;$('pause').disabled=true;$('restart-top').disabled=true;$('mode').focus();
});
for(const [id,action] of [['left',()=>game.move(-1)],['right',()=>game.move(1)],['jump',jump]]){
  $(id).addEventListener('pointerdown',event=>{event.preventDefault();action();canvas.focus({preventScroll:true});});
  // 键盘与辅助技术产生的 click 没有对应 pointerdown。
  $(id).addEventListener('click',event=>{if(event.detail===0)action();});
}
document.addEventListener('keydown',event=>{
  if(event.altKey||event.ctrlKey||event.metaKey)return;
  const key=event.key.toLowerCase();
  if(!$('modal').hidden&&key==='tab'){
    const buttons=[...$('modal').querySelectorAll('button:not([hidden]):not(:disabled)')];
    const first=buttons[0],last=buttons.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    return;
  }
  if(event.target.closest?.('select,input,textarea')||key===' '&&event.target.closest?.('button,a'))return;
  if(['arrowleft','arrowright','arrowup',' ','a','d','w','p','escape'].includes(key)&&['playing','paused'].includes(game.phase))event.preventDefault();
  if(event.repeat)return;
  if(key==='p'||key==='escape'){if(game.phase==='playing')game.pause();else if(game.phase==='paused')resume();return;}
  if(game.phase!=='playing')return;
  if(key==='arrowleft'||key==='a')game.move(-1);
  if(key==='arrowright'||key==='d')game.move(1);
  if(key==='arrowup'||key==='w'||key===' ')jump();
});
canvas.addEventListener('pointerdown',event=>{
  if(!event.isPrimary)return;
  pointerStart={id:event.pointerId,x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointerup',event=>{
  if(!pointerStart||pointerStart.id!==event.pointerId)return;
  const dx=event.clientX-pointerStart.x,dy=event.clientY-pointerStart.y;pointerStart=null;
  if(Math.abs(dx)>25&&Math.abs(dx)>Math.abs(dy))game.move(Math.sign(dx));else if(dy< -25)jump();
});
canvas.addEventListener('pointercancel',()=>pointerStart=null);
function autoPause(){pointerStart=null;game.pause();stopLoop();silence();}
document.addEventListener('visibilitychange',()=>{if(document.hidden)autoPause();});
window.addEventListener('blur',autoPause);
window.addEventListener('pagehide',autoPause);
window.addEventListener('resize',()=>{view.resize();if(!contextLost)view.render(game,0);});
canvas.addEventListener('webglcontextlost',event=>{
  event.preventDefault();contextLost=true;autoPause();
  if($('modal').hidden)showModal('pause');
  $('modal-description').textContent='三维画面暂时不可用，请等待恢复；也可以刷新页面重新开始。';
  for(const id of ['continue','restart','choose-mode'])$(id).disabled=true;
});
canvas.addEventListener('webglcontextrestored',()=>{
  contextLost=false;view.resize();view.render(game,0);
  for(const id of ['continue','restart','choose-mode'])$(id).disabled=false;
  if(game.phase==='ready')closeModal();
  else $('modal-description').textContent='三维画面已恢复，点击继续即可接着骑行。';
});
function updateCopy(){
  updateRoute();
  if(!$('modal').hidden) modalCopy($('modal').dataset.kind);
  $('start').textContent=UIcopy.text('开始骑行', '出发，去吹海风 ↗');
}
document.addEventListener('copy-changed',updateCopy);
updateCopy();view.render(game,0);$('start').disabled=false;
Object.defineProperty(window,'pelicanDiagnostics',{value:()=>({phase:game.phase,mode:game.mode,distance:game.distance,fish:game.fish,lives:game.lives,lane:game.laneIndex,x:game.x,y:game.y,speed:game.speed,entities:game.entities.map(e=>({id:e.id,kind:e.kind,lane:e.lane,z:e.z,risk:e.risk})),rafPending:Boolean(raf),...view.diagnostics()})});
