/* 心愿树主界面。草稿只存本机；收到短链接时，所有读取与操作均以服务器为准。 */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const S=TreeStage, sheet=$('sheet'), content=$('contents');
  const DRAFT='ltto.wish-tree.v1', STILL='ltto.tree.still';
  const HOME='/games/tree/index.html', DRAFT_URL=HOME+'?draft=1';
  const manageDisplay=new URLSearchParams(location.search).get('showcase')==='1';
  const validCode=value=>typeof value==='string'&&/^[\w-]{12}$/.test(value);
  const code=location.pathname.match(/^\/t\/([\w-]+)\/?$/)?.[1];
  const fresh=()=>({name:'心愿圣诞树',invitation:'',scene:'forest',seed:1,items:[],accepting:true,owner:true});
  const safeScene=id=>Object.hasOwn(S.scenes,id)?id:'forest';
  const isSmall=()=>getComputedStyle($('world')).display==='flex';
  const draftKey=()=>DRAFT+'.'+(currentUser?.user_id ?? 'guest');
  const id=()=>crypto.getRandomValues(new Uint32Array(3)).join('');
  const iconPaths={
    person:'M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21v-1a8 6 0 0 1 16 0v1',
    paw:'M12 11C8 11 3 17 5 20C7 23 9 20 12 20S17 23 19 20C21 17 16 11 12 11ZM6 10a2 2.6 -25 1 0-4 1a2 2.6 -25 1 0 4-1M11 6a2 3 0 1 0-4 0a2 3 0 1 0 4 0M17 6a2 3 0 1 0-4 0a2 3 0 1 0 4 0M22 11a2 2.6 25 1 0-4-1a2 2.6 25 1 0 4 1',
    next:'M4 12h16m-7-7 7 7-7 7',
    back:'M20 12H4m7-7-7 7 7 7',
    note:'M9 18V6l11-3v13M9 9l11-3 M9 18a3.5 2.8 0 1 1-7 0 3.5 2.8 0 1 1 7 0 M20 16a3.5 2.8 0 1 1-7 0 3.5 2.8 0 1 1 7 0',
    camera:'M3 7h4l2-3h6l2 3h4a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
    menu:'M3 6h18M3 12h18M3 18h18',
    land:'M2 19 9 7l5 8 3-5 5 9ZM6 13l3 1 2-2m8-7a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
    chevron:'m6 15 6-6 6 6',down:'m6 9 6 6 6-6',left:'m15 6-6 6 6 6',right:'m9 6 6 6-6 6',
    plus:'M12 4v16M4 12h16',close:'M5 5l14 14m0-14L5 19',
    mail:'M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm0 1 9 7 9-7',
    share:'M12 15V2M7 7l5-5 5 5 M6 10H3v11h18V10h-3',
    spark:'m10 5 1 4a5 5 0 0 0 4 4l4 1-4 1a5 5 0 0 0-4 4l-1 4-1-4a5 5 0 0 0-4-4l-4-1 4-1a5 5 0 0 0 4-4Zm8-4v8m-4-4h8M4 2v4M2 4h4',
    photo:'M3 8v12a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V10M3 8V4a1 1 0 0 1 1-1h9M3 18l6-6 4 4 3-3 5 5M19 1v6m-3-3h6M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0'
  };
  for(const node of document.querySelectorAll('[data-i]'))node.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8"><path d="'+iconPaths[node.dataset.i]+'"/></svg>';
  for(const node of document.querySelectorAll('.holly'))node.innerHTML='<svg viewBox="0 0 46 36" aria-hidden="true"><path fill="currentColor" d="M35 23Q13 26 3 9Q14 13 17 9Q21 16 25 13Q27 20 35 23M32 20Q21 11 26 2Q29 8 33 6Q31 11 36 13ZM30 24Q17 21 8 32Q14 29 17 33Q19 28 23 30Q25 25 30 24"/><g fill="#c3412f"><circle cx="34" cy="24" r="4.5"/><circle cx="40" cy="19" r="3.6"/><circle cx="40" cy="28" r="3.4"/></g></svg>';

  let tree=fresh(), active=null, deadline, timer, offset=0, busy=false, page=0, unload, version=0, tempScene, lastRead=0;
  let draftSlot, savedDraft=null, unavailable=false, session=0, storageWarning=false;
  let guestDraft=null, displayOwner=null;
  // 修改许可只在当前页面有效。分享、离开页面、账号切换后，再次编辑须明确选择原树。
  let editingCode=null;
  const START_EDIT='ltto.tree.start-edit';
  const categories=[...new Set(TreeOrnaments.items.map(i=>i.category))];
  const now=()=>Date.now()+offset;
  const fmt=t=>new Date(t).toLocaleString('zh-CN',{year:'numeric',month:'long',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
  const api=async(path='',method='GET',body)=>{
    const who=session;
    if(method!=='GET')version++;
    const result=await requestJson('/api/v1/trees'+path,{method,headers:getAuthHeaders(),cache:'no-store',body:JSON.stringify(body)});
    if(who!==session)throw Error('登录账号已切换，请刷新后确认操作结果。');
    return result.data;
  };
  const path=()=>'/'+tree.code;
  const needsLogin=()=>!tree.owner&&tree.accepting&&tree.members_only&&!tree.authenticated;
  const allowed=()=>tree.owner||tree.accepting&&!needsLogin();
  const contribution=target=>!target.accepting?'暂停收件':target.members_only?'有昵称可送':'人人可送';
  const visitor=()=>tree.code&&!tree.owner;
  // 云端权限由服务端按树主账号判定。本机草稿没有树码，使用博客配置决定是否显示建树入口。
  const canDisplay=()=>tree.code?tree.owner&&tree.can_feature:
    isOwner()||(displayOwner!==null&&displayOwner===currentUser?.user_id);

  function identity() {
    const who=$('identity');
    let label,action;
    if(!tree.code) {
      label=isLoggedIn()?'我的草稿 · 仅存本机':'游客体验 · 仅存本机';
      action=isLoggedIn()?'查看我的圣诞树':'取昵称或找回我的圣诞树';
    } else if(tree.owner) {
      label=(tree.primary?'我的主树':'我的树')+' · '+(tree.featured?'站内展示':contribution(tree));
      action='管理我的圣诞树';
    } else {
      label=(tree.featured?'博主的树':'朋友的树')+' · '+contribution(tree);
      action='查看访问权限';
    }
    who.querySelector('span').textContent=label;
    who.title=action;who.setAttribute('aria-label',label+'，'+action);
    $('new-tree').hidden=!(tree.code&&tree.owner);
    $('shelf-title').textContent=visitor()?(tree.accepting?'挑一份祝福':'欣赏这棵树'):'我的小挂件';
    $('share').lastChild.textContent=!tree.code?(isLoggedIn()?'创建云端树':'取昵称分享'):
      tree.owner?'分享这棵树':!tree.accepting?'我的圣诞树':needsLogin()?'取昵称送祝福':'送一份祝福';
    const host=$('host-tree');
    host.hidden=false;
    host.dataset.role=canDisplay()?'manage':tree.featured?'return':'visit';
    host.querySelector('span').textContent=canDisplay()?(tree.featured?'管理个人空间展示':'展示到个人空间'):
      tree.featured?(isLoggedIn()?'回到我的树':'回到体验树'):'去看博主的树';
  }

  function notice(text) {
    clearTimeout(timer);
    $('notice').textContent=text;$('notice').hidden=false;
    timer=setTimeout(()=>$('notice').hidden=true,2900);
  }
  function error(e) {
    const msg=e.message==='Failed to fetch'?'网络连接失败，请稍后再试。':e.message||String(e);
    if(!sheet.open)return notice(msg);
    $('feedback').textContent=msg;$('feedback').hidden=false;
    $('feedback').scrollIntoView({block:'nearest'});
  }
  async function guard(fn,control) {
    if(busy)return;
    busy=true;
    if(control)control.disabled=true;
    $('feedback').hidden=true;
    try { await fn() } catch(e) { error(e) }
    finally { busy=false; if(control)control.disabled=false }
  }
  function clean() {
    clearInterval(deadline);
    if(unload){unload();unload=null}
    $('feedback').hidden=true;
    content.replaceChildren();
  }
  function close() {
    if(unavailable){location.replace('/games/tree/index.html');return}
    sheet.close(); clean();
  }
  function dialog(title,html='') {
    clean();
    $('modal-title').textContent=title;
    content.innerHTML=html;
    if(!sheet.open)sheet.showModal();
    sheet.scrollTop=0;
  }
  function button(text,fn,cls='outline') {
    const b=document.createElement('button');b.type='button';b.textContent=text;b.className=cls;b.onclick=fn;return b;
  }
  function note(text) {
    const p=document.createElement('p');p.textContent=text;p.className='note';content.append(p);return p;
  }
  function submit(form,fn) {
    form.onsubmit=e=>{e.preventDefault();guard(fn,form.querySelector('button[type=submit]'))};
  }
  function sourceCard() {
    const box=document.createElement('div'), sub=document.createElement('small');
    box.className='tree-source';box.textContent=tree.name;
    sub.textContent=tree.items.length+' 个挂件 · 链接尾号 '+tree.code.slice(-4);
    box.append(sub);
    return box;
  }
  function newTree() {
    if(!tree.code||!tree.owner)return;
    editingCode=null;
    dialog('给另一位朋友做新树',
      '<form class="form" id="new-tree-form">'+
      '<label>新树的名字<input id="new-tree-name" maxlength="32" required placeholder="比如，送给小雪的树"></label>'+
      '<label>邀请语（选填）<textarea id="new-intro" maxlength="120" placeholder="想对这位朋友说什么？"></textarea></label>'+
      '<label class="check"><input type="checkbox" id="same-scene" checked>沿用当前场景和自动装饰</label>'+
      '<label class="check"><input type="checkbox" id="new-accept" checked>允许朋友添加挂件</label>'+
      '<label class="check"><input type="checkbox" id="new-members">朋友需先取昵称或登录</label>'+
      '<button type="submit" class="primary">创建新树，开始装饰</button></form>');
    const form=$('new-tree-form');
    const hint=note('新树有独立链接。原树和原链接不变，挂件、照片和心愿都留在原树。');
    hint.className='tree-access-note';form.before(hint);
    $('new-accept').checked=tree.accepting;
    $('new-members').checked=tree.members_only;
    $('new-accept').onchange=()=>$('new-members').disabled=!$('new-accept').checked;
    $('new-accept').onchange();
    submit(form,async()=>{
      const name=$('new-tree-name').value.trim();
      if(!name)throw Error('请给新树起一个名字。');
      // 只沿用两个外观参数。旧树的图片地址、信件、账号偏好都不能随新链接传递。
      const {scene,seed}=$('same-scene').checked?tree:fresh();
      const result=await api('','POST',{name,invitation:$('new-intro').value.trim(),scene,seed,
        accepting:$('new-accept').checked,members_only:$('new-members').checked,items:[]});
      // 手机跳转可能很慢。先移除已提交的表单，连点或返回时都只会打开刚建好的树。
      dialog('新树已创建');
      const link=document.createElement('a');
      link.href=result.path;link.className='primary';link.textContent='去装饰新树';
      content.append(link);
      try {sessionStorage.setItem(START_EDIT,result.code)} catch { /* 无会话存储时仍会询问一次。 */ }
      location.assign(result.path);
    });
  }
  function editCurrent(next) {
    if(!tree.code||!tree.owner||editingCode===tree.code)return next();
    dialog('这次要装饰哪棵树？');
    content.append(sourceCard());
    note('继续修改会同步到原链接。想送给另一位朋友，可以单独做一棵，原树会保留。');
    content.append(button('给另一位朋友做新树',newTree,'primary'),button('继续修改这棵树',()=>{
      editingCode=tree.code;close();next();
    }));
  }
  // 切到微信再返回时，上次的表单可能还开着。独立的确认框保留未提交的文字和照片。
  async function writeTree(suffix,method,body) {
    if(tree.owner&&editingCode!==tree.code) {
      const who=session, resume=$('resume-edit'), card=sourceCard();
      resume.returnValue='cancel';
      $('resume-title').after(card);
      await new Promise(resolve=>{
        resume.addEventListener('close',resolve,{once:true});
        resume.showModal();
      });
      card.remove();
      if(who!==session||!tree.owner||tree.code!==code)throw Error('账号已切换，未保存修改。');
      if(resume.returnValue!=='continue')throw Error('未提交，仍可继续编辑。');
      editingCode=tree.code;
    }
    return api(path()+suffix,method,body);
  }
  $('new-tree').onclick=newTree;
  $('close').onclick=()=>{if(!busy)close()};
  sheet.oncancel=e=>{e.preventDefault();if(!busy)close()};
  sheet.onclick=e=>{if(e.target!==sheet||busy)return;const r=sheet.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close()};
  function applyStill() {
    document.documentElement.toggleAttribute('data-still',safeStorage.getItem(STILL)==='1');
    S.resume();
  }

  function render(animate=false) {
    $('title').textContent=tree.name;
    $('title').classList.toggle('long',tree.name.length>6);
    document.title=tree.name+' · Ltto 休闲实验室';
    $('invitation').textContent=tree.invitation;
    $('invitation').hidden=!tree.invitation;
    $('amount').textContent=tree.items.length;
    $('scene').querySelector('span').textContent=S.scenes[tempScene||safeScene(tree.scene)];
    $('automatic').hidden=!tree.owner;
    $('custom').disabled=!allowed()&&!needsLogin();
    identity();
    S.show({...tree,scene:tempScene||tree.scene},o=>{
      if(active||busy)return;
      TreeMusic.chime();
      if(o.auto)choose(o.kind,null,o);else read(o);
    },animate);
  }
  function persist() {
    if(tree.code||code)return true;
    try {
      if(localStorage.getItem(draftSlot)!==savedDraft) {
        storageWarning=true;
        notice('另一个页面已改动草稿。这里的改动仅留在当前页面，可以单独分享。');
        return false;
      }
      const next=JSON.stringify(tree);
      localStorage.setItem(draftSlot,next);
      savedDraft=next;storageWarning=false;return true;
    } catch {
      storageWarning=true;
      notice('本机无法保存，这次更改只能保留到关闭页面。');return false;
    }
  }
  // 只清除当前页面读到或保存过的版本，保留其他标签页刚写入的心愿。
  function clearSaved(key,snapshot) {
    if(snapshot!==null && safeStorage.getItem(key)===snapshot)safeStorage.removeItem(key);
  }
  function draft() {
    try {
      savedDraft=localStorage.getItem(draftSlot);
      const data=JSON.parse(savedDraft);
      if(!data||data.code||!Array.isArray(data.items))return;
      tree={...fresh(),...data,owner:true};
    }catch { /* 无本地存档。 */ }
  }
  function receive(data) {
    if(data.authenticated===false&&isLoggedIn()) {
      // 服务端已拒绝旧会话；若另一标签页刚完成登录，保留新会话。
      const old=currentUser.token;
      loadUserSession();
      if(isLoggedIn()&&currentUser.token!==old){location.reload();return}
      clearUserSession();draftSlot=draftKey();
      notice('登录已失效，当前以游客身份访问。');
    }
    unavailable=false;$('world').inert=false;
    if(data.owner)tempScene=null;
    const old=tree;
    tree=data;offset=data.now-Date.now();lastRead=Date.now();
    if(old.code===data.code && data.items.some(i=>!old.items.some(o=>o.id===i.id)))S.happy();
    render();
  }
  async function reloadTree() {
    if(!code)return;
    const epoch=++version, token=currentUser?.token;
    const data=await api('/'+code);
    // 同一身份升级后，旧凭据发出的请求可能只查到公开信息，不能因此登出新会话。
    if(epoch===version&&token!==currentUser?.token&&data.authenticated===false)return reloadTree();
    if(epoch===version)receive(data);
  }
  async function change(fields) {
    if(!tree.owner)return;
    if(tree.code)receive(await writeTree('','PATCH',fields));
    else {Object.assign(tree,fields);persist();render()}
  }
  function pick(item) {
    const b=button('',()=>{TreeMusic.chime();choose(item.id)},'pick');
    b.append(S.icon({kind:item.id},item.rect?260:120));
    b.setAttribute('aria-label',item.name);b.title=item.name;
    if(item.rect)b.append(item.name);
    return b;
  }
  function catalog(i) {
    page=(i+categories.length)%categories.length;
    $('category').querySelector('span').textContent=categories[page];
    $('catalog').replaceChildren(...TreeOrnaments.items.filter(o=>o.category===categories[page]).map(pick));
    $('dots').replaceChildren(...categories.map((x,n)=>{
      const b=button('',()=>catalog(n),'');b.title=x;
      b.setAttribute('aria-label',x);b.setAttribute('aria-pressed',String(n===page));return b;
    }));
  }
  $('category').onclick=()=>{
    dialog('挑一盒装饰','<div class="group" id="groups"></div>');
    categories.forEach((name,i)=>{
      const b=button(name,()=>{catalog(i);close()},'entry');
      b.prepend(S.icon({kind:TreeOrnaments.items.filter(o=>o.category===name)[0].id}));
      b.setAttribute('aria-pressed',String(i===page));$('groups').append(b);
    });
    $('groups').style.gridTemplateColumns='1fr';
  };
  $('prev').onclick=()=>catalog(page-1);
  $('next').onclick=()=>catalog(page+1);
  let touch;
  $('catalog').addEventListener('touchstart',e=>{touch=e.touches[0]},{passive:true});
  $('catalog').addEventListener('touchend',e=>{
    const end=e.changedTouches[0];
    if(touch&&Math.abs(end.clientX-touch.clientX)>55&&Math.abs(end.clientY-touch.clientY)<45)catalog(page+(end.clientX<touch.clientX?1:-1));
    touch=null;
  },{passive:true});
  $('favorites').replaceChildren(...S.special.map(pick));
  catalog(0);
  function workshop(onSave,enclosed=false) {
    const who=session;
    TreeWorkshop.open({enclosed,onSave:data=>{if(session===who)onSave(data)}});
  }
  function custom() {
    if(needsLogin())return auth(()=>{close();if(allowed())custom()});
    editCurrent(()=>workshop(data=>place('custom',data,null)));
  }
  $('custom').onclick=custom;

  function choose(kind,image=null,source=null) {
    if(needsLogin())return auth(()=>{close();choose(kind,image,source)});
    editCurrent(()=>place(kind,image,source));
  }
  function place(kind,image,source) {
    if(!allowed())return notice('树主暂时关闭了新挂件。');
    if(tree.items.length>=80&&!source?.id)return notice('这棵树已经挂满了。');
    TreePuppy.close();
    if(sheet.open)close();
    const scale=S.special.some(o=>o.id===kind)||image?1.55:1;
    active=source?.id?{...source}:{kind,image,x:.5,y:.47,scale,rotation:0};
    if(source?.auto)Object.assign(active,{x:source.x,y:source.y,rotation:source.rotation,scale:Math.max(.6,source.scale)});
    if(!source)S.position(active,tree.items);
    document.body.classList.add('placing');
    $('palette').hidden=true;$('editor').hidden=false;
    $('write').hidden=!!active.id;
    $('hang').textContent=active.id?'保存位置':image&&tree.code?'公开挂上':'直接挂上';
    $('scale').value=active.scale;$('angle').value=active.rotation;
    $('chosen').replaceChildren(S.icon(active,275));
    $('chosen-name').textContent=S.label(active);
    $('editor').querySelector('.sub').textContent=image?'挂件图片对来访者可见，私密照片请放进信里。':'在树上点一下，或拖动挂件选位置。';
    S.edit(active,()=>$('hang').click());render();adjust();
    $('shelf').scrollTop=0;
    if(isSmall()) window.scrollTo(0,0);
  }
  function adjust() {
    active.scale=+$('scale').value;active.rotation=+$('angle').value;
    $('scaletext').textContent=Math.round(active.scale*100)+'%';$('angletext').textContent=active.rotation+'°';
    S.bound(active,active.x,active.y);
    S.moveGhost();
    $('chosen').style.transform='rotate('+active.rotation+'deg)';
  }
  $('scale').oninput=$('angle').oninput=adjust;
  function finish() {
    active=null;S.edit(null);document.body.classList.remove('placing');
    $('palette').hidden=false;$('editor').hidden=true;
    render();
  }
  $('cancel').onclick=()=>{if(!busy)finish()};
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&active&&!document.querySelector('dialog[open]')&&!busy)finish();
  });
  // 撤回凭证只保留在发送时的浏览器和身份下，绝不随树、收藏或分享链接发送。
  const undoKey=o=>'ltto.tree.undo.'+(currentUser?.user_id??'guest')+'.'+tree.code+'.'+o.id;
  async function put(extra={}) {
    const {id:existing,x,y,scale,rotation,kind,image}=active;
    const pos={x,y,scale,rotation};
    const data={...pos,kind,image,nickname:'朋友',...extra};
    if(existing) {
      const changed=tree.code ? await writeTree('/items/'+existing,'PATCH',pos) : {...active};
      tree.items=tree.items.map(item=>item.id===existing?changed:item);
    } else {
      const {undo_token,...item}=tree.code ? await writeTree('/items','POST',data) : {...data,id:id(),created_at:now()};
      if(undo_token)safeStorage.setItem(undoKey(item),undo_token);
      if(!tree.items.some(o=>o.id===item.id))tree.items.push(item);
    }
    if(sheet.open)close();
    finish();S.happy();TreeMusic.chime();
    if(persist())notice(existing?'挂件已挪好':visitor()?'送到了！可在本机心愿簿中撤回。':tree.code?'挂上去了！':'挂上去了，已留在本机。');
  }
  $('hang').onclick=()=>guard(()=>put(),$('hang'));
  $('write').onclick=compose;
  function compose() {
    dialog('写下心愿','<form id="letter" class="form">'+
      '<label>想说的话<textarea id="message" maxlength="500" placeholder="祝你圣诞快乐！"></textarea></label>'+
      '<button type="button" class="outline small" id="attach">＋ 在信里放一张照片</button><div id="insert" hidden></div>'+
      '<label>署名<input id="author" maxlength="24" placeholder="你的昵称"></label>'+
      '<div class="checkline"><label class="check"><input id="anonymous" type="checkbox">匿名</label><label class="check"><input id="private" type="checkbox" '+(!tree.owner?'checked':'')+'>只给树主看</label></div>'+
      '<label class="check"><input id="timed" type="checkbox">定时拆信</label>'+
      '<div class="fold" id="when" hidden><label>拆信时间（本地时间）<input type="datetime-local" id="date"></label><div class="group"><button class="outline small" id="christmas" type="button">圣诞节零点</button><button class="outline small" id="nextyear" type="button">明年圣诞节</button></div></div>'+
      '<label class="check"><input id="quiz" type="checkbox">答对问题才能拆开</label>'+
      '<div class="fold" id="puzzle" hidden><label>题型<select id="type"><option value="text">文字题</option><option value="choice">选择题</option><option value="key">暗号</option></select></label>'+
      '<label>问题<input id="question" maxlength="120" placeholder="我们第一次见面在哪儿？"></label>'+
      '<div id="options" hidden><label>备选项，每行一个<textarea id="answers" placeholder="抹茶&#10;芒果" maxlength="365"></textarea></label></div>'+
      '<label>正确答案<input id="answer" maxlength="100" autocomplete="off" placeholder="填写正确答案"></label>'+
      '<label>提示（可选）<input id="clue" maxlength="100"></label></div>'+
      '<p class="note" id="privacy-note"></p>'+
      '<button type="submit" class="primary">挂上心愿</button></form>');
    $('author').value=currentUser?.username||'';
    $('private').onchange=()=>{$('privacy-note').textContent='挂件外观对来访者可见。'+
      ($('private').checked?'只有树主能看到署名、信件和信内照片。':'所有来访者都能看到署名，解锁后可读信、看信内照片。')};
    $('private').onchange();
    $('anonymous').onchange=()=>$('author').disabled=$('anonymous').checked;
    function holiday(year) {
      $('date').value=year+'-12-25T00:00';
    }
    const year=new Date(now()).getFullYear();
    $('christmas').onclick=()=>holiday(year+Number(new Date(year,11,25).getTime()<=now()));
    $('nextyear').onclick=()=>holiday(year+1);
    $('christmas').click();
    $('timed').onchange=()=>$('when').hidden=!$('timed').checked;
    $('quiz').onchange=()=>$('puzzle').hidden=!$('quiz').checked;
    $('type').onchange=()=>{
      $('options').hidden=$('type').value!=='choice';
      $('answer').placeholder=$('options').hidden?'填写正确答案':'输入其中一个选项的完整文字';
      $('question').placeholder=$('type').value==='key'?'输入我们的小暗号':'我们第一次见面在哪儿？';
      if($('type').value==='key'&&!$('question').value)$('question').value='请输入我们的小暗号';
    };
    let gift=null;
    $('attach').onclick=()=>workshop(src=>{
      gift=src;
      const img=new Image();img.src=src;img.width=81;img.alt='信内的照片';
      $('insert').replaceChildren(img,button('去掉照片',()=>{gift=null;$('insert').hidden=true;$('attach').hidden=false},'plain'));
      $('insert').className='row';$('insert').hidden=false;$('attach').hidden=true;
    },true);
    submit($('letter'),async()=>{
      const message=$('message').value.trim(), anonymous=$('anonymous').checked;
      if(!message&&!gift)throw Error('请写一句话或放一张照片。');
      const d={message,gift,anonymous,nickname:anonymous?'匿名':$('author').value.trim()||'朋友',private:$('private').checked};
      if($('timed').checked) {
        d.unlock_at=new Date($('date').value).getTime();
        if(!d.unlock_at||d.unlock_at<=now())throw Error('请选择未来的时间。');
      }
      if($('quiz').checked) {
        d.question=$('question').value.trim();d.answer=$('answer').value.trim();d.hint=$('clue').value.trim();
        if(!d.question||!d.answer)throw Error('请填写问题和答案。');
        if($('type').value==='choice') {
          d.choices=$('answers').value.split(/\n/).map(s=>s.trim()).filter(Boolean);
          if(d.choices.length<2||d.choices.length>6||d.choices.some(s=>s.length>60)||new Set(d.choices.map(s=>s.toLowerCase())).size!==d.choices.length)throw Error('请写 2 到 6 个不同的选项，每个最多 60 字。');
          if(!d.choices.includes(d.answer))throw Error('答案需要和一个选项完全相同。');
        }
      }
      await put(d);
    });
  }

  function lockStatus(o) {
    if(o.private&&!tree.owner)return '仅树主可见';
    if(o.unlock_at>now())return fmt(o.unlock_at)+' 拆信';
    if(o.has_question||o.question)return '猜对再拆';
    if(o.message||o.has_message||o.has_gift||o.gift)return '点开看看';
    return '装饰挂件';
  }
  function inbox() {
    dialog('心愿簿');
    if(tree.code)content.append(button('刷新心愿',e=>guard(async()=>{await reloadTree();inbox()},e.currentTarget)));
    if(!tree.items.length)note('还没有心愿。选一枚挂件写上祝福，或邀请朋友来装饰。自动装饰不会占用心愿的位置。');
    for(const o of [...tree.items].reverse()) {
      const b=button('',()=>read(o),'entry');
      b.append(S.icon(o));
      const text=document.createElement('span');
      text.textContent=(visitor()&&safeStorage.getItem(undoKey(o))?'我送的 · ':'')+(o.nickname||'朋友')+' · '+S.label(o);
      const sub=document.createElement('small');
      sub.textContent=lockStatus(o);
      text.append(sub);b.append(text);content.append(b);
    }
  }
  function controls(o) {
    if(tree.owner) {
      const actions=document.createElement('div');actions.className='group';
      actions.append(button('调整位置',()=>choose(o.kind,o.image,o)),button('取下挂件',()=>editCurrent(()=>{
        dialog('取下这枚挂件？');note('里面的心愿和照片也会一起删除。');
        content.append(button('确认取下',e=>guard(async()=>{
          if(tree.code)await writeTree('/items/'+o.id,'DELETE');
          tree.items=tree.items.filter(i=>i.id!==o.id);
          close();persist();render();
        },e.currentTarget),'outline danger'),button('留下它',()=>read(o),'plain'));
      }),'outline danger'));
      content.append(actions);
    } else if(safeStorage.getItem(undoKey(o))) {
      content.append(button('撤回我的挂件',()=>{
        dialog('撤回这枚挂件？');
        note('这会同时删除挂件、心愿和信内照片。');
        content.append(button('确认撤回',e=>guard(async()=>{
          const key=undoKey(o);
          await api(path()+'/items/'+o.id+'/withdraw','POST',{token:safeStorage.getItem(key)});
          safeStorage.removeItem(key);
          tree.items=tree.items.filter(i=>i.id!==o.id);
          close();render();notice('已撤回。');
        },e.currentTarget),'outline danger'),button('保留',()=>read(o),'plain'));
      },'outline danger'));
    }
    content.append(button('查看心愿簿',inbox,'plain'));
  }
  function head(o) {
    dialog((o.nickname||'朋友')+'的'+S.label(o));
    const ic=S.icon(o,224);ic.className='letter-icon';content.append(ic);
    if(o.private)note('仅树主可见').classList.add('center');
  }
  function read(o) {
    head(o);
    if(o.private&&!tree.owner) {
      note('这是一封写给树主的悄悄话。');
      if(!isLoggedIn())content.append(button('我是树主，登录拆信',()=>auth(()=>{const same=tree.items.find(i=>i.id===o.id);if(same)read(same)},'login')));
    } else if(o.unlock_at>now()) {
      note(fmt(o.unlock_at)+' 才能打开。').classList.add('center');
      const time=document.createElement('div');time.className='countdown';content.append(time);
      const count=()=>{
        const s=Math.max(0,Math.ceil((o.unlock_at-now())/1000));
        time.textContent=Math.floor(s/86400)+' 天 '+[Math.floor(s/3600)%24,Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':');
        if(!s) {
          clearInterval(deadline);time.textContent='可以拆信了';
          time.after(button('打开',()=>read(o),'primary'));
        }
      };
      deadline=setInterval(count,1000);count();
    } else if(tree.code&&o.locked) {
      content.append(button('到点了，打开看看',e=>guard(async()=>{
        await reloadTree();
        const updated=tree.items.find(i=>i.id===o.id);
        if(!updated)throw Error('挂件已取下。');
        read(updated);
      },e.currentTarget),'primary'));
    } else if(o.question) {
      const q=document.createElement('h3');q.textContent=o.question;content.append(q);
      if(o.hint)note('提示　'+o.hint);
      if(o.choices?.length)for(const option of o.choices)content.append(button(option,e=>guard(()=>reveal(o,option),e.currentTarget)));
      else {
        const f=document.createElement('form');f.className='form';
        f.innerHTML='<input id="guess" placeholder="输入答案" aria-label="输入答案" autocomplete="off" maxlength="100" required><button class="primary" type="submit">看看猜对了吗</button>';
        content.append(f);submit(f,()=>reveal(o,$('guess').value.trim()));
      }
    } else if(o.message||o.gift||o.has_message||o.has_gift) {
      content.append(button('拆开心愿',e=>guard(()=>reveal(o,''),e.currentTarget),'primary'));
    } else note('这枚挂件只做装饰。').classList.add('center');
    controls(o);
  }
  async function reveal(o,answer) {
    if(!tree.code&&o.answer&&answer.toLowerCase()!==o.answer.toLowerCase())throw Error('还没猜对，再试一次吧。');
    const data=tree.code?await api(path()+'/items/'+o.id+'/open','POST',{answer}):o;
    if(!sheet.open||!tree.items.includes(o))return;
    head(o);TreeMusic.chime();S.happy();
    if(data.message) {
      const p=document.createElement('p');p.className='message';p.textContent=data.message;content.append(p);
    }
    if(data.gift) {
      const img=new Image();img.alt='信里的照片';img.className='gift';img.src=data.gift;content.append(img);
    }
    controls(o);
  }

  function scenes() {
    editCurrent(pickScene);
  }
  function pickScene() {
    dialog('换个场景','<div class="group" id="landscapes"></div>');
    if(!tree.owner)note('换景只在你的屏幕上生效。');
    for(const [key,title] of Object.entries(S.scenes)) {
      const b=button(title,()=>guard(async()=>{
        if(tree.owner)await change({scene:key});
        else {tempScene=key;render()}
        close();
      },b),'scene-pick');
      b.setAttribute('aria-pressed',String((tempScene||tree.scene)===key));
      const img=new Image();img.src=key+'-mini.webp';img.className='thumb';img.alt='';b.prepend(img);$('landscapes').append(b);
    }
  }
  $('scene').onclick=scenes;
  $('automatic').onclick=()=>editCurrent(()=>guard(async()=>{
    const seed=tree.seed===0?1:tree.seed%2147483646+1;
    await change({seed});render(true);S.happy(true);TreeMusic.chime();
    if(!storageWarning)notice(tree.items.length?'换好啦，原来的心愿都留在原位。':'装饰好啦！再点一次换一套。');
  },$('automatic')));
  $('music').onclick=()=>TreeMusic.open();
  $('star').onclick=()=>{S.happy(true);TreeMusic.chime()};
  TreePuppy.init({
    scenes,paint:S.repaint,hang:kind=>choose(kind),celebrate:()=>{S.celebrate();TreeMusic.chime()},
    finale:()=>{S.happy(true);S.celebrate();TreeMusic.chime()},
    pet:()=>notice('小狗送来一颗爱心。点「陪小狗玩」可以带它去寻宝。')
  });
  $('letters').onclick=inbox;
  $('invitation').onclick=()=>{dialog(tree.name);note(tree.invitation)};
  $('camera').onclick=()=>guard(async()=>{
    const photo=await S.photo();
    dialog('保存纪念图');
    const url=URL.createObjectURL(photo);
    unload=()=>URL.revokeObjectURL(url);
    const img=new Image();img.className='postcard';img.alt='圣诞树纪念图';img.src=url;
    const a=document.createElement('a');a.download=tree.name+'.png';a.href=url;a.className='primary';a.textContent='下载高清图片';
    content.append(img,a);
    note('只保存树和挂件，不含心愿正文。手机也可以长按图片保存。');
    if(navigator.canShare) {
      const data={files:[new File([photo],'christmas.png',{type:photo.type})]};
      if(navigator.canShare(data))content.append(button('分享图片',()=>navigator.share(data).catch(e=>{if(e.name!=='AbortError')error(e)})));
    }
  },$('camera'));

  function auth(next,mode='guest',sharing=false) {
    const title=mode==='login'?'登录已有账号':mode==='transfer'?'换设备':'取个昵称吧';
    dialog(title,GuestUI.accessForm(mode));
    const access=$('access');
    GuestUI.bindAccess(access,selected=>auth(next,selected,sharing));
    if(needsLogin())note('确认身份后，继续给这棵树送祝福。');
    else if(sharing)note('下一步可以给树起名，确认分享后才会生成链接。');
    submit(access,async()=>{
      const who=session;
      access.inert=true;
      try {
        const data=await GuestUI.authenticate(mode,access,()=>access.isConnected&&who===session);
        if(!data||!access.isConnected||who!==session)return;
        clean();
      } finally {
        access.inert=false;
      }
      session++;version++;editingCode=null;
      tempScene=null;
      let guest=null;
      // 登录后所有编辑都归当前账号。若已有个人草稿，仅将刚才的访客树交给本次分享。
      if(!code && draftSlot!==draftKey()) {
        const previous=draftSlot, snapshot=savedDraft;
        draftSlot=draftKey();savedDraft=null;
        if(!sharing||safeStorage.getItem(draftSlot)) {
          if(sharing||tree.items.length||snapshot||storageWarning)guest={tree,key:previous,saved:snapshot,unsaved:storageWarning};
          guestDraft=guest;
          tree=fresh();storageWarning=false;draft();render();
        } else {
          if(persist())clearSaved(previous,snapshot);
          render();
        }
      }
      if(code) {
        draftSlot=draftKey();
        await reloadTree();
      }
      else {
        await loadSiteConfig();
        if(session!==who+1)return;
        identity();
      }
      await next(guest);
    });
  }
  function invite() {
    if(!tree.code) {
      if(!isLoggedIn())return auth(guest=>configure(true,false,guest),'guest',true);
      return configure(true);
    }
    editingCode=null;
    dialog('分享这棵树','<label>邀请链接<input id="invite-url" readonly></label>');
    if(tree.owner) {
      content.prepend(sourceCard());
      $('invite-url').parentElement.before(button('给另一位朋友做新树',newTree,'primary'));
      const hint=note('下方链接始终打开同一棵树。想分别送给不同的人，请先做新树。');
      $('invite-url').parentElement.before(hint);
    }
    const url=location.origin+tree.path;
    $('invite-url').value=url;
    $('invite-url').onclick=()=>$('invite-url').select();
    note('邀请码 '+tree.code+'。拿到链接或邀请码的人都能看树。'+
      (!tree.accepting?'已暂停收件。':tree.members_only?'取昵称或登录后可以送祝福。':'无需登录就能送祝福。'));
    if(['localhost','127.0.0.1','[::1]'].includes(location.hostname))note('本地预览链接仅在这台电脑上可用。');
    content.append(button('复制链接',async e=>{
      const b=e.currentTarget;
      try {await navigator.clipboard.writeText(url);b.textContent='已复制'}
      catch {$('invite-url').select();if(document.execCommand('copy'))b.textContent='已复制';else error(Error('已选中链接，请手动复制。'))}
    },tree.owner?'outline':'primary'));
    if(navigator.share)content.append(button('发给朋友',()=>navigator.share({title:tree.name,text:tree.invitation,url}).catch(e=>{if(e.name!=='AbortError')error(e)})));
  }
  function configure(publish=false,empty=false,guest=null,showcase=false) {
    const target=empty?fresh():guest?.tree||tree;
    const offer=canDisplay();
    dialog(showcase?(target.featured?'管理个人空间展示':'展示到个人空间'):publish?'创建共享圣诞树':'树的设置','<form class="form" id="config">'+
      (offer?'<label class="check showcase-option"><input id="featured" type="checkbox">在个人空间和实验室展示这棵树</label>':'')+
      '<p id="rule-note" class="tree-access-note"></p>'+
      '<label>圣诞树的名字<input id="tree-name" maxlength="32" required></label>'+
      '<label>邀请语<textarea id="intro" maxlength="120" placeholder="来我的圣诞树上挂一份祝福吧。"></textarea></label>'+
      '<label class="check"><input id="accept" type="checkbox">允许朋友添加挂件</label>'+
      '<label class="check"><input id="members" type="checkbox">朋友需先取昵称或登录</label>'+
      (publish||target.code?'<label class="check"><input id="primary" type="checkbox">设为主树，登录后优先打开</label>':'')+
      '<button type="submit" class="primary"></button></form>');
    $('tree-name').value=target.name;$('intro').value=target.invitation;$('accept').checked=target.accepting;
    $('members').checked=!!target.members_only;
    if($('primary'))$('primary').checked=$('primary').disabled=!!target.primary;
    if($('featured'))$('featured').checked=showcase||!!target.featured;
    function explain() {
      $('members').disabled=!$('accept').checked;
      const display=$('featured')?.checked;
      const audience=display?(!target.code?'确认后将草稿保存为云端树。':'')+
        '所有访客都能看到这棵树、挂件图片和公开心愿。私信仍只有你能读。'+(target.featured?'':'如已展示其他树，将替换它。'):
        !target.code&&!publish?'本机草稿，分享后以下设置生效。':'有链接的人都能看树和挂件外观。';
      $('rule-note').textContent=audience+(!$('accept').checked?'只有你能添加挂件。':
        $('members').checked?'朋友取昵称或登录后才能挂件。':'朋友免登录可挂件。')+
        (target.featured&&!display?'撤下站内入口后，原链接仍有效。':'')+
        (target.code?'这里的修改会同步到原链接。':'');
      $('config').querySelector('[type=submit]').textContent=display&&!target.featured?
        (target.code?'确认展示':'创建并展示'):target.featured&&!display?'撤下展示':publish?'生成邀请链接':'保存设置';
    }
    $('config').onchange=explain;explain();
    if(guest)note('这次分享登录前的访客草稿（'+target.items.length+' 件）。账号草稿会保留。'+(guest.unsaved?'访客草稿尚未保存，请勿关闭此页。':''));
    else if(publish)note(empty?'创建一棵新树，原来的树会保留。':'把这棵树和已挂的心愿一起保存到账号，生成短链接。朋友可以看到所有挂件的外观。');
    submit($('config'),async()=>{
      const fields={name:$('tree-name').value.trim(),invitation:$('intro').value.trim(),accepting:$('accept').checked,members_only:$('members').checked};
      if($('primary')?.checked&&!target.primary)fields.primary=true;
      if(offer&&$('featured').checked!==!!target.featured)fields.featured=$('featured').checked;
      if(!fields.name)throw Error('请给树起一个名字。');
      if(publish||(!target.code&&fields.featured)) {
        const items=target.items.map(({id,created_at,...data})=>data);
        const payload={...fields,scene:target.scene,seed:target.seed,items};
        const bytes=new Blob([JSON.stringify(payload)]).size;
        if(bytes>4*1024*1024)throw Error('草稿约 '+(bytes/1048576).toFixed(1)+' MB，一次最多分享 4 MB。请先从「我的圣诞树」创建新树，再逐件添加图片。');
        const result=await api('','POST',payload);
        if(guest)clearSaved(guest.key,guest.saved);
        else if(!empty)clearSaved(draftSlot,savedDraft);
        location.replace(result.path+(result.featured?'?shown=1':'?invite=1'));
      } else {
        // 只提交本次改动，避免另一台设备改名时把已经关闭的收件权限重新打开。
        for(const key of Object.keys(fields))if(fields[key]===target[key])delete fields[key];
        if(Object.keys(fields).length)await change(fields);
        else if(tree.code)await reloadTree();
        close();
        if(fields.featured&&showcase)displayed();
        else if(!storageWarning)notice(fields.featured?'已展示到个人空间和实验室。':
          fields.featured===false?'已撤下展示，原链接仍有效。':'设置已保存。');
      }
    });
  }
  function treeLink(row,detail,open) {
    const b=button('',open||(()=>location.assign('/t/'+row.code)),'entry');
    const img=new Image();img.src=safeScene(row.scene)+'-mini.webp';img.alt='';img.width=64;
    const info=document.createElement('span');
    info.textContent=row.name;
    const sub=document.createElement('small');sub.textContent=detail;
    info.append(sub);b.append(img,info);
    return b;
  }
  const draftLink=()=>button('打开本机草稿',()=>location.assign(DRAFT_URL));
  async function mine(guest=null) {
    if(!isLoggedIn())return auth(mine);
    guest=guest||guestDraft;
    dialog('我的圣诞树');
    const list=await api();
    if(!list.length)note('还没有云端树。第一棵会自动成为主树，以后登录就能找到。');
    else note('登录后优先打开主树。想换一棵，打开它，在「树的设置」里设为主树。');
    for(const row of list) {
      const info=[row.code===code?'当前':'',row.primary?'主树':'',row.featured?'站内展示':'',contribution(row),row.count+' 件','尾号 '+row.code.slice(-4)].filter(Boolean);
      content.append(treeLink(row,info.join(' · ')));
    }
    if(guest) {
      note('登录前的游客草稿和账号草稿分开保存。');
      content.append(button('分享登录前的草稿（'+guest.tree.items.length+' 件）',()=>configure(true,false,guest),'primary'));
    }
    if(!code)content.append(button('分享账号草稿（'+tree.items.length+' 件）',invite,guest?'outline':'primary'));
    content.append(button('创建新树',tree.owner&&tree.code?newTree:()=>configure(true,true),code?'primary':'outline'));
    if(code)content.append(draftLink());
  }
  function bookmarks() {
    const key='ltto.tree.visits.'+(currentUser?.user_id??'guest');
    let rows=[];
    try {
      const list=JSON.parse(safeStorage.getItem(key));
      if(Array.isArray(list))rows=list.filter(r=>validCode(r?.code)&&typeof r.name==='string');
    } catch { /* 无可用收藏。 */ }
    return {rows,save:next=>{safeStorage.setItem(key,JSON.stringify(next));visit()}};
  }
  function visit() {
    dialog('去串门','<form class="form" id="visit-form">'+
      '<label>朋友的邀请链接或邀请码<input id="visit-code" placeholder="粘贴链接或 12 位邀请码" maxlength="512" required autocomplete="off" autocapitalize="none" spellcheck="false"></label>'+
      '<button type="submit" class="primary">去看看</button></form>');
    submit($('visit-form'),()=>{
      let value=$('visit-code').value.trim();
      if(!validCode(value)) {
        let url;
        try {url=new URL(value,location.origin)} catch { /* 下方统一提示。 */ }
        value=url?.origin===location.origin&&url.pathname.match(/^\/t\/([\w-]{12})\/?$/)?.[1];
      }
      if(!validCode(value))throw Error('请粘贴本站的圣诞树链接，或输入完整的 12 位邀请码。');
      location.assign('/t/'+value);
    });
    const {rows,save}=bookmarks();
    if(visitor()&&!rows.some(r=>r.code===code)) {
      const {name,scene}=tree;
      content.append(button('收藏这棵树',()=>save([{code,name,scene},...rows])));
    }
    const box=document.createElement('div');box.id='bookmarks';content.append(box);
    note('收藏只保存在当前浏览器，游客与各账号分开。');
    for(const row of rows) {
      const line=document.createElement('div');line.className='visit-row';
      const remove=button('取消收藏',()=>save(rows.filter(r=>r.code!==row.code)),'plain');
      line.append(treeLink(row,row.code===code?'正在访问':'我的收藏'),remove);
      box.append(line);
    }
    api('/featured').then(row=>{
      if(box.isConnected&&row&&validCode(row.code)&&row.code!==code&&!rows.some(r=>r.code===row.code)) {
        box.prepend(treeLink(row,'博主的圣诞树'));
      }
    }).catch(()=>{}); // 入口暂不可用时仍能使用邀请码与收藏。
  }
  function sendWish() {
    if(needsLogin())return auth(()=>{close();sendWish()});
    if(!tree.accepting)return guard(mine);
    choose('letter');
    if(active)compose();
  }
  function displayed() {
    editingCode=null;
    dialog('已展示到个人空间');
    note('访客可从个人空间、实验室或「去看博主的树」进入。你随时可以在这里撤下展示。');
    const profile=document.createElement('a');
    profile.href='/personal';profile.className='primary';profile.textContent='去个人空间看看';
    content.append(profile,button('继续装饰',close));
  }
  function displaySettings() {
    if(!canDisplay())return;
    editingCode=null;
    if(!tree.code)return configure(true,false,null,true);
    // 个人空间只切换展示，不通过另一个入口改动已送出的内容。
    dialog(tree.featured?'管理个人空间展示':'展示到个人空间',
      '<form id="config" class="form">'+
      '<label class="check showcase-option"><input id="featured" type="checkbox" checked>在个人空间和实验室展示这棵树</label>'+
      '<p id="rule-note" class="tree-access-note"></p><button class="primary" type="submit"></button></form>');
    const form=$('config'), featured=$('featured'), save=form.querySelector('[type=submit]');
    form.prepend(sourceCard());
    featured.onchange=()=>{
      $('rule-note').textContent=featured.checked?
        '所有访客都能看到挂件图片和公开心愿。私信仍只有你能读。'+(tree.featured?'':'如已展示其他树，将替换它。'):
        '撤下站内入口后，原链接仍然有效。';
      save.textContent=featured.checked?'确认展示':'撤下展示';
      save.disabled=featured.checked===tree.featured;
    };
    featured.onchange();
    submit(form,async()=>{
      const show=featured.checked;
      if(show===tree.featured)return;
      receive(await api(path(),'PATCH',{featured:show}));
      if(show)displayed();
      else {close();notice('已撤下展示，原链接仍有效。')}
    });
  }
  async function afterHostLogin(guest) {
    if(code)return location.assign(HOME+'?showcase=1');
    selectDisplay(await api(),guest);
  }
  function selectDisplay(rows,guest=null) {
    if(!isLoggedIn())return auth(afterHostLogin,'login');
    if(rows.some(r=>r.can_feature)) {
      displayOwner=currentUser.user_id;
      identity();
    }
    if(!canDisplay()) {
      dialog('个人空间展示');
      note(ownerUsername?'只有博主可以管理全站展示。你可以把自己的树分享给朋友。':'暂时无法核实博主账号，请稍后重试。');
      if(!ownerUsername)content.append(button('重试',()=>guard(async()=>{
        await loadSiteConfig();identity();selectDisplay(await api(),guest);
      })));
      content.append(button('我的圣诞树',()=>guard(()=>mine(guest))));return;
    }
    if(!rows.length&&!guest)return displaySettings();
    dialog('选择要展示的圣诞树');
    note('确认后才会在个人空间和实验室展示。');
    if(guest)content.append(button('展示登录前的草稿（'+guest.tree.items.length+' 件）',
      ()=>configure(true,false,guest,true),'primary'));
    for(const row of rows) {
      const tag=row.featured?'正在展示':row.primary?'我的主树':'云端树';
      content.append(treeLink(row,tag+' · '+row.count+' 件 · 尾号 '+row.code.slice(-4),()=>location.assign(row.path+'?showcase=1')));
    }
    content.append(button('展示账号草稿（'+tree.items.length+' 件）',displaySettings));
  }
  async function openHostTree() {
    if(canDisplay()&&guestDraft&&!code)return selectDisplay(await api(),guestDraft);
    if(canDisplay())return displaySettings();
    if(tree.featured)return location.assign(HOME);
    // 点击才查最新展示状态。访客打开体验树时不额外发请求，也不预载别人的挂件。
    const row=await api('/featured');
    if(row&&validCode(row.code)) {
      const url='/t/'+row.code;
      if(!storageWarning&&!guestDraft?.unsaved)return location.assign(url);
      dialog('草稿还没保存');
      note('当前改动只在这个页面里。可以保留它，在新标签页看博主的树。');
      const link=document.createElement('a');
      link.href=url;link.className='primary';link.target='_blank';link.rel='noopener noreferrer';
      link.textContent='在新标签页打开';
      content.append(link,button('留在当前页',close));return;
    }
    dialog('博主还没有展示圣诞树');
    note('等博主选好一棵树，就能从这里去送祝福。现在可以先装饰自己的树，或用邀请码去朋友家。');
    content.append(button('去朋友家串门',visit,'primary'),button('返回当前的树',close));
    if(!isLoggedIn())content.append(button('我是博主，登录展示',()=>auth(afterHostLogin,'login'),'plain'));
  }
  $('host-tree').onclick=()=>guard(openHostTree,$('host-tree'));
  function settings() {
    dialog('我的树与设置','<div class="group" id="settings-actions"></div>');
    const actions=$('settings-actions');
    actions.append(button('我的圣诞树',()=>guard(mine)),button('保存纪念图',()=>{$('camera').click()}));
    if(code)actions.append(draftLink());
    actions.append(button('去串门',visit));
    if(visitor())actions.append(button('分享这棵树',invite));
    if(tree.owner) {
      if(canDisplay())actions.append(button(tree.featured?'管理展示':'展示到个人空间',displaySettings,'primary'));
      actions.append(button('树的设置',()=>editCurrent(()=>configure())),button(tree.seed?'收起自动装饰':'恢复自动装饰',e=>editCurrent(()=>guard(async()=>{
        await change({seed:tree.seed?0:1});close();
      },e.currentTarget))));
      if(tree.seed!==1)actions.append(button('恢复经典布置',e=>editCurrent(()=>guard(async()=>{await change({seed:1});close()},e.currentTarget))));
    }
    if(tree.code)actions.append(button('刷新心愿',e=>guard(async()=>{await reloadTree();close();notice('已更新。')},e.currentTarget)));
    const check=document.createElement('label');check.className='check';check.innerHTML='<input type="checkbox">关闭动态效果';
    const field=check.firstChild;field.checked=document.documentElement.hasAttribute('data-still');
    field.onchange=()=>{safeStorage.setItem(STILL,field.checked?'1':'0');applyStill()};
    content.append(check);
    note('点树顶星星可以唤来雪橇，点天空看彩蛋，点树下让小狗走过去。带小红点的挂件是大家亲手挂的。');
    if(tree.code)note((tree.owner?'这是你的云端树。可以在心愿簿里调整或取下挂件。':'你正在访问'+(tree.featured?'博主':'朋友')+'的树。')+
      (!tree.accepting?'已暂停收件。':tree.members_only?'取昵称或登录后能送祝福。':'不用登录就能送祝福。'));
    else note('草稿只保存在这个浏览器里。生成邀请链接后，才能从其他设备打开。');
    if(isLoggedIn()) {
      note('当前身份 · '+currentUser.username);
      content.append(button('我的身份',()=>{close();GuestUI.manage(notice)}));
      content.append(button('退出当前身份',()=>guard(()=>GuestUI.logout()),'plain'));
    } else content.append(button('取昵称或登录',()=>auth(code?close:mine),'plain'));
    if(tree.owner)content.append(button(tree.code?'删除这棵树':'清空本机草稿',()=>{
      dialog(tree.code?'删除这棵树？':'清空本机草稿？');
      if(tree.code)content.append(sourceCard());
      note('树上的挂件、照片和心愿都会被永久删除。'+(tree.code?'这个链接会失效，其他树不受影响。':''));
      content.append(button('保留',settings,'primary'),button('确认删除',e=>guard(async()=>{
        if(tree.code) {await api(path(),'DELETE');location.replace('/games/tree/index.html')}
        else {clearSaved(draftSlot,savedDraft);savedDraft=null;storageWarning=false;tree=fresh();close();draft();render()}
      },e.currentTarget),'outline danger'));
    },'plain danger'));
  }
  $('settings').onclick=settings;
  $('identity').onclick=()=>visitor()?settings():guard(mine);
  $('visit').onclick=visit;
  $('share').onclick=()=>visitor()?sendWish():invite();

  function missing(e) {
    unavailable=true;
    dialog('没有打开这棵树');
    note(e.message);
    content.append(button('重试',()=>location.reload(),'primary'),button('去装饰自己的树',()=>location.assign('/games/tree/index.html')));
  }
  async function init() {
    window.addEventListener('pagehide',()=>{
      editingCode=null;
      if($('access')){sheet.close();clean()}
    });
    $('world').inert=true;
    loadUserSession();applyStill();
    document.addEventListener('auth-changed',()=>{
      // 恢复本机身份时还没有读取草稿。升级账号只换凭据，保留原树、信件和编辑状态。
      if(!draftSlot)return;
      const nextSlot=draftKey();
      if(draftSlot===nextSlot){identity();return}
      session++;version++;tempScene=null;editingCode=null;
      guestDraft=null;displayOwner=null;
      if($('resume-edit').open)$('resume-edit').close('cancel');
      document.querySelector('dialog.tw-workshop[open]')?.close();
      TreePuppy.close();
      if(sheet.open)close();
      if(!code){$('world').inert=true;location.reload();return}
      draftSlot=nextSlot;
      tree={...fresh(),owner:false,accepting:false};finish();
      $('world').inert=true;
      reloadTree().catch(missing);
    });
    await restoreUserSession();
    draftSlot=draftKey();
    if(!code) {
      // 只有从实验室直接进入时优先打开主树。显式打开草稿、访问邀请链接均不跳转。
      let rows=[];
      if(isLoggedIn()) {
        const who=session;
        try {
          const explicitDraft=new URLSearchParams(location.search).has('draft')&&!manageDisplay;
          if(!explicitDraft)rows=await api();
          if(rows.length&&!manageDisplay) {location.replace(rows[0].path);return}
          await loadSiteConfig();
        } catch(e) {
          if(who!==session)return;
          if(e.message==='请先登录。') {
            clearUserSession();draftSlot=draftKey();
            notice('登录已失效，请重新登录查看自己的树。');
          } else notice('暂时无法打开云端树，先显示本机草稿。');
        }
        if(who!==session)return;
      }
      draft();render(true);
      $('world').inert=false;
      if(manageDisplay) {
        history.replaceState(null,'',DRAFT_URL);
        selectDisplay(rows);
      }
      return;
    }
    tree.owner=tree.accepting=false;
    await reloadTree();
    $('world').inert=false;
    try {
      if(sessionStorage.getItem(START_EDIT)===code) {
        sessionStorage.removeItem(START_EDIT);
        if(tree.owner&&!tree.items.length) {
          editingCode=code;
          notice('新树已建好。装饰完成后，点「分享这棵树」获取独立链接。');
        }
      }
    } catch { /* 不可用时保持原树保护。 */ }
    if(manageDisplay&&canDisplay()) {
      history.replaceState(null,'',tree.path);displaySettings();
    } else if(new URLSearchParams(location.search).has('shown')&&tree.owner&&tree.featured) {
      history.replaceState(null,'',tree.path);displayed();
    } else if(new URLSearchParams(location.search).has('invite')) {
      history.replaceState(null,'',tree.path);invite();
    }
    // 返回标签时再同步，不开启轮询、长连接或定时后台任务。
    document.addEventListener('visibilitychange',()=>{
      if(document.hidden)editingCode=null;
      if(!document.hidden&&!sheet.open&&!active&&!busy&&Date.now()-lastRead>15000)reloadTree().catch(error);
    });
  }
  init().catch(missing);
})();
