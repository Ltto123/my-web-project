/* 地图只读取已知的访问时间。游戏的分数、存档和最近游玩记录由各游戏自己管理。 */
(() => {
  'use strict';
  const pages = [
    ['home', '文章', '/#journal'], ['personal', '个人动态', '/personal'],
    ['library', '资源库', '/library'], ['vocab', '背单词', '/vocab'],
    ['herb', '中药识别', '/herb'], ['lab', '休闲区', '/lab']
  ];
  const tools = [
    ['physics', '拆开网页'], ['weather', '调天气'], ['card', '明信片'],
    ['fog', '雾面玻璃'], ['cat', '网页小猫'], ['pixel', '像素小人'],
    ['inspect', '开发视图'], ['terminal', '命令行'], ['history', '建站史']
  ];
  const games = [
    ['tree', '心愿圣诞树'], ['garden', '像素小院'], ['sand', '沙粒实验'], ['sound', '调配声音'],
    ['pelican', '鹈鹕骑行'], ['minesweeper', '扫雷'], ['2048', '2048'],
    ['snake', '贪吃蛇'], ['breakout', '打砖块'], ['stack', '叠高塔']
  ].map(([id, label]) => [id, label, '/games/' + id + '/index.html']);
  const lanes = [['栏目', pages], ['互动', tools], ['休闲', games]];
  const resetKey = 'ltto.trail.cleared';
  const visitPrefix = 'ltto.visit.';
  const recentPrefix = 'ltto.arcade.meta.v2.recent.';
  const formatter = new Intl.DateTimeFormat('zh-CN', { month:'short', day:'numeric', hour:'2-digit', minute:'2-digit' });

  // 日期来自版本历史，最后一列为对应提交，供维护时核对。浏览器无需请求 Git 服务。
  const milestones = [
    ['2026-12-13', '声音、沙粒和像素小院', '可以把雨声、海浪和炉火混在一起，也能堆沙、布置小院。', '调配声音', '/games/sound/index.html', '208b7b0'],
    ['2026-10-28', '六款小游戏', '扫雷、鹈鹕骑行、2048、贪吃蛇、打砖块和叠高塔都能在浏览器里玩。', '挑个游戏', '/lab#game-directory', '9c264da'],
    ['2026-10-24', '四季换装', '更新了四季的风景和冬天的炉火。现在可以从“外观”切换季节。', '看首页', '/', 'b0630b6'],
    ['2026-07-07', '开始背单词', '有了单词集和学习卡片，可以按自己的进度复习。', '去背单词', '/vocab', '6abee7d'],
    ['2026-06-17', '中药识别', '上传一张药材照片，就能查看模型给出的候选名称。', '打开识别页', '/herb', '58f854a'],
    ['2026-06-14', '资源可以预览了', '下载前先打开预览，看看文件里有什么。', '浏览资源库', '/library', 'd3af069'],
    ['2026-06-05', '有了个人动态', '除了长文章，也能用照片和短文字记录日常。', '看个人动态', '/personal', 'e3e7c35'],
    ['2026-06-03', '能搜文章了', '输入关键词就能找文章，打开正文可以点赞、评论。', '搜文章', '/#journal', 'c6c54b7'],
    ['2026-05-31', '博客起步', '搭好了网站的第一版，建起保存文章和用户信息的数据库。', '回首页', '/', '709e605']
  ];

  function timeline(dialog) {
    const list = document.createElement('div');
    list.className = 'trail-timeline';
    for (const [date, title, copy, label, href, commit] of milestones) {
      const item = document.createElement('details');
      item.name = 'ltto-milestones';
      item.dataset.commit = commit;
      item.open = !list.childElementCount;
      item.innerHTML = '<summary><time datetime="' + date + '">' + date + '</time><strong>' + title +
        '</strong></summary><div><p>' + copy + '</p><a href="' + href + '">' + label + ' →</a></div>';
      list.append(item);
    }
    dialog.append(list);
  }

  function stamp(key) {
    const date = Number(safeStorage.getItem(key));
    return Number.isSafeInteger(date) && date > 0 && date <= Date.now() ? date : 0;
  }

  function map(dialog) {
    const map = dialog.querySelector('.trail-map');
    const status = dialog.querySelector('.trail-progress');
    const clear = dialog.querySelector('.trail-clear');
    const confirm = dialog.querySelector('.trail-ask');
    let nextTool;
    let places;
    function draw() {
      map.replaceChildren();
      places = [];
      const reset = stamp(resetKey);
      for (const [name, entries] of lanes) {
        const lane = document.createElement('section');
        lane.innerHTML = '<h3>' + name + '</h3>';
        for (const [id, label, url] of entries) {
          const when = stamp((entries === games ? recentPrefix : visitPrefix) + id);
          const visited = when > reset;
          const stop = document.createElement(url ? 'a' : 'button');
          if (url) stop.href = url;
          else { stop.type = 'button'; stop.dataset.action = id; }
          stop.textContent = label;
          stop.dataset.stop = id;
          stop.classList.toggle('visited', visited);
          stop.title = (LttoPlay.names[id] || label) + (visited ? '，上次访问 ' + formatter.format(when) : '，还没去过');
          stop.setAttribute('aria-label', stop.title);
          lane.append(stop);
          places.push({ id, label, stop, at:visited ? when : 0 });
        }
        map.append(lane);
      }
      const seen = places.filter(place => place.at).sort((a,b) => b.at - a.at);
      const count = seen.length;
      status.textContent = '去过 ' + count + ' / ' + places.length + ' 处';
      const recent = dialog.querySelector('.trail-recent');
      recent.textContent = count ? '最近打开 · ' + seen[0].label + ' · ' + formatter.format(seen[0].at) : '点一个名字，去看看吧。';
      clear.disabled = !count;
    }
    dialog.addEventListener('click', event => {
      const action = event.target.closest('[data-action]');
      if (action) {
        nextTool = action.dataset.action;
        dialog.close();
      } else if (event.target.closest('.trail-random')) {
        const other = places.filter(place => place.id !== document.body.dataset.page);
        const unvisited = other.filter(place => !place.at);
        const pool = unvisited.length ? unvisited : other;
        pool[Math.floor(Math.random() * pool.length)].stop.click();
      } else if (event.target === clear) {
        clear.hidden = true;
        confirm.hidden = false;
        confirm.querySelector('button').focus();
      } else if (event.target.closest('.trail-ask button')) {
        if (event.target.hasAttribute('data-confirm')) {
          for (const [id] of [...pages, ...tools, ['trail']]) safeStorage.removeItem(visitPrefix + id);
          safeStorage.setItem(resetKey, String(Date.now()));
          draw();
        }
        confirm.hidden = true;
        clear.hidden = false;
        (clear.disabled ? dialog.querySelector('.trail-random') : clear).focus();
      } else if (event.target.closest('a') && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) {
        dialog.close();
      }
    });
    dialog.addEventListener('close', () => {
      if (nextTool) LttoPlay.open(nextTool);
    }, { once:true });
    draw();
  }

  function open({id, onClose}) {
    const history = id === 'history';
    const dialog = LttoPlay.dialog(LttoPlay.names[id], id, history ? '' :
      '<div class="trail-overview"><div role="status"><strong class="trail-progress"></strong><p class="trail-recent"></p></div>' +
      '<button class="trail-random" type="button">随机去一处 ↗</button></div>' +
      '<div class="trail-map"></div>' +
      '<div class="trail-footer"><p>实心点表示来过。足迹只存在当前浏览器。</p>' +
      '<button class="trail-clear" type="button">清空足迹</button>' +
      '<div class="trail-ask" hidden><p>清空这张地图？游戏记录和存档都会保留。</p>' +
      '<button type="button">取消</button><button type="button" data-confirm>确认清空</button></div></div>');
    dialog.addEventListener('close', () => onClose?.(), { once:true });
    if (history) {
      timeline(dialog);
      dialog.addEventListener('click', event => {
        if (event.target.closest('a') && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)) dialog.close();
      });
    } else map(dialog);
  }

  window.LttoTrail = Object.freeze({ open });
})();
