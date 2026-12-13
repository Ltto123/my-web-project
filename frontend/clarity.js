// 保留原搜索框和事件，在两种版式之间只移动节点。
(() => {
  const nav = document.getElementById('main-nav');
  const opener = document.getElementById('section-toggle');
  const header = opener.closest('header');
  const mobile = matchMedia('(max-width: 979px)');
  function menu(expanded) {
    opener.setAttribute('aria-expanded', String(expanded));
    opener.textContent = expanded ? '收起栏目' : '全部栏目';
    nav.classList.toggle('menu-open', expanded);
  }
  opener.addEventListener('click', () => menu(!nav.classList.contains('menu-open')));
  document.addEventListener('click', event => {
    if (nav.classList.contains('menu-open') && !opener.contains(event.target)) menu(false);
  });
  document.addEventListener('focusin', event => {
    if (!header.contains(event.target) && nav.classList.contains('menu-open')) menu(false);
  });
  header.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav.classList.contains('menu-open')) {
      event.preventDefault();
      event.stopPropagation();
      menu(false);
      opener.focus();
    }
  });
  mobile.addEventListener('change', () => menu(false));
  const main = document.getElementById('main-content');
  const search = document.querySelector('#journal > .search-bar');
  const marker = document.createComment('search-position');
  const art = document.createElement('img');
  const cover = document.createElement(search ? 'section' : 'div');
  cover.className = search ? 'plain-cover' : 'plain-strip';
  art.className = 'plain-landscape';
  art.alt = '';
  art.width = 1536;
  art.height = 1024;
  if (search) {
    search.before(marker);
    cover.innerHTML = '<div class="plain-cover-text"><h1><em>Ltto</em> 的博客</h1></div>';
    main.prepend(cover);
  } else {
    main.before(cover);
  }
  const picture = document.createElement('div');
  picture.className = 'plain-picture';
  picture.append(art);
  cover.append(picture);
  if (search) {
    const destinations = document.createElement('div');
    destinations.className = 'plain-summer';
    destinations.setAttribute('role', 'group');
    destinations.setAttribute('aria-label', '切换夏季风景');
    destinations.innerHTML = '<button type="button" data-destination-choice="sea">去看海</button><button type="button" data-destination-choice="meadow">去那拉提</button>';
    destinations.addEventListener('click', event => {
      const scene = event.target.closest('button')?.dataset.destinationChoice;
      if (scene) BlogAppearance.selectScene(scene);
    });
    picture.append(destinations);
  }
  function refresh() {
    cover.hidden = !UIcopy.plain;
    if (search) {
      if (UIcopy.plain && !cover.contains(search)) cover.firstElementChild.append(search);
      if (!UIcopy.plain && cover.contains(search)) marker.after(search);
    }
    picture.querySelectorAll('[data-destination-choice]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.destinationChoice === BlogAppearance.summerScene));
    });
    if (UIcopy.plain && art.getAttribute('src') !== BlogAppearance.cover) {
      art.src = BlogAppearance.cover;
    }
  }
  document.addEventListener('copy-changed', refresh);
  document.addEventListener('appearance-changed', refresh);
  document.addEventListener('summer-scene-changed', refresh);
  refresh();
})();
