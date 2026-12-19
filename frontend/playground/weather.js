/* 杭州天气窗和整页的光影共用同一份场景。退出即释放画布、录音、计时器。 */
(() => {
  'use strict';
  if (window.LttoWeather) return;
  const soundBase = new URL('../games/sound/',document.currentScript.src);
  const activeKey = 'ltto.weather.active', bookKey = 'ltto.weather.book.1';
  const body = document.body;
  const el = key => document.getElementById('weather-'+key);
  const paths = {
    audio:'M11 4 5 9H2v6h3l6 5z M16 9l6 6m0-6-6 6',
    on:'M11 4 5 9H2v6h3l6 5z M15 8q4 4 0 8m4-11q7 7 0 14',
    close:'M5 5l14 14M5 19 19 5', fold:'M4 7l8 8 8-8',
    full:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',
    card:'M2 5h20v14H2z M2 6l10 8L22 6',
    play:'M6 4v16l14-8z', pause:'M8 4v16M16 4v16',
    adjust:'M2 6h7m4 0h9M2 17h11m4 0h5M9 3h4v6H9zm4 11h4v6h-4z',
    left:'M15 5l-7 7 7 7', right:'M9 5l7 7-7 7',
    book:'M6 3h12v18l-6-4-6 4z',
    cloud:'M7 17a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9a4 4 0 0 1 0 8z',
    sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2m-16 0 2-2M18 6l2-2',
    snow:'M12 2v20M3.3 7l17.4 10m0-10L3.3 17M9 4l3 3 3-3M9 20l3-3 3 3M4 10l3-1-1-3m12 0-1 3 3 1M4 14l3 1-1 3m12 0-1-3 3-1',
    moon:'M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11z',
    cloudy:'M9 10a5 5 0 1 1 7-6M3 17a3.5 3.5 0 0 1 3.6-2A5 5 0 0 1 17 13a3 3 0 0 1 1.2 7H6q-3 0-3-3z',
    rain:'M5 14a4 4 0 0 1 .5-8 6 6 0 0 1 11 .6A4 4 0 1 1 19 14M9 13l-3 6m8-6-4 9m9-6-2 4',
    storm:'M5 14a4 4 0 0 1 .5-8 6 6 0 0 1 11 .6A4 4 0 1 1 19 14M14 10l-6 7h6l-3 5',
    fog:'M3 7h12m4 0h2M5 12h15M3 17h3m4 0h11',
    sleet:'M5 14a4 4 0 0 1 .5-8 6 6 0 0 1 11 .6A4 4 0 1 1 19 14M8 15l-2 5m9-6v8m-3.5-6 7 4m-7 0 7-4'
  };
  const icon = id => `<svg aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[id]||paths.cloud}"/></svg>`;
  const action = (key,label,glyph) => `<button type="button" id="weather-${key}" aria-label="${label}" title="${label}">${icon(glyph||key)}</button>`;
  const fmt = (n,unit='',places=0) => Number.isFinite(n) ? Number(n.toFixed(places))+unit : '—';
  const compass = degrees => degrees==null?'': ['北','东北','东','东南','南','西南','西','西北'][Math.round(degrees/45)%8]+'风';
  const windLevel = speed => speed==null?'': [0.3,1.6,3.4,5.5,8,10.8,13.9,17.2,20.8,24.5,28.5,32.7].filter(n=>speed>=n).length+' 级';
  const options = map => Object.entries(map).map(([v,label])=>`<option value="${v}">${label}</option>`).join('');
  const portrait = `<button id="weather-walker" type="button" aria-label="陪小狗走过断桥" title="点一点，去桥上散步">
    <svg viewBox="0 0 68 49" aria-hidden="true">
      <g class="wx-dog"><path fill="var(--wx-pup)" d="M6 36q-7-6-4 1l4 3v6h3v-4h6l2 4h2l-1-5 4-4-3-5-4 3z"/><path d="m15 35 2-5 3 4" fill="currentColor"/></g>
      <path d="M31 32l-2 11m6-10 2 10" class="wx-legs"/>
      <circle cx="33" cy="16" r="4"/><path d="M30 19h6l4 17H26Z" fill="var(--wx-coat)"/>
      <path d="M34 21h-6l-6 4 7-2 6 1" fill="var(--wx-red)"/>
      <g class="wx-parasol"><path d="M35 4v24" stroke="currentColor" stroke-width="1.5"/><path fill="var(--wx-red)" d="M11 14Q18 4 34 3q17 1 24 11Q33 11 11 14Z"/><path fill="var(--wx-scarlet)" d="M12 14q19-3 46 0l-1 2q-22-2-45 0z"/></g>
    </svg></button>`;
  let session, pendingOpen;
  const scenes = () => window.LttoWeatherScenes;
  function controls() {
    const {presets,groups,seasons,sounds}=scenes();
    const slider = ([key,label]) => `<label class="wx-slider"><span>${label}</span>
      <input type="range" id="weather-${key}" data-element="${key}" min="0" max="${key==='direction'?360:100}" step="1" aria-label="${label}"><output id="weather-${key}-level"></output></label>`;
    return `<div id="weather-compact" hidden>
      <button id="weather-expand" type="button" title="展开杭州天气窗"></button>
      ${action('mini-close','关闭全站天气','close')}</div>
    <div id="weather-tools">
      <div class="wx-window">
        <div class="wx-backdrop"></div>
        <canvas id="weather-lake" aria-hidden="true"></canvas>
        <div class="wx-shade"></div>
        ${portrait}
        <div class="wx-sky-tools">
          ${action('audio','播放声音')+action('fold','收起，继续在博客看天气')+action('close','关闭天气窗和全站天气')}
        </div>
        <section class="wx-readout">
          <h2 id="weather-title">杭州天气窗</h2>
          <div class="wx-temperature"><strong id="weather-temp"></strong><span id="weather-name"></span></div>
        </section>
        <div id="weather-summary"></div>
        <div id="weather-message" hidden></div>
        <div class="wx-caption"><span id="weather-status" role="status"></span>
          <button id="weather-detail" type="button" aria-expanded="false">天气详情 ${icon('right')}</button>
        </div>
        <button type="button" id="weather-return" hidden>${icon('full')} 返回</button>
      </div>
      <div class="wx-body">
        <div class="wx-tabs">
          <button id="weather-follow" type="button">跟随杭州</button>
          <button id="weather-mix" type="button">自己调</button>
          <button id="weather-book" type="button">收藏与分享</button>
          <button id="weather-full" type="button" title="只看风景" aria-label="只看风景">${icon('full')}<span>只看风景</span></button>
        </div>
        <div id="weather-live">
          <div class="wx-hours">
            ${action('left','往前看')}<div id="weather-hours" role="group" aria-label="杭州逐小时预报"></div>${action('right','往后看')}
          </div>
          <div class="wx-transport">
            <button type="button" id="weather-play"></button>
            <input id="weather-seek" type="range" min="0" value="0" max="24" aria-label="拖动预览杭州逐小时预报">
            <button id="weather-now" type="button">回到现在</button>
          </div>
          <p id="weather-error" hidden>天气暂时没连上，仍可以自己调天气。<button id="weather-retry" type="button">重新获取</button></p>
        </div>
        <div id="weather-details" hidden>
          <dl></dl><p id="weather-source"></p>
          <button id="weather-back" type="button">返回逐小时预报</button>
        </div>
        <div id="weather-custom" hidden>
          <div class="wx-selects">
            <select id="weather-preset" aria-label="选择天气场景"><option value="">选一种天气</option>${options(Object.fromEntries(presets.map(([label],i)=>[i,label])))}</select>
            <button type="button" id="weather-random">随机</button><button type="button" id="weather-clear">清空</button>
            <select id="weather-sound" aria-label="环境音">${options(sounds)}</select>
          </div>
          <label class="wx-clock">时间<input id="weather-time" type="range" min="0" max="24" step=".25" aria-label="时间"><output id="weather-clock"></output></label>
          <div class="wx-sets">${Object.keys(groups).map((name,i)=>`<button type="button" data-group="${i}" aria-pressed="${!i}">${name}</button>`).join('')}
            <button type="button" data-group="3" aria-pressed="false">四季</button></div>
          ${Object.values(groups).map((group,i)=>`<div class="wx-faders" data-faders="${i}" ${i?'hidden':''}>${Object.entries(group).map(slider).join('')}</div>`).join('')}
          <div data-faders="3" hidden><p>临时预览博客外观，关闭天气窗时恢复。</p>
            <div class="wx-seasons">${Object.entries(seasons).map(([key,name])=>`<button type="button" data-weather-season="${key}">${name}</button>`).join('')}</div></div>
          <div class="wx-fun"><label><input type="checkbox" id="weather-magic"> 鼠标魔法</label>
            <label><input type="checkbox" id="weather-glass"> 雾面玻璃</label>
            <label><input type="checkbox" id="weather-flash"> 允许闪电</label></div>
          <p id="weather-instructions"></p>
        </div>
        <div id="weather-keepsake" hidden>
          <div class="wx-share-row"><label for="weather-text">给朋友的天气明信片</label>
            <button type="button" id="weather-save">${icon('book')} 收藏此刻</button></div>
          <form id="weather-card"><input id="weather-text" required placeholder="写一句话，和这片风景一起寄出" aria-label="明信片留言">
            <button type="submit">生成短链接</button></form>
          <div id="weather-linkbox" hidden><input id="weather-link" readonly aria-label="分享地址"><button type="button" id="weather-copy">复制链接</button></div>
          <p id="weather-card-info" role="status">最多 60 个字。持有链接的人可以看见留言和风景。</p>
          <div class="wx-share-row"><strong>天气日历</strong><span>只在这台设备上保存</span></div>
          <div id="weather-dates" role="group" aria-label="按收藏日期查找"></div>
          <div id="weather-list"></div>
        </div>
        <div class="wx-footer">
          <button id="weather-page" type="button" aria-pressed="true"><i></i>全站天气</button>
          <span id="weather-tracks"></span>
          <button id="weather-read" type="button">收起看博客 ${icon('fold')}</button>
        </div>
      </div>
    </div>`;
  }

  function audioLabel(s, state=s.engine?.state) {
    const on = state==='playing' || state==='starting';
    const label=on?'暂停声音':state==='error'?'重试播放':'播放声音';
    const button=el('audio');
    button.setAttribute('aria-pressed',String(on));
    button.setAttribute('aria-label',label); button.title=label;
    button.innerHTML=icon(on?'on':'audio');
    const sounds = s.lib?.CATALOG.filter(x=>s.mix?.tracks[x.id]).map(x=>x.name).join(' · ');
    el('tracks').textContent=state==='error'?'录音加载失败，点喇叭重试':state==='starting'?'正在加载录音…':on?sounds:'';
  }
  function syncSound(s) {
    s.mix=scenes().mix(s.scene,BlogAppearance.summerScene);
    clearTimeout(s.mixTimer);
    if (s.engine?.desired) s.mixTimer=setTimeout(()=>{
      if (!s.engine.desired) return;
      s.engine.setMix(s.mix); audioLabel(s);
    },160);
  }
  async function sound(s) {
    const button=el('audio');
    if (s.engine?.desired) { s.engine.pause(); silence(s); return; }
    button.disabled=true;
    let timer;
    try {
      const timeout=new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('播放超时')),12000);
      });
      if (!s.engine) {
        // 在第一次点击内唤醒音频，避免移动浏览器在脚本加载后丢失手势。
        const Context=window.AudioContext || window.webkitAudioContext;
        try {s.pendingAudio=new Context({latencyHint:'playback',sampleRate:32000});}
        catch {s.pendingAudio=new Context();}
        const context=s.pendingAudio;
        [s.lib]=await Promise.race([Promise.all([LttoPlay.sound(),context.resume()]),timeout]);
        if (s!==session || document.hidden || s.pendingAudio!==context) return;
        s.engine=new s.lib.SoundEngine({
          cacheBudgetBytes:4*1024*1024, createContext:()=>context,
          fetchAudio:(url,options)=>fetch(new URL(url,soundBase),options),
          onState:state=>{ if(s===session) audioLabel(s,state); }
        });
        s.pendingAudio=null;
      }
      s.engine.setMix(s.mix);
      await Promise.race([s.engine.play(),timeout]);
    } catch {
      if (s===session && !document.hidden) {s.engine?.pause('error');audioLabel(s,'error');}
    } finally {
      closePendingAudio(s);
      clearTimeout(timer);button.disabled=false;
    }
  }
  function closePendingAudio(s) {
    if (!s.pendingAudio) return;
    s.pendingAudio.close().catch(()=>{});
    s.pendingAudio=null;
  }
  function silence(s) {
    clearTimeout(s.thunder);
    if (s.effect) { s.effect.pause(); s.effect.removeAttribute('src'); s.effect.load(); s.effect=null; }
  }
  function cue(s,id) {
    if (!s.engine?.desired || document.hidden || s.scene.sound!=='auto') return;
    silence(s);
    const effect=s.effect=new Audio(new URL('audio/'+id+'.mp3',soundBase));
    effect.volume=.19;
    effect.play().catch(()=>{});
    s.thunder=setTimeout(()=>silence(s),id==='thunder'?6200:2600);
  }
  function remember(s) {
    clearTimeout(s.persist);
    try {
      if (!s.page || s.mode==='card') sessionStorage.removeItem(activeKey);
      else sessionStorage.setItem(activeKey, JSON.stringify({custom:s.mode==='custom'?s.scene:null,flash:s.flash}));
    } catch { /* 当前浏览器未允许会话存储。 */ }
  }
  function stored(key,store='localStorage') {
    try { return JSON.parse(window[store].getItem(key)); } catch {return null;}
  }
  function book() {
    const items=stored(bookKey);
    return Array.isArray(items)?items.filter(it=>it?.scene && typeof it.caption==='string' && typeof it.date==='string').slice(0,100):[];
  }
  function saveBook(entries) {
    try {localStorage.setItem(bookKey,JSON.stringify(entries)); return true;}
    catch {el('card-info').textContent='此浏览器没有可用的收藏空间。';return false;}
  }
  function renderBook(s) {
    const entries=book(),list=el('list');
    const dates=el('dates'),days=[...new Set(entries.map(entry=>entry.date.slice(0,10)))];
    if (!days.includes(s.bookDay)) s.bookDay='';
    dates.replaceChildren();
    dates.hidden=days.length<2;
    if (!dates.hidden) {
      for (const day of ['',...days]) {
        const button=document.createElement('button');
        button.textContent=day?day.slice(5).replace('-',' 月 ')+' 日':'全部';
        button.title=day||'全部收藏';
        button.dataset.day=day;
        button.setAttribute('aria-pressed',String(day===s.bookDay));
        button.onclick=()=>{
          s.bookDay=day;
          for (const item of dates.children) item.setAttribute('aria-pressed',String(item===button));
          for (const row of list.children) row.hidden=!!day && row.dataset.day!==day;
          list.scrollTop=0;
        };
        dates.append(button);
      }
    }
    list.replaceChildren();
    if (!entries.length) list.textContent='还没收藏过天气。遇见喜欢的风景，点「收藏此刻」。';
    for (const item of entries) {
      const line=document.createElement('div');
      line.dataset.day=item.date.slice(0,10);
      line.hidden=!!s.bookDay && line.dataset.day!==s.bookDay;
      const show=document.createElement('button'),remove=document.createElement('button');
      show.textContent=item.date.replace('T',' ')+'　'+item.caption;
      show.onclick=()=>custom(s,scenes().normalize(item.scene));
      remove.textContent='移除';
      remove.onclick=()=>{
        const next=book().filter(entry=>entry.id!==item.id);
        if (saveBook(next)) renderBook(s);
      };
      line.append(show,remove);list.append(line);
    }
  }
  function bindSharing(s) {
    const info=el('card-info'), form=el('card'), box=el('linkbox');
    el('save').onclick=()=>{
      const entries=book(),date=scenes().now();
      const caption=[...el('text').value.trim()].slice(0,60).join('') || el('name').textContent || '西湖';
      if (entries.length>=100) {info.textContent='已收藏 100 份天气，请先移除一份再保存。';return;}
      entries.unshift({id:Date.now(),date,caption,scene:s.scene});
      if (saveBook(entries)) {s.bookDay='';renderBook(s);info.textContent='已经收藏到本机的天气日历。';}
    };
    el('text').oninput=()=>{box.hidden=true;};
    form.onsubmit=async event=>{
      event.preventDefault();
      if (s.sending || (s.mode==='follow'&&!s.row)) return;
      const text=el('text').value.trim();
      if (!text || [...text].length>60) {info.textContent='请写 1 到 60 个字。';return;}
      const button=form.querySelector('button');
      const scene=s.scene;
      s.sending=button.disabled=true;box.hidden=true;info.textContent='正在生成短链接…';
      try {
        const {data}=await requestJson(API_BASE+'/api/v1/weather/cards',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({scene,text}),timeout:9000,signal:s.controller.signal});
        if (session!==s) return;
        if (scene!==s.scene || el('text').value.trim()!==text) {info.textContent='风景或留言已变化，请重新生成。';return;}
        if (!/^[A-Za-z0-9_-]{12}$/.test(data?.code)) throw Error('地址无效，请重试。');
        el('link').value=location.origin+'/#weather-card='+data.code;
        box.hidden=false;info.textContent='已保存这片风景。朋友打开后可点喇叭听声音。';
      } catch (error) {info.textContent=error.message;}
      finally {s.sending=false;button.disabled=s.mode==='follow'&&!s.row;}
    };
    el('copy').onclick=async()=>{
      const field=el('link');
      try {await navigator.clipboard.writeText(field.value);info.textContent='已复制链接。';}
      catch {field.focus();field.select();info.textContent='请长按或使用快捷键复制。';}
    };
  }
  function atmospheric(s) {
    const a=s.scene;
    const snowy=a.cover>=10, night=a.daylight<.45;
    const art=(snowy?'snow-':'')+(night?'night':'day');
    const style=s.panel.style;
    // 首次查询未返回前只画渐变，避免先下载一幅晴景又立即切换雪景。
    const waiting=s.mode==='follow'&&!s.data&&!s.failed;
    if (!s.folded && !waiting && s.art!==art) {
      el('walker').classList.remove('wx-moving');
      s.art=art;
      style.setProperty('--wx-image','url("../assets/weather/'+art+'.webp")');
      style.setProperty('--wx-portrait','url("../assets/weather/'+art+'-portrait.webp")');
    }
    s.panel.dataset.art=art;
    s.panel.dataset.season=a.season;
    s.panel.dataset.wet=String(!!(a.rain || a.snow));
    const grey=Math.min(.93, (a.cloud*.32+a.haze*.58+a.fog*.37)/100);
    style.setProperty('--wx-saturation',String(1-grey));
    style.setProperty('--wx-bright',String(.98-a.rain/470-a.cloud/1180+a.sun/980));
    style.setProperty('--wx-fade',String(Math.max(0,(a.cloud-55)/155)));
    style.setProperty('--wx-twilight',String(a.sunset/160));
    style.setProperty('--wx-wind',String(8-a.wind*.052)+'s');
    s.sky.hidden=!s.page;
    s.sky.style.setProperty('--wx-dusk',String((1-a.daylight)*.11+a.cloud*.0006+a.rain*.0005));
    s.sky.style.setProperty('--wx-warm',String(a.sunset*.002+a.sun*.00048));
    s.sky.style.setProperty('--wx-mist',String((a.fog+a.haze)*.00053));
    s.sky.dataset.season=a.season;
    effects(s);
  }
  function effects(s) {
    const reduced = s.motion.matches || body.classList.contains('garden-motion-off');
    const paused = reduced || body.classList.contains('dialog-open') || !!document.querySelector('dialog[open]:not(#weather-shell)');
    el('play').disabled=reduced || !s.data?.hourly.length;
    el('play').title=reduced?'已暂停动效，可以拖动查看逐小时预报':'播放逐小时预报';
    el('walker').disabled=paused;
    s.panel.classList.toggle('wx-paused',paused);
    s.fx.update({...s.scene,paused,page:s.page && !s.full,flash:s.flash,play:el('magic').checked,fogGlass:el('glass').checked});
    if (paused || document.hidden) stop(s);
  }
  function pressed(key,on) { el(key).setAttribute('aria-pressed',String(on)); }
  function mode(s,tab) {
    s.tab=tab;
    for (const key of ['live','custom','keepsake','details']) el(key).hidden=tab!==key;
    pressed('follow',tab==='live'||tab==='details');
    pressed('mix',tab==='custom');
    pressed('book',tab==='keepsake');
    el('detail').setAttribute('aria-expanded',String(tab==='details'));
    el('detail').hidden=tab==='keepsake'||s.mode!=='follow'||!s.row;
    if (tab==='keepsake') {renderBook(s);sharingState(s);}
    s.panel.scrollTop=0;
  }
  function sharingState(s) {
    const waiting=s.mode==='follow'&&!s.row;
    el('save').disabled=waiting;
    el('card').querySelector('button').disabled=waiting||!!s.sending;
    if (waiting) el('card-info').textContent='天气尚未载入。可以先写留言，也可以自己调一份天气。';
    else if (s.waiting) el('card-info').textContent='最多 60 个字。持有链接的人可以看见留言和风景。';
    s.waiting=waiting;
  }
  function custom(s,value=s.scene,index='') {
    stop(s);
    s.mode='custom';s.scene=value;s.index=0;
    if (s.tab!=='custom') mode(s,'custom');
    el('preset').value=index;
    el('time').value=value.hour;
    el('sound').value=value.sound;
    const time=scenes().clock(value.hour);
    el('clock').textContent=time;
    el('time').setAttribute('aria-valuetext',time);
    for (const slider of s.sliders) {
      const key=slider.dataset.element, raw=value[key];
      slider.value=raw;
      el(key+'-level').textContent=raw+(key==='direction'?'°':'%');
      slider.setAttribute('aria-valuetext',key==='direction'?compass(raw)+' '+raw+'°':raw+'%');
    }
    el('direction').previousElementSibling.textContent=compass(value.direction);
    s.panel.style.setProperty('--wx-bearing',value.direction+'deg');
    for (const control of s.seasons) control.setAttribute('aria-pressed',String(value.season===control.dataset.weatherSeason));
    el('instructions').textContent=el('magic').checked?'长按天空拖出一朵雨云，移动带起风，双击闪电。':
      el('glass').checked?'在窗上划一划，擦开雾气。':value.cover||value.snow?'在湖景下半部长按三次，堆个雪人。':
      '试试点桥上的小人，或在水面划出涟漪。';
    paint(s);
  }
  function describe(s) {
    const a=s.scene;
    if (s.mode==='card') return '天气明信片';
    if (s.mode==='custom') return el('preset').value ? scenes().presets[+el('preset').value][0] : '自定义天气';
    if (!s.data) return s.failed?'暂时离线':'连接杭州…';
    return scenes().name(s.row);
  }
  function paint(s) {
    const a=s.scene,row=s.row;
    const showing=s.mode==='follow' && !!row;
    const caption=describe(s);
    el('title').textContent=s.mode==='card'?'来自杭州':s.index?'杭州 · '+row.time.slice(5,10)+' 预报':'杭州天气窗';
    el('name').textContent=caption;
    el('temp').textContent=showing?fmt(row.temp,'°C'):s.mode==='custom'?scenes().clock(a.hour):'';
    el('summary').textContent=showing?['体感 '+fmt(row.feels,'°C'),'湿度 '+fmt(row.humidity,'%'),
      compass(row.direction)+' '+windLevel(row.wind)].join('　'):'';
    el('message').hidden=s.mode!=='card';
    el('detail').hidden=s.mode!=='follow'||!s.data||s.tab==='keepsake';
    el('status').textContent=showing?((s.data.stale||s.failed?'缓存 · ':'')+(s.index?row.time.slice(11)+' 预报':s.data.observedAt.slice(11)+' 更新')+' · '+s.data.source):
      s.mode==='custom'?'自定义 · '+scenes().seasons[a.season]:s.mode==='card'?'西湖 · '+scenes().clock(a.hour):'';
    el('expand').innerHTML=icon(showing?glyph(row,a.daylight):a.snow?'snow':a.rain?'rain':'cloud');
    el('expand').append(showing?((s.data.stale||s.failed?'缓存 · ':'')+'杭州 '+fmt(row.temp,'°')+' '+caption):caption);
    el('linkbox').hidden=true;
    atmospheric(s);syncSound(s);
    clearTimeout(s.persist);
    s.persist=setTimeout(()=>remember(s),200);
  }

  function glyph(row,daylight) {
    const cond=row.condition;
    if (cond==='clear') return daylight<.45?'moon':'sun';
    return ({partly:'cloudy',cloudy:'cloudy',overcast:'cloud',ice:'sleet',showers:'rain',haze:'fog'})[cond]||cond;
  }
  function lineOfDays(s) {return s.data ? [s.data.current,...s.data.hourly] : [];}
  function dayOf(s,row) {return s.data.daily.find(day=>day.date===row.time.slice(0,10));}
  function byHour(s) {
    const feed=lineOfDays(s);
    const strip=el('hours');
    strip.replaceChildren();
    for (const [index,row] of feed.entries()) {
      const when=index?row.time.slice(11):'现在';
      const name=scenes().name(row);
      const button=document.createElement('button');
      button.type='button';button.dataset.index=index;
      button.title=when+' · '+name;
      button.setAttribute('aria-label',button.title+' '+fmt(row.temp,'°C'));
      button.textContent=when;
      const temp=document.createElement('span');
      temp.innerHTML=icon(glyph(row,scenes().light(+row.time.slice(11,13),dayOf(s,row))));
      temp.append(fmt(row.temp,'°'));
      button.append(temp);
      button.onclick=()=>{stop(s);selectHour(s,index);};
      strip.append(button);
    }
    el('seek').max=Math.max(0,feed.length-1);
    el('play').disabled=el('seek').disabled=feed.length<2;
    if (!s.timer) stop(s);
  }
  function selectHour(s,index) {
    const row=lineOfDays(s)[index];
    if (!row) return;
    const day=dayOf(s,row);
    s.row=row;s.index=index;s.mode='follow';
    if (s.tab==='keepsake') sharingState(s);
    const current=scenes().now();
    s.scene=scenes().derive(row,day,BlogAppearance.current,index?undefined:+current.slice(11,13)+Number(current.slice(14,16))/60);
    el('seek').value=index;
    el('seek').setAttribute('aria-valuetext',row.time.replace('T',' '));
    const strip=el('hours');
    Array.from(strip.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
    const b=strip.children[index];
    if (b && !s.folded) {
      const x=b.getBoundingClientRect(), q=strip.getBoundingClientRect();
      if (x.left<q.left||x.right>q.right) strip.scrollLeft+=x.left-q.left;
    }
    const details=el('details').querySelector('dl');
    details.replaceChildren();
    const pairs=[['最低 / 最高',fmt(day?.min,'°')+' / '+fmt(day?.max,'°')],['日出 / 日落',(day?.sunrise?.slice(11)||'—')+' / '+(day?.sunset?.slice(11)||'—')],
      ['风速',fmt(row.wind,' m/s',1)],['阵风',fmt(row.gust,' m/s',1)],['能见度',fmt(row.visibility,' km',2)],['云量',fmt(row.cloud,'%')],
      ['降水概率',fmt(row.probability,'%')],['降水量 · '+(row.precipMinutes||60)+' 分钟',fmt(row.precip,' mm',2)],
      ['海平面气压',fmt(row.pressure,' hPa')],['紫外线指数',fmt(row.uv,'',1)]];
    for (const [term,val] of pairs) {
      const block=document.createElement('div'),dt=document.createElement('dt'),dd=document.createElement('dd');
      dt.textContent=term;dd.textContent=val;block.append(dt,dd);details.append(block);
    }
    const source=el('source');
    source.textContent=(s.data.source==='Open-Meteo'?'预报模型 · ':'天气数据 · ')+s.data.observedAt.replace('T',' ')+' 杭州时间　';
    source.append(sourceLink(s));
    for (const extra of s.data.attributions||[]) if (extra!==s.data.sourceUrl) source.append(' · '+extra);
    paint(s);
    if (s.data.source && s.data.sourceUrl) {
      const label=el('status');
      label.textContent=label.textContent.slice(0,-s.data.source.length);
      label.append(sourceLink(s));
    }
  }
  function sourceLink(s) {
    const link=document.createElement('a');
    link.href=s.data.source==='Open-Meteo'?'https://open-meteo.com/':'https://developer.qweather.com/attribution.html';
    link.rel='noopener noreferrer';link.target='_blank';link.textContent=s.data.source;
    return link;
  }
  function stop(s) {
    clearInterval(s.timer);s.timer=0;
    el('play').innerHTML=icon('play')+(s.data?.hourly.length?'播放 '+s.data.hourly.length+' 小时':'暂无预报');
  }
  function run(s) {
    if (s.timer) return stop(s);
    if (s.index===s.data.hourly.length) selectHour(s,0);
    el('play').innerHTML=icon('pause')+'暂停';
    s.timer=setInterval(()=>{
      selectHour(s,s.index+1);
      if (s.index===s.data.hourly.length) stop(s);
    },1250);
  }
  function live(s) {
    stop(s);mode(s,'live');
    s.mode='follow';s.index=0;
    el('glass').checked=el('magic').checked=false;
    if (Date.now()>=s.nextFetch) trimCache(s);
    if (s.data) selectHour(s,0);
    else offline(s);
    fetchWeather(s);
  }
  function trimCache(s) {
    if (!s.data) return;
    const age=Date.now()-Date.parse(s.data.observedAt+'+08:00');
    const now=scenes().now();
    if (!Number.isFinite(age)||age>6*3600000) s.data=null;
    else {
      s.data.hourly=s.data.hourly.filter(row=>row.time>now);
      if (age>3600000) s.data.stale=true;
    }
    byHour(s);
  }
  function offline(s) {
    stop(s);
    s.row=null;s.index=0;
    s.panel.classList.add('wx-no-data');
    if (s.tab==='details') mode(s,'live');
    if (s.tab==='keepsake') sharingState(s);
    const hour=Number(scenes().now().slice(11,13));
    s.scene=scenes().normalize({hour,season:BlogAppearance.current});
    paint(s);
  }
  async function fetchWeather(s) {
    if (s.fetching || document.hidden || s.mode!=='follow') return;
    clearTimeout(s.timerRefresh);
    // 已选好要寄的画面时，等离开编辑页再刷新。
    if (s.tab==='keepsake' && s.row && !s.folded) return;
    if (Date.now()<s.nextFetch) {
      s.timerRefresh=setTimeout(()=>fetchWeather(s),s.nextFetch-Date.now());
      return;
    }
    if (s.data && Date.now()-Date.parse(s.data.observedAt+'+08:00')>6*3600000) {
      trimCache(s);offline(s);
    }
    s.fetching=true;
    el('retry').disabled=true;
    try {
      const {data}=await requestJson(API_BASE+'/api/v1/weather/hangzhou',{timeout:12000,signal:s.controller.signal});
      if (s!==session) return;
      if (s.tab==='keepsake' && s.row && !s.folded) {s.nextFetch=0;return;}
      if (!data?.current?.time || !Array.isArray(data.hourly) || !Array.isArray(data.daily)) throw Error();
      s.data=data;s.failed=false;
      s.nextFetch=Date.now()+(data.stale?120000:1800000);
    } catch {
      if (s!==session) return;
      if (s.tab==='keepsake' && s.row && !s.folded) {s.nextFetch=0;return;}
      s.failed=true;
      trimCache(s);
      s.nextFetch=Date.now()+120000;
    } finally {s.fetching=false;if(s===session) el('retry').disabled=false;}
    el('error').hidden=!s.failed;
    s.panel.classList.toggle('wx-no-data',!s.data);
    if (s.data) byHour(s);
    if (s.mode==='follow') {
      if (s.data) {
        const target=s.index?s.data.hourly.findIndex(row=>row.time===s.row?.time)+1:0;
        if (target===0 && s.index) stop(s);
        selectHour(s,target);
      } else offline(s);
      s.timerRefresh=setTimeout(()=>fetchWeather(s),Math.max(1000,s.nextFetch-Date.now()));
    }
  }
  function fullscreen(s,value) {
    s.full=value;
    el('walker').classList.remove('wx-moving');
    s.shell.classList.toggle('wx-full',value);
    el('return').hidden=!value;
    effects(s);
    (value?el('return'):el('full')).focus({preventScroll:true});
  }
  function fold(s,collapsed) {
    stop(s);
    if (s.full) fullscreen(s,false);
    const compact=el('compact');
    el('tools').hidden=collapsed;compact.hidden=!collapsed;
    s.folded=collapsed;
    s.panel.classList.toggle('weather-folded',collapsed);
    if (collapsed) {
      if (s.mode==='follow') {
        if (s.index) selectHour(s,0);
        fetchWeather(s);
      }
      body.append(s.panel);
      s.shell.close();
      if (!s.resuming) el('expand').focus({preventScroll:true});
    } else {
      s.shell.append(s.panel);
      s.shell.showModal();
      el('fold').focus({preventScroll:true});
    }
    LttoPlay.syncBackground?.();
    atmospheric(s);remember(s);
  }
  function season(s,key) {
    // 只有用户主动点四季预览才触碰原有外观。实时数据和时钟都不改它。
    s.preview=true;
    BlogAppearance.apply(key,false);
    s.preview=false;
    custom(s,scenes().preset(({spring:14,summer:0,autumn:15,winter:9,art:1})[key],key));
  }
  function bind(s) {
    const {signal}=s.controller;
    const S=scenes();
    el('close').onclick=el('mini-close').onclick=()=>close();
    el('audio').onclick=()=>sound(s);
    el('fold').onclick=el('read').onclick=()=>fold(s,true);
    el('expand').onclick=()=>fold(s,false);
    el('full').onclick=()=>fullscreen(s,true);
    el('return').onclick=()=>fullscreen(s,false);
    el('page').onclick=()=>{
      s.page=!s.page;pressed('page',s.page);
      el('read').textContent=s.page?'收起看博客 ↓':'仅收起窗口 ↓';
      atmospheric(s);remember(s);
    };
    el('walker').onclick=()=>{
      if (s.panel.classList.contains('wx-paused')) return;
      el('walker').classList.add('wx-moving');
      el('walker').classList.toggle('wx-walking');
      if (s.scene.snow||s.scene.cover) cue(s,'footsteps-snow');
    };
    el('walker').ontransitionend=()=>el('walker').classList.remove('wx-moving');
    el('follow').onclick=live.bind(null,s);
    el('retry').onclick=()=>{s.nextFetch=0;live(s);};
    el('mix').onclick=()=>custom(s,s.scene,s.mode==='custom'?el('preset').value:'');
    el('book').onclick=()=>{stop(s); mode(s,'keepsake');};
    el('detail').onclick=()=>{stop(s);mode(s,s.tab==='details'?'live':'details');};
    el('back').onclick=()=>mode(s,'live');
    el('play').onclick=()=>run(s);
    el('now').onclick=()=>live(s);
    el('seek').oninput=e=>{stop(s);selectHour(s,e.target.valueAsNumber);};
    for (const dir of ['left','right']) el(dir).onclick=()=>{
      const track=el('hours');
      track.scrollBy({left:(dir==='left'?-1:1)*track.clientWidth,behavior:s.motion.matches?'instant':'smooth'});
    };
    el('time').oninput=e=>{
      const hour=e.target.valueAsNumber;
      custom(s,{...s.scene,hour,daylight:S.light(hour)});
    };
    el('preset').onchange=e=>{
      if(e.target.value==='')return;
      const i=+e.target.value;
      custom(s,S.preset(i,s.scene.season),i);
    };
    el('random').onclick=()=>{
      const i=Math.floor(Math.random()*S.presets.length);
      custom(s,{...S.preset(i,s.scene.season),direction:Math.round(Math.random()*360)},i);
    };
    el('clear').onclick=()=>{
      el('glass').checked=el('magic').checked=false;
      custom(s,S.normalize({season:s.scene.season,hour:s.scene.hour}));
    };
    el('sound').onchange=e=>custom(s,{...s.scene,sound:e.target.value},el('preset').value);
    for(const field of s.sliders) field.oninput=()=>custom(s,{...s.scene,[field.dataset.element]:field.valueAsNumber});
    for(const item of s.seasons) item.onclick=()=>season(s,item.dataset.weatherSeason);
    for(const group of s.panel.querySelectorAll('[data-group]')) group.onclick=()=>{
      for(const b of s.panel.querySelectorAll('[data-group]')) b.setAttribute('aria-pressed',String(b===group));
      for(const box of s.panel.querySelectorAll('[data-faders]')) box.hidden=box.dataset.faders!==group.dataset.group;
    };
    for(const key of ['magic','glass','flash']) el(key).onchange=()=>{
      s.flash=el('flash').checked; custom(s,s.scene,el('preset').value);
    };
    bindSharing(s);
    s.shell.oncancel=e=>{e.preventDefault();if (s.full) fullscreen(s,false);else close();};
    s.shell.onclick=e=>{if(e.target===s.shell)fold(s,true);};
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape' && s.folded && !body.classList.contains('dialog-open') && !document.querySelector('dialog[open]')) close();
    },{signal});
    document.addEventListener('visibilitychange',()=>{
      if (document.hidden) {stop(s);silence(s);closePendingAudio(s);s.engine?.pause('hidden');}
      else fetchWeather(s);
    },{signal});
    document.addEventListener('appearance-changed',()=>{
      if (s.preview) return;
      s.original=BlogAppearance.current;
      if (s.tab==='keepsake' && !s.folded) return;
      if (s.mode==='follow'&&s.data) selectHour(s,s.index);
      else if (s.mode!=='card') {s.scene={...s.scene,season:s.original};paint(s);}
    },{signal});
    document.addEventListener('summer-scene-changed',()=>syncSound(s),{signal});
    s.motion.addEventListener('change',()=>effects(s),{signal});
    s.observer=new MutationObserver(()=>{
      if (body.classList.contains('vocab-focus-mode')) {close();return;}
      effects(s);
    });
    s.observer.observe(body,{attributes:true,attributeFilter:['class']});
    window.addEventListener('pagehide',()=>close(true),{signal});
  }
  function open(options={}) {
    const {onClose,season:key,resume,postcard,cardHash}=options;
    // 已打开的旧版博客入口只加载 weather.js。补齐湖景依赖，不强制刷新未保存的页面。
    if (!window.LttoWeatherScenes || !window.LttoWeatherFX) {
      pendingOpen=options;
      Promise.all([import('./weather-scenes.js'),import('./weather-effects.js')]).then(()=>{
        if (pendingOpen!==options) return;
        pendingOpen=null;
        open(options);
      }).catch(()=>{
        if (pendingOpen!==options) return;
        pendingOpen=null;
        onClose?.();
        LttoPlay.notify('天气窗未能载入，请稍后再试。');
      });
      return;
    }
    if (session) {
      if (session.folded) fold(session,false);
      if (Object.hasOwn(scenes().seasons,key)) season(session,key);
      return;
    }
    const prior=resume?stored(activeKey,'sessionStorage'):null;
    const s=session={onClose,cardHash,controller:new AbortController(),motion:matchMedia('(prefers-reduced-motion: reduce)'),
      original:BlogAppearance.current, nextFetch:0, page:true, flash:prior?.flash!==false, mode:'follow',
      scene:scenes().normalize({hour:12,season:BlogAppearance.current}), index:0, resuming:!!prior};
    const panel=s.panel=document.createElement('aside'),sky=s.sky=document.createElement('div'),shell=s.shell=document.createElement('dialog');
    shell.id='weather-shell';shell.setAttribute('aria-labelledby','weather-title');
    panel.id='weather-panel';panel.setAttribute('aria-label','时间与天气');
    panel.innerHTML=controls();
    sky.id='weather-sky';sky.setAttribute('aria-hidden','true');
    const canvas=document.createElement('canvas');sky.append(canvas);
    shell.append(panel);body.append(sky,shell);
    s.sliders=[...panel.querySelectorAll('[data-element]')];
    s.seasons=[...panel.querySelectorAll('[data-weather-season]')];
    el('flash').checked=s.flash;
    panel.classList.add('wx-no-data');
    s.fx=window.LttoWeatherFX.create({sky:canvas,lake:el('lake'),signal:s.controller.signal,onThunder(){
      if (!s.engine?.desired || s.scene.sound!=='auto') return;
      silence(s);
      s.thunder=setTimeout(()=>{if(session===s&&s.scene.lightning&&s.flash)cue(s,'thunder');},950+Math.random()*1450);
    }});
    bind(s);
    s.folded=!!prior;
    if (postcard) {
      s.mode='card';s.scene=scenes().normalize(postcard.scene);
      el('message').textContent=postcard.text;
      el('text').value=postcard.text;
      mode(s,'keepsake');paint(s);
    } else if (prior?.custom) custom(s,scenes().normalize(prior.custom));
    else if (Object.hasOwn(scenes().seasons,key)) season(s,key);
    else live(s);
    fold(s,!!prior);
    s.resuming=false;
  }
  function close(leaving=false) {
    pendingOpen=null;
    const s=session;
    if (!s) return;
    session=null;
    if (leaving) remember(s);
    else {
      try {sessionStorage.removeItem(activeKey);}catch {}
      if (s.cardHash && location.hash===s.cardHash) history.replaceState(history.state,'',location.pathname+location.search);
    }
    stop(s);silence(s);
    s.observer.disconnect();s.controller.abort();s.fx.destroy();
    clearTimeout(s.mixTimer);clearTimeout(s.timerRefresh);clearTimeout(s.persist);
    closePendingAudio(s);s.engine?.destroy();
    s.shell.close();s.panel.remove();s.shell.remove();s.sky.remove();
    if (BlogAppearance.current!==s.original) BlogAppearance.apply(s.original,false);
    LttoPlay.syncBackground?.();s.onClose?.();
  }
  window.LttoWeather=Object.freeze({open,close,get active(){return !!session;}});
})();
