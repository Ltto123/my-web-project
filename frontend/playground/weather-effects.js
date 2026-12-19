/* 湖景和整页共用一只时钟、一阵风。所有坐标以 CSS 像素计，画布本身按设备预算缩放。 */
(() => {
  'use strict';
  if (window.LttoWeatherFX) return;
  const TAU = Math.PI * 2;
  const clip = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
  const mod = (v, width) => v - Math.floor(v / width) * width;
  const seed = i => mod(Math.sin(i * 27.43 + 813.4) * 6601.512, 1);
  const levels = 'sun cloud sunset stars moon rainbow rain snow cover wind fog haze lightning leaves petals aurora meteors flies lanterns dust blueSnow lotus'.split(' ');
  const edgesSelector = [
    '.blog-header .toggle-btn', '.blog-header .logo', '.blog-header .nav-link', '.play-quick button',
    '.hero-wordmark', '.plain-landscape', '.blog-card', '.lab-game', '.botanical-workbench',
    '.vocab-set-card', '.world-link', '.resource-card', '.personal-card', '.publish-form-container'
  ].join(',');
  const particles = Array.from({length: 260}, (_, i) => ({
    u: seed(i), v: seed(i + 400), z: seed(i + 800), phase: seed(i + 1200) * TAU
  }));
  const dot = (c, x, y, r) => {
    c.moveTo(x + r, y);
    c.arc(x, y, r, 0, TAU);
  };
  function oval(c, x, y, rx, ry, color, rotation = 0) {
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(x, y, rx, ry, rotation, 0, TAU);
    c.fill();
  }
  function path(c, points) {
    c.beginPath();
    c.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.stroke();
  }
  function wash(c, w, h, stops) {
    const gradient = c.createLinearGradient(0, 0, 0, h);
    for (const [y, color] of stops) gradient.addColorStop(y, color);
    c.fillStyle = gradient;
    c.fillRect(0, 0, w, h);
  }

  // 边缘模糊的小贴图只生成一次，避免大半径滤镜和整屏离屏缓冲。
  function texture(name) {
    const cloud = name === 'cloud';
    const tile = document.createElement('canvas');
    tile.width = cloud ? 256 : 72;
    tile.height = cloud ? 96 : 72;
    const c = tile.getContext('2d');
    if (!c) return tile;
    if (cloud) {
      for (let i = 0; i < 65; ++i) {
        const {u, v, z} = particles[i];
        const ry = 4 + z * 13 * Math.sin(u * Math.PI);
        const depth = 11 + 37 * v * (.7 + .3 * Math.cos(u * 13));
        oval(c, 34 + u * 188, 66 - depth * Math.sin(u * Math.PI),
          12 + z * 18, ry, 'rgba(252,249,244,.16)');
      }
      const shade = c.createLinearGradient(0, 12, 0, 91);
      shade.addColorStop(0, 'rgb(255,254,245)');
      shade.addColorStop(.69, 'rgb(214,224,233)');
      shade.addColorStop(1, 'rgb(146,164,185)');
      c.globalCompositeOperation = 'source-in';
      c.fillStyle = shade;
      c.fillRect(0, 0, tile.width, tile.height);
    } else if (name === 'violet' || name === 'jade') {
      const g = c.createLinearGradient(0, 0, 0, 72);
      g.addColorStop(0,'rgba(112,130,255,0)');
      g.addColorStop(.48, name === 'violet' ? 'rgba(157,146,255,.27)' : 'rgba(110,215,255,.28)');
      g.addColorStop(.68, name === 'violet' ? 'rgba(137,195,255,.61)' : 'rgba(123,251,212,.81)');
      g.addColorStop(1, 'rgba(145,255,219,0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 72, 72);
      c.globalCompositeOperation = 'destination-in';
      const taper = c.createLinearGradient(0, 0, 72, 0);
      taper.addColorStop(0, 'rgba(0,0,0,0)');
      taper.addColorStop(.5, 'black');
      taper.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = taper;
      c.fillRect(0, 0, 72, 72);
    } else {
      const color = {
        mist: '245,250,252', shadow: '38,56,85', sun: '255,213,124',
        cyan: '129,225,255', gold: '255,230,129', green: '219,255,138'
      }[name];
      const g = c.createRadialGradient(36, 36, 0, 36, 36, 36);
      g.addColorStop(0, 'rgb(' + color + ')');
      g.addColorStop(.34, 'rgba(' + color + ',.53)');
      g.addColorStop(1, 'rgba(' + color + ',0)');
      c.fillStyle = g;
      c.fillRect(0, 0, 72, 72);
    }
    return tile;
  }
  function create({sky, lake, signal, onThunder}) {
    const controller = new AbortController(), opts = {signal: controller.signal, passive: true};
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const compact = matchMedia('(max-width: 700px)');
    const textures = new Map();
    const sheets = [sky, lake].map((canvas, i) => ({
      canvas, c: canvas.getContext('2d'), scene: i === 1, w: 0, h: 0, visible: false, density: 1
    }));
    const pane = sheets[1], sheet = sheets[0];
    const initialTouch = lake.style.touchAction;
    let a = null, t = 0, breeze = 0, draft = 0, gust = 0, heading = 0;
    let frame = 0, last = 0, dirty = true, resized = true, stopped = false;
    let cover = 0, edges = null, snowman = 0, nextBolt = 0, bolt = null, cooldown = 0;
    let pointer = null, hold = null, timer = 0, rainCloud = null, tap = null;
    const wipes = [], rings = [], spray = [];
    function stamp(c, key, x, y, w, h, opacity) {
      if (opacity <= .002) return;
      if (!textures.has(key)) textures.set(key, texture(key));
      const alpha = c.globalAlpha;
      c.globalAlpha = alpha * clip(opacity);
      c.drawImage(textures.get(key), x - w / 2, y - h / 2, w, h);
      c.globalAlpha = alpha;
    }
    function resize(s) {
      const {canvas, c, scene} = s;
      const w = canvas.clientWidth, h = canvas.clientHeight;
      s.visible = !!c && (scene || a.page) && w > 1 && h > 1;
      if (!s.visible) {
        if (s.w) canvas.width = canvas.height = 1;
        s.w = s.h = 0;
        return;
      }
      const budget = compact.matches ? 440000 : scene ? 830000 : 1150000;
      const scale = Math.min(devicePixelRatio || 1, scene ? 1.65 : 1.35, Math.sqrt(budget / (w * h)));
      const width = Math.max(1, Math.floor(w * scale)), height = Math.max(1, Math.floor(h * scale));
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      c.setTransform(width / w, 0, 0, height / h, 0, 0);
      s.w = w;
      s.h = h;
      s.density = clip(Math.sqrt(w * h) / (scene ? 610 : 830), .32, 1);
    }

    function skyLight({c, w, h, scene}) {
      const day = a.daylight, strength = scene ? 1 : .45;
      if (a.sunset) {
        c.globalAlpha = a.sunset * strength;
        wash(c, w, h, [[0, 'rgba(112,83,167,.19)'], [.34, 'rgba(245,112,110,.36)'],
          [.55, 'rgba(255,184,84,.55)'], [.78, 'rgba(255,178,107,.18)'], [1, 'rgba(250,127,73,0)']]);
        c.globalAlpha = 1;
      }
      if (a.aurora) {
        // 柔软的光帘，沿水平方向缓慢起伏并随风摆动。
        for (let j = 0; j < 2; ++j) {
          const columns = compact.matches ? 68 : 108;
          const width = w / columns;
          for (let i = 0; i < columns; ++i) {
            const u = i / columns;
            const rise = Math.sin(7 * u + .42 * t + 2 * j) * .09 + Math.cos(16 * u - .27 * t) * .031;
            const intensity = .72 + particles[i].z * .26;
            stamp(c, j ? 'violet' : 'jade', w * u + width / 2, h * (.09 + rise + j * .067),
              width * 2.3, h * (.42 + .08 * intensity), intensity * a.aurora * (scene ? .79 : .31));
          }
        }
      }
      if (a.stars) {
        c.fillStyle = c.strokeStyle = 'rgb(255,253,231)';
        c.lineWidth = 1;
        for (let i = 0; i < a.stars * (scene ? 95 : 69); i++) {
          const {u, v, z, phase} = particles[150 + i];
          const x = u * w, y = v * h * (scene ? .42 : 1);
          c.globalAlpha = (.65 + .32 * Math.sin(t * 1.9 + phase)) * strength;
          c.beginPath(); dot(c, x, y, .32 + z); c.fill();
          if (z > .93) { path(c, [x - 3, y, x + 3, y]); path(c, [x, y - 3, x, y + 3]); }
        }
      }
      c.globalAlpha = 1;
      const moon = a.moon > a.sun;
      const power = Math.max(a.moon, a.sun);
      if (power) {
        const arc = clip(moon ? mod(a.hour - 18, 24) / 12 : (a.hour - 6) / 12);
        const x = w * (scene ? .31 + .17 * arc : .24 + .63 * arc);
        const y = h * (.34 - .158 * Math.sin(arc * Math.PI));
        const r = clip(Math.min(h * .057, w * .031), 8, 33);
        const glow = moon ? 'mist' : 'sun';
        stamp(c, glow, x, y, scene ? r * 12 : w, scene ? r * 12 : h, power * (scene ? .83 : .38));
        if (scene) {
          c.globalAlpha = power;
          oval(c, x, y, r, r, moon ? 'rgb(239,250,253)' : 'rgb(255,250,207)');
          if (moon) oval(c, x - r * .29, y + r * .22, r * .36, r * .28, 'rgba(150,180,207,.21)');
          c.fillStyle = moon ? 'rgb(221,240,255)' : 'rgb(255,232,155)';
          for (let i = 0; i < 52; ++i) {
            const {u, v, phase} = particles[i];
            c.globalAlpha = power * (.38 + .29 * Math.sin(t * 2 + phase));
            c.fillRect(x + (v - .5) * r * (1 + u * 5), h * (.68 + .32 * u), 3 + u * r, 1.15);
          }
        } else if (!moon) {
          for (let i = 0; i < 4; i++) {
            const f = .16 * i + .1 + .019 * Math.cos(t * .35 + i), size = w * (.013 + i * .017);
            stamp(c, glow, x - f * w * .29, y + h * f, size, size, power * .28);
          }
        }
        c.globalAlpha = 1;
      }
      if (a.cloud) {
        for (let i = 0; i < 4 + a.cloud * 5; ++i) {
          const {u, v, z} = particles[27 + i];
          const size = w * (scene ? .32 + z * .33 : .66 + z * .55);
          const x = mod(u * w * 1.7 + (t * 1.7 + breeze * .13) * (z + .44), w + size) - size / 2;
          if (scene) stamp(c, 'cloud', x, h * (.06 + v * .23), size, size * .31, a.cloud * (.24 + day * .72));
          else stamp(c, 'shadow', x, h * v, size, h * .84, a.cloud * .16);
        }
      }
      if (a.rainbow) {
        c.save();
        c.translate(w * .53, h * .68);
        c.scale(w, h);
        c.lineWidth = .009;
        c.globalAlpha = a.rainbow * (scene ? .42 : .13);
        ['245,111,102','254,177,98','255,234,132','116,223,163','123,203,242','141,145,228','181,146,220']
          .forEach((color, i) => {
            c.strokeStyle = 'rgb(' + color + ')';
            c.beginPath();
            c.arc(0, 0, .43 - i * .008, Math.PI + .23, TAU - .23);
            c.stroke();
          });
        c.restore();
      }
    }

    function mist({c, w, h, scene}) {
      if (a.haze) {
        c.globalAlpha = a.haze * (scene ? .81 : .16);
        wash(c, w, h, [[0, 'rgb(201,185,163)'], [.52, 'rgb(213,202,185)'], [1, 'rgba(198,182,157,.28)']]);
      }
      c.globalAlpha = 1;
      if (a.fog) {
        const opacity = a.fog * (scene ? 1 : .22);
        c.globalAlpha = opacity;
        wash(c, w, h, [[0, 'rgba(234,241,244,.28)'], [.52, 'rgba(240,245,247,.9)'], [1, 'rgba(240,242,242,.08)']]);
        c.globalAlpha = 1;
        for (let i = 0; i < 5; ++i) {
          const {u, v, z} = particles[10 + i];
          const x = mod(w * u * 2 + (t * 9 + breeze * .075) * (z + .5), w * 2) - w * .5;
          stamp(c, 'mist', x, h * (scene ? .43 + v * .24 : v), w * 1.2, h * (.16 + z * .3), opacity * .89);
        }
      }
      if (!scene) return;
      if (a.fogGlass) {
        c.fillStyle = 'rgba(223,231,232,.52)';
        c.fillRect(0, 0, w, h);
        c.beginPath();
        for (const {u, v, z} of particles) dot(c, u * w, v * h, .52 + 2.1 * z ** 5);
        c.fillStyle = 'rgba(175,190,197,.36)';
        c.fill();
        c.translate(-.5, -.8);
        c.fillStyle = 'rgba(255,255,255,.53)';
        c.fill();
        c.translate(.5, .8);
      }
      if ((a.fog || a.fogGlass) && wipes.length) {
        c.save();
        c.globalCompositeOperation = 'destination-out';
        c.lineCap = 'round';
        c.lineWidth = clip(w * .065, 25, 60);
        c.strokeStyle = 'black';
        for (const mark of wipes) {
          c.globalAlpha = clip((mark.until - t) / 3);
          path(c, mark.points);
        }
        c.restore();
      }
    }

    function glints({c, w, h, density, scene}) {
      if (a.meteors) {
        c.save();
        c.lineCap = 'round';
        for (let i = 0; i < a.meteors * 7; ++i) {
          const {u, v, z} = particles[i];
          const p = mod(t + 4 * u, 7.8 - 4 * a.meteors);
          if (p > 1.5) continue;
          const x = (.26 + v * .83 - p * .35) * w, y = (z * .1 + .22 * p) * h;
          const g = c.createLinearGradient(x, y, x + w * .13, y - h * .09);
          g.addColorStop(0, 'rgb(254,254,242)');
          g.addColorStop(1, 'rgba(178,224,252,0)');
          c.globalAlpha = Math.sin(p * Math.PI / 1.5) * (scene ? .96 : .60);
          c.strokeStyle = g;
          c.lineWidth = 2;
          path(c, [x, y, x + w * .13, y - h * .09]);
          stamp(c, 'mist', x, y, 10, 10, 1);
        }
        c.restore();
      }
      if (a.dust || a.flies) {
        for (let i = 0; i < (a.dust * 78 + a.flies * 29) * density; i++) {
          const {u, v, z, phase} = particles[70 + i];
          const fly = i < a.flies * 29 * density;
          const x = mod(w * u + (fly ? 25 : 6) * Math.sin(t * .9 + phase) + breeze * .21, w);
          const y = fly ? h * (.47 + .51 * v) + 19 * Math.sin(phase + t) :
            mod(h * v - t * (7 + z * 16), h);
          const r = fly ? 9 + z * 14 : 5 + z * 6;
          c.globalAlpha = (.6 + .37 * Math.sin(t * (1.8 + z) + phase)) * (scene ? 1 : .71);
          stamp(c, fly ? 'green' : 'gold', x, y, r, r, 1);
          oval(c, x, y, 1 + z, 1 + z, fly ? 'rgb(247,255,184)' : 'rgb(255,226,131)');
        }
        c.globalAlpha = 1;
      }
      const n = Math.ceil(a.lotus * 8 * density), skyLights = Math.ceil(a.lanterns * 12 * density);
      for (let i = 0; i < n + skyLights; ++i) {
        const floating = i < n;
        const {u, v, z, phase} = particles[100 + (floating ? i : i - n + 16)];
        const x = mod((w + 48) * u + breeze * (floating ? .05 : .13), w + 48) - 24;
        const y = floating ? h * (scene && w/h<=.9 ? .72+v*.115 : .72 + v * .22) + Math.sin(t + phase) * 1.5 :
          mod((h + 40) * v - t * (4 + z * 11), h + 40) - 20;
        const size = scene ? 4 + z * 6 : 5 + z * 7;
        c.save();
        c.translate(x, y); c.scale(size, size);
        c.globalAlpha = scene ? .97 : .67;
        stamp(c, 'sun', 0, -.3, 5, 5, .63);
        if (floating) {
          for (let j = -2; j <= 2; ++j) {
            oval(c, j * .29, -.15, .3, .76, j % 2 ? 'rgb(253,145,136)' : 'rgb(252,181,151)', j * .57);
          }
          oval(c, 0, .19, .93, .25, 'rgb(199,73,77)');
          stamp(c, 'sun', 0, 1.24, .96, 2.7, .79);
        } else {
          c.rotate(.1 * Math.sin(phase + t * .87));
          c.fillStyle = 'rgb(240,103,48)';
          c.beginPath(); c.moveTo(-.5, .49); c.lineTo(-.77, -.87);
          c.quadraticCurveTo(0, -1.37, .77, -.87); c.lineTo(.5, .49); c.fill();
          stamp(c, 'gold', 0, .25, 1.8, 2, .95);
        }
        oval(c, 0, floating ? -.38 : .42, .29, .38, 'rgb(255,252,177)');
        c.restore();
      }
    }

    function drift({c, w, h, density, scene}) {
      // 右上角的前景柳枝，枝梢比根部更受阵风影响。
      if (scene && (a.wind || Math.abs(gust) > 5)) {
        c.save();
        const winter = a.cover >= .1 || a.season === 'winter';
        const stem = winter ? 'rgb(88,81,84)' : 'rgb(83,101,49)';
        const blade = a.season === 'autumn' ? 'rgb(218,154,64)' : a.season === 'spring'
          ? 'rgb(155,188,78)' : 'rgb(107,148,61)';
        const space = Math.min(h * .029, 19);
        c.globalAlpha = .43 + .34 * a.daylight;
        c.lineWidth = 1;
        for (let i = 0; i < 5; i++) {
          const {u, v, phase} = particles[16 + i];
          let x = w * (.61 + .076 * i), y = -3;
          const bend = heading * .0029 + a.wind * .32 * Math.cos(t * 2.6 + phase);
          for (let k = 0; k < 7 + Math.floor(u * 6); k++) {
            const angle = -.47 + .24 * v + k * .018 + bend * (.4 + k * .071);
            const nx = x + space * Math.sin(angle), ny = y + space * Math.cos(angle);
            c.strokeStyle = stem;
            path(c, [x, y, nx, ny]);
            if (!winter) {
              const side = k % 2 ? .61 : -.61;
              oval(c, nx + Math.sin(angle + side) * space * .85, ny + Math.cos(angle + side) * space * .85,
                space * .134, space, blade, -angle - side);
            } else if (a.cover) {
              c.strokeStyle = 'rgba(239,250,255,.76)';
              path(c, [x - 1, y, nx - 1, ny]);
            }
            x = nx; y = ny;
          }
        }
        c.restore();
      }
      const n = Math.ceil(a.leaves * 37 * density);
      for (let i = 0; i < n + a.petals * 48 * density; ++i) {
        const petal = i >= n;
        const {u, v, z, phase} = particles[(petal ? 60 + i - n : i) + 60];
        const p = phase + t * (.79 + z);
        const x = mod(w * u + breeze * (.5 + z) + 15 * Math.sin(p), w + 34) - 17;
        const y = mod(v * h + t * (24 + 35 * z) + 8 * Math.cos(p), h + 34) - 17;
        const size = (scene ? 3 : 3.6) + z * (petal ? 3.5 : 5);
        c.save();
        c.translate(x, y); c.rotate(p + Math.cos(p) * 1.2);
        c.scale(size, size * (.42 + Math.abs(Math.sin(p)) * .58));
        c.globalAlpha = (.5 + .47 * z) * (scene ? 1 : .81);
        c.fillStyle = petal ? (z > .5 ? 'rgb(255,186,198)' : 'rgb(245,143,166)') :
          a.season === 'autumn' ? (z > .45 ? 'rgb(207,72,38)' : 'rgb(233,154,48)') :
            (z > .55 ? 'rgb(122,156,77)' : 'rgb(114,137,90)');
        c.beginPath();
        c.moveTo(-1, .1);
        c.bezierCurveTo(-.7, -.69, .47, -.82, 1, -.11);
        if (petal) c.quadraticCurveTo(.71, .04, .87, .25);
        c.bezierCurveTo(.42, .58, -.29, .78, -1, .1);
        c.fill();
        c.strokeStyle = 'rgba(255,255,223,.54)';
        c.lineWidth = .09;
        path(c, [-.9, .15, -.1, -.02, .38, -.03]);
        c.restore();
      }
      if (a.wind > .06 || Math.abs(gust) > 10) {
        c.strokeStyle = a.daylight > .4 && !scene ? 'rgba(86,123,145,.31)' : 'rgba(239,251,255,.36)';
        c.lineWidth = 1;
        c.beginPath();
        const sign = heading < 0 ? -1 : 1;
        for (let i = 0; i < (a.wind * 18 + Math.abs(gust) / 42) * density; ++i) {
          const {u, v, z, phase} = particles[i + 13];
          const x = mod(u * w + breeze * (1.35 + z), w + 200) - 100;
          const y = mod(h * v + draft * z * .12, h) + Math.sin(phase + t) * 7;
          c.moveTo(x, y);
          c.bezierCurveTo(x + 30 * sign, y + 6, x + 57 * sign, y - 7, x + (54 + z * 55) * sign, y + 2);
        }
        c.stroke();
      }
    }

    // 雨帘按前后景分两批描画，伞面下方保留一道干燥的区域。
    function rain({c, w, h, density, scene}) {
      const cloud = scene && rainCloud;
      const amount = a.rain;
      const umbrella = scene && pointer && (amount || cloud) && !hold?.cloud;
      const radius = clip(w * .059, 23, 50);
      const px = pointer?.x, py = pointer?.y;
      const angle = heading / 750;
      const darkInk = !scene && !document.body.classList.contains('dark-theme');
      for (let j = 0; j < 2 && amount > 0; ++j) {
        c.strokeStyle = darkInk ? 'rgb(41,83,126)' : 'rgb(218,239,255)';
        c.globalAlpha = (j ? .57 : .36) * (scene ? 1 : .74);
        c.lineWidth = j ? 1.35 : .75;
        c.beginPath();
        for (let i = j; i < amount * (scene ? 240 : 193) * density; i += 2) {
          const {u, v, z} = particles[i];
          const y = mod(v * h + t * (320 + 220 * z + 120 * j), h + 40) - 20;
          const x = mod(u * w + y * angle, w + 22) - 11;
          const length = 6 + z * 10 + amount * 5;
          if (umbrella && y + length > py - radius * .59 && Math.abs(x - px - (y - py) * angle) < radius) continue;
          c.moveTo(x, y); c.lineTo(x + angle * length, y + length);
        }
        c.stroke();
      }
      c.globalAlpha = 1;
      if (!scene) return;
      if (amount || rings.length || a.wind) {
        c.strokeStyle = 'rgb(235,250,255)';
        c.lineWidth = .95;
        for (let i = 0; i < (amount * 72 + a.wind * 27) * density; ++i) {
          const {u, v, z} = particles[100 + i];
          const p = mod(t * (1.35 + z) + v, 1);
          const x = w * u, y = h * (.685 + z * .31), rr = p * (4 + z * 13);
          c.globalAlpha = (1 - p) * .78;
          c.beginPath();
          if (i < amount * 72 * density) c.ellipse(x, y, rr, rr * .23, 0, 0, TAU);
          else { c.moveTo(x, y); c.quadraticCurveTo(x + rr, y - 2, x + rr * 2.8, y); }
          c.stroke();
        }
        for (const ring of rings) {
          const p = (t - ring.at) / 1.3;
          c.globalAlpha = clip(1 - p);
          c.beginPath();
          c.ellipse(ring.x, ring.y, 4 + p * 68, 1 + p * 18, 0, 0, TAU);
          if (p > .22) c.ellipse(ring.x, ring.y, (p - .22) * 62, (p - .22) * 15, 0, 0, TAU);
          c.stroke();
        }
        c.globalAlpha = 1;
      }
      if (cloud) {
        c.save();
        c.translate(cloud.x, cloud.y);
        c.globalAlpha = clip(cloud.until - t);
        stamp(c, 'shadow', 0, 4, 144, 60, .88);
        stamp(c, 'cloud', 0, 0, 130, 55, 1);
        c.strokeStyle = 'rgb(106,168,210)';
        c.lineWidth = 1.38;
        c.beginPath();
        for (let i = 0; i < 35; ++i) {
          const {u, v} = particles[i + 53];
          const y = 6 + mod(t * 230 + u * h, Math.max(h - cloud.y, 40));
          const x = (v - .5) * 90 + y * angle;
          if (umbrella && cloud.y + y + 9 > py - radius * .59 &&
              Math.abs(cloud.x + x - px - (cloud.y + y - py) * angle) < radius) continue;
          c.moveTo(x, y); c.lineTo(x + angle * 9, y + 9);
        }
        c.stroke();
        c.restore();
      }
      if (!umbrella) return;
      c.save();
      c.translate(px, py);
      c.rotate(angle * .54);
      c.scale(radius, radius);
      c.lineCap = 'round';
      c.strokeStyle = 'rgb(87,52,32)';
      c.lineWidth = .058;
      path(c, [0, -.62, 0, .73, .13, .77, .17, .67]);
      for (let side = -2; side < 2; ++side) {
        const x = side / 2;
        c.fillStyle = ['rgb(192,56,50)','rgb(221,66,55)','rgb(238,83,63)','rgb(198,55,49)'][side + 2];
        c.beginPath(); c.moveTo(0, -.56);
        c.quadraticCurveTo(x * .87, -.54, x, 0);
        c.quadraticCurveTo(x + .25, -.13, x + .5, 0);
        c.quadraticCurveTo((x + .5) * .87, -.54, 0, -.56);
        c.fill();
      }
      for (let i = 0; i < 8; i++) {
        const p = mod(t * 3 + i / 8, 1), x = i / 4 - 1;
        oval(c, x * (1 + p * .25), -.53 * (1 - x * x) - .24 * Math.sin(p * Math.PI),
          .024, .039, 'rgba(222,242,255,.86)');
      }
      c.restore();
    }

    function snow({c, w, h, density, scene}) {
      const blue = Math.ceil(a.blueSnow * 80 * density);
      const n = Math.min(particles.length, blue + Math.ceil(a.snow * (scene ? 176 : 139) * density));
      if (!n) return;
      const night = scene ? a.daylight < .44 : document.body.classList.contains('dark-theme');
      for (let i = 0; i < n; ++i) {
        const {u, v, z, phase} = particles[i];
        const x = mod(u * w + breeze * (.24 + z * .59) + 17 * Math.sin(phase + t * (.86 + z)), w + 20) - 10;
        const y = mod(v * h + t * (22 + z * 66) + draft * .025, h + 20) - 10;
        const r = .71 + z ** 3 * (scene ? 2.62 : 3.2);
        c.globalAlpha = (.53 + .45 * z) * (scene ? 1 : .87);
        if (i < blue || z > .94) stamp(c, i < blue ? 'cyan' : night ? 'mist' : 'shadow', x, y,
          r * 6, r * 6, i < blue || night ? .84 : .24);
        if (z > .92 && (!scene || i < blue)) {
          const radius = r * 1.85;
          c.save();
          c.translate(x, y);
          c.rotate(phase + t * .51);
          c.strokeStyle = night ? 'rgb(240,252,255)' : 'rgb(118,166,207)';
          c.lineWidth = 1.15;
          c.beginPath();
          for (let k = 0; k < 6; k++) {
            c.moveTo(0, 0);
            c.lineTo(0, radius);
            c.moveTo(-radius * .27, radius * .85);
            c.lineTo(0, radius * .55);
            c.lineTo(radius * .27, radius * .85);
            c.rotate(TAU / 6);
          }
          c.stroke();
          c.restore();
          continue;
        }
        c.beginPath(); dot(c, x, y, r);
        c.fillStyle = i < blue ? 'rgb(165,228,255)' : 'rgb(252,254,255)';
        c.fill();
        if (!night) {
          c.lineWidth = .8;
          c.strokeStyle = i < blue ? 'rgba(54,148,214,.78)' : 'rgba(96,144,194,.72)';
          c.stroke();
        }
      }
      c.globalAlpha = 1;
    }


    // 只在布局变化后重查边缘，滚动时沿用缓存的文档坐标。
    function cacheEdges() {
      const result = [];
      const header = document.querySelector('.blog-header');
      const sticky = header && getComputedStyle(header).position === 'sticky';
      for (const node of document.querySelectorAll(edgesSelector)) {
        const r = node.getBoundingClientRect();
        if (r.width < 38 || r.height < 20) continue;
        const inset = Math.min(r.width / 4, parseFloat(getComputedStyle(node).borderTopLeftRadius) || 6);
        result.push({x: r.left + scrollX + inset, y: r.top + scrollY,
          fixed: sticky && header.contains(node) ? r.top : null, w: r.width - 2 * inset, cuts: []});
        if (result.length === 66) break;
      }
      return result;
    }
    const bridge = {cuts: []};
    const leftBank = {cuts: []};
    const rightBank = {cuts: []};
    // 各幅插画中桥栏和石柱的位置略有不同，按原画宽度描每段雪线。
    const profiles = {
      portrait: [ .59,.585,.578,.569,.56,.555,.552,.555,.562,.57,.58 ],
      snow: [ .614,.61,.59,.564,.535,.509,.501,.514,.537,.56,.581 ],
      nightSnow: [ .684,.676,.658,.635,.606,.584,.58,.596,.613,.632,.656 ],
      day: [ .638,.634,.618,.59,.56,.538,.53,.545,.566,.586,.605 ],
      night: [ .655,.65,.633,.607,.582,.558,.55,.563,.585,.607,.628 ]
    };
    function sceneType() {
      if (a.cover >= .10) return a.daylight < .45 ? 'nightSnow' : 'snow';
      return a.daylight < .45 ? 'night' : 'day';
    }
    function banks(s, visit) {
      if (!s.scene) {
        edges ??= cacheEdges();
        for (const edge of edges) {
          const y = edge.fixed ?? (edge.y - scrollY);
          if (y < 2 || y > s.h + 18) continue;
          visit(edge, edge.x - scrollX, edge.w, () => y);
        }
      } else {
        const tall = s.w/s.h<=.9;
        const type = sceneType(), heights = profiles[tall?'portrait':type];
        const start = type === 'snow' ? .736 : type === 'nightSnow' ? .805 : .782;
        const x = tall ? .38 : .5;
        visit(bridge, s.w * x, s.w * (1-x), p => {
          const step = Math.min(9, Math.floor(p * 10));
          return s.h * (heights[step] + (heights[step + 1] - heights[step]) * (p * 10 - step));
        });
        if (tall) {
          visit(leftBank, 0, s.w * .10, p => s.h * (.847 + p * .014));
          visit(rightBank, s.w * .25, s.w * .55, p => s.h * (.897 + .102 * p));
          return;
        }
        visit(leftBank, 0, s.w * .09, p => s.h * (start + p * .04));
        visit(rightBank, s.w * .157, s.w * .32, p => s.h * (start + .079 + .22 * p));
      }
    }
    function bankSnow(s) {
      const {c, scene} = s;
      if (!cover) return;
      c.lineWidth = .78;
      c.strokeStyle = 'rgba(96,149,197,.6)';
      c.fillStyle = 'rgba(252,254,255,.95)';
      banks(s, (edge, left, width, height) => {
        const n = Math.ceil(width / 6), h = cover * (scene ? clip(s.h * .011, 2, 7) : width < 120 ? 5 : 9);
        c.globalAlpha = scene ? .66 * clip(cover * 3) : clip(cover * 7);
        c.beginPath();
        for (let i = 0; i <= n; ++i) {
          const p = i / n, x = left + p * width;
          let depth = (1 + .22 * Math.sin(i * .59) + .1 * Math.cos(i * 1.43)) * clip(Math.min(i, n - i) * .63);
          for (const cut of edge.cuts) {
            const distance = Math.abs(p - cut.p) * width;
            depth *= 1 - clip((28 - distance) / 10) * clip((cut.until - t) * .35);
          }
          c.lineTo(x, height(p) - depth * h);
        }
        for (let i = n; i >= 0; --i) c.lineTo(left + width * i / n, height(i / n) + .5);
        c.closePath(); c.fill(); c.stroke();
      });
      c.globalAlpha = 1;
      for (const flake of spray) {
        if (flake.scene !== scene) continue;
        const elapsed = t - flake.at;
        c.globalAlpha = clip(1 - elapsed * 1.6);
        oval(c, flake.x + flake.vx * elapsed, flake.y - 68 * elapsed + 262 * elapsed ** 2,
          flake.r, flake.r, 'rgb(247,253,255)');
      }
      c.globalAlpha = 1;
    }
    function brush(s, x, y) {
      if (!s.visible || cover < .04) return;
      banks(s, (edge, left, width, height) => {
        const p = (x - left) / width;
        if (p < 0 || p > 1 || Math.abs(y - height(p)) > 16) return;
        const cuts = edge.cuts, end = cuts[cuts.length - 1];
        if (end && Math.abs(end.p - p) * width < 8 && end.until > t + 4.6) return;
        cuts.push({p, until: t + 5});
        if (cuts.length > 22) cuts.shift();
        if (!still()) {
          for (let i = 0; i < 5; ++i) {
            spray.push({scene: s.scene, x, y: height(p), at: t, vx: (Math.random() - .5) * 141, r: 1 + Math.random() * 2.6});
          }
          if (spray.length > 60) spray.splice(0, 5);
        }
        request();
      });
    }
    function drawSnowman(c, w, h) {
      c.save();
      const type = sceneType();
      if (w/h<=.9) c.translate(.18*w, .833*h);
      else c.translate(.124 * w, (type === 'snow' ? .657 : type === 'nightSnow' ? .734 : .709) * h);
      const r = clip(Math.min(w * .029, h * .062), 8, 26);
      c.scale(r, r);
      c.strokeStyle = 'rgb(130,166,192)';
      c.lineWidth = .06;
      oval(c, 0, .04, 1.25, .16, 'rgba(32,59,81,.26)');
      for (let i = 0; i < snowman; i++) {
        const radius = [1, .82, .64][i], y = [-.78, -1.96, -2.99][i];
        oval(c, 0, y, radius, radius * .94, 'rgb(222,235,248)'); c.stroke();
        oval(c, -.08, y - .1, radius * .85, radius * .73, 'rgb(251,254,255)');
      }
      if (snowman >= 2) {
        c.strokeStyle = 'rgb(98,69,48)';
        c.lineCap = 'round'; c.lineWidth = .095;
        path(c, [-.71,-1.92,-1.38,-2.31,-1.47,-2.58]);
        path(c, [.69,-1.96,1.21,-2.28,1.58,-2.34]);
        for (let i = 0; i < 3; i++) oval(c, .08, -2.16 + .36 * i, .08, .08, 'rgb(55,71,82)');
      }
      if (snowman === 3) {
        const red = 'rgb(195,53,55)', black = 'rgb(28,42,61)';
        oval(c, 0, -2.49, .73, .158, red);
        oval(c, -.56, -2.06, .14, .56, red, .25);
        const eye = mod(t, 4.4) > 4.22 ? .022 : .093;
        for (const x of [-.1, .31]) oval(c, x, -3.07, .071, eye, black);
        c.fillStyle = 'rgb(234,125,34)';
        c.beginPath(); c.moveTo(.12,-2.83); c.lineTo(.61,-2.86); c.lineTo(.12,-2.98); c.fill();
        c.rotate(-.1);
        c.fillStyle = black;
        c.fillRect(-.1, -4.04, .95, .63);
        c.fillStyle = red;
        c.fillRect(-.1, -3.68, .95, .18);
        oval(c, .37, -3.46, .77, .089, black);
      }
      c.restore();
    }

    function strike(x, manual = false) {
      if (!a.flash || still() || t < cooldown) return;
      bolt = {x, at: t, offset: Math.floor(Math.random() * 180)};
      cooldown = t + 3.5;
      onThunder?.();
      if (manual) request();
    }
    function lightning({c, w, h, scene}) {
      const age = t - bolt.at;
      c.save();
      c.globalAlpha = clip(1 - age * 1.65) ** 2 * (scene ? 1 : .51);
      stamp(c, 'mist', bolt.x * w, 0, w * 1.25, h * 1.4, .43);
      c.beginPath();
      let x = bolt.x * w;
      c.moveTo(x, 0);
      for (let i = 0; i < 19; i++) {
        const {u, v} = particles[bolt.offset + i];
        x += (u - .47) * w * .045;
        const y = h * .552 * (i + v) / 19;
        c.lineTo(x, y);
        if (u > .74 && i < 15) {
          c.lineTo(x + w * .024, y + h * .022);
          c.lineTo(x + w * .063, y + h * .089 * v);
          c.moveTo(x, y);
        }
      }
      c.strokeStyle = 'rgba(197,216,255,.49)'; c.lineWidth = 5; c.stroke();
      c.strokeStyle = 'rgb(251,253,255)'; c.lineWidth = 1.6; c.stroke();
      c.restore();
    }


    const still = () => a.paused || reduced.matches || document.body.classList.contains('garden-motion-off');
    const dynamic = () => a.stars || a.sun || a.moon || a.cloud || a.fog || a.rain || a.snow ||
      a.aurora || a.meteors || a.blueSnow || a.leaves || a.petals || a.lanterns || a.lotus ||
      a.flies || a.dust || a.wind > .06 || (a.flash && a.lightning) || bolt || rainCloud ||
      snowman === 3 || Math.abs(gust) > 1 || a.cover !== cover || rings.length || spray.length ||
      wipes.length || bridge.cuts.length || leftBank.cuts.length || rightBank.cuts.length || edges?.some(e => e.cuts.length);
    const prune = (list, key, threshold) => {
      while (list.length && list[0][key] <= threshold) list.shift();
    };
    function step(dt) {
      t += dt;
      const diff = a.cover - cover;
      const change = (diff < 0 ? .22 : .15) * dt;
      if (still() || Math.abs(diff) <= change) cover = a.cover;
      else cover += Math.sign(diff) * change;
      if (!cover) {
        edges = null;
        bridge.cuts.length = leftBank.cuts.length = rightBank.cuts.length = 0;
      }
      prune(bridge.cuts, 'until', t);
      prune(leftBank.cuts, 'until', t);
      prune(rightBank.cuts, 'until', t);
      if (edges) for (const edge of edges) prune(edge.cuts, 'until', t);
      prune(wipes, 'until', t); prune(spray, 'at', t - .65); prune(rings, 'at', t - 1.3);
      if (rainCloud && t >= rainCloud.until) rainCloud = null;
      if (bolt && (still() || t - bolt.at > .61)) bolt = null;
      if (a.flash && a.lightning && !bolt && !still() && t >= nextBolt) {
        strike(.21 + Math.random() * .62);
        nextBolt = t + 6 + 22 * (1 - a.lightning) + Math.random() * 4;
      }
      // 气象角度表示来向，北风向屏幕前方吹，东风从右往左。
      gust *= Math.exp(-dt * 3.9);
      const speed = a.wind * (144 + 24 * Math.sin(.79 * t));
      heading = -Math.sin(a.direction) * speed + gust;
      breeze += dt * heading;
      draft += dt * Math.cos(a.direction) * speed;
    }
    function paint(surface) {
      if (!surface.visible) return;
      const {c, w, h, scene} = surface;
      c.clearRect(0, 0, w, h);
      skyLight(surface);
      if (bolt) lightning(surface);
      mist(surface);
      glints(surface);
      bankSnow(surface);
      if (scene && snowman) drawSnowman(c, w, h);
      drift(surface);
      rain(surface);
      snow(surface);
    }
    function tick(now) {
      frame = 0;
      if (stopped || !a || document.hidden) return;
      if (resized) {
        sheets.forEach(resize);
        resized = false;
      }
      if (!sheet.visible && !pane.visible) { last = 0; return; }
      const elapsed = now - last;
      if (dirty || !last || elapsed >= (compact.matches ? 55 : 40)) {
        const dt = still() || !last ? 0 : clip(elapsed / 1000, 0, .09);
        dirty = false;
        last = now;
        step(dt);
        sheets.forEach(paint);
      }
      if (!still() && dynamic()) {
        if (!frame && !stopped) frame = requestAnimationFrame(tick);
      } else last = 0;
    }
    function request(force = false) {
      // 指针和滚动可能远快于刷新率，跟随正在跑的帧，不绕开限帧。
      if (force || !frame) dirty = true;
      if (!frame && !stopped && !document.hidden && a) frame = requestAnimationFrame(tick);
    }
    function layout() {
      edges = null;
      resized = true;
      request(true);
    }
    function cancelHold() {
      clearTimeout(timer);
      if (hold && lake.hasPointerCapture(hold.id)) lake.releasePointerCapture(hold.id);
      hold = null;
    }
    function hide() {
      cancelAnimationFrame(frame);
      frame = last = 0;
      cancelHold();
      pointer = null;
      if (!document.hidden) layout();
    }
    function point(e) {
      const rect = lake.getBoundingClientRect();
      return {x: e.clientX - rect.left, y: e.clientY - rect.top};
    }
    function ripple(p) {
      if (p.y < pane.h * .66 || still()) return;
      const last = rings[rings.length - 1];
      if (last && (t - last.at < .075 || Math.hypot(p.x - last.x, p.y - last.y) < 12 && t - last.at < .6)) return;
      if (rings.length >= 9) rings.shift();
      rings.push({...p, at: t});
      request();
    }
    function move(e) {
      if (!a || !pane.visible || !e.isPrimary || (hold && hold.id !== e.pointerId)) return;
      const prev = pointer, p = point(e);
      pointer = p;
      if (a.play && prev && !still()) gust = clip(gust + (p.x - prev.x) * 2, -220, 220);
      if (hold && !hold.triggered && Math.hypot(p.x - hold.x, p.y - hold.y) > 12) {
        clearTimeout(timer);
      }
      if (hold?.cloud) rainCloud = {x: p.x, y: p.y, until: t + 5};
      if (!a.fogGlass && !hold?.cloud) ripple(p);
      if (a.fog || a.fogGlass) {
        if (hold || (a.fog && !a.fogGlass)) {
          const last = prev || p;
          wipes.push({points: [last.x, last.y, p.x + .01, p.y], until: t + 5});
          if (wipes.length > 210) wipes.shift();
        }
      }
      brush(pane, p.x, p.y);
      if (a.play || a.rain || a.fog || a.fogGlass) request();
    }
    function down(e) {
      if (!a || !pane.visible || !e.isPrimary || e.button !== 0 || hold) return;
      const p = point(e);
      hold = {...p, id: e.pointerId};
      pointer = null;
      move(e);
      lake.setPointerCapture(e.pointerId);
      const now = performance.now();
      if (a.play && tap && now - tap.at < 380 && Math.hypot(tap.x - p.x, tap.y - p.y) < 35) {
        tap = null;
        strike(p.x / pane.w, true);
        return;
      }
      tap = {...p, at: now};
      timer = setTimeout(() => {
        if (!hold || stopped || document.hidden) return;
        if ((a.snow || a.cover || a.blueSnow) && (!a.play || hold.y > pane.h * .50)) {
          snowman = snowman % 3 + 1;
        } else if (a.play) {
          hold.cloud = true;
          rainCloud = {x: p.x, y: p.y, until: t + 5};
        }
        hold.triggered = true;
        request();
      }, 530);
    }
    function up(e) {
      if (!hold || e.pointerId !== hold.id) return;
      cancelHold();
      if (e.pointerType !== 'mouse') pointer = null;
      request();
    }
    lake.addEventListener('pointerdown', down, opts);
    lake.addEventListener('pointermove', move, opts);
    lake.addEventListener('pointerup', up, opts);
    lake.addEventListener('pointercancel', up, opts);
    lake.addEventListener('lostpointercapture', up, opts);
    lake.addEventListener('pointerleave', () => {
      if (!hold) { pointer = null; request(); }
    }, opts);
    // 页面画布不接收事件。全局只旁听扫雪，没有手势捕获，也不取消默认滚动。
    window.addEventListener('pointermove', e => {
      if (a?.page && cover && e.target !== lake && e.isPrimary) brush(sheet, e.clientX, e.clientY);
    }, opts);
    window.addEventListener('resize', layout, opts);
    window.addEventListener('scroll', () => { if (cover && a?.page) request(); }, opts);
    document.addEventListener('visibilitychange', hide, opts);
    reduced.addEventListener('change', request, opts);
    const observer = window.ResizeObserver && new ResizeObserver(layout);
    observer?.observe(sky);
    observer?.observe(lake);
    const main = document.querySelector('main');
    if (main) observer?.observe(main);
    function update(state) {
      if (stopped) return;
      const before = a;
      a = {...state, hour: clip(+state.hour || 0, 0, 24), daylight: clip(+state.daylight || 0),
        direction: (+state.direction || 0) * Math.PI / 180};
      for (const key of levels) a[key] = clip((+state[key] || 0) / 100);
      if (before?.page !== a.page || before?.season !== a.season) layout();
      if (before?.play !== a.play || before?.fogGlass !== a.fogGlass) {
        cancelHold();
        lake.style.touchAction = a.play || a.fogGlass ? 'none' : 'pan-y pinch-zoom';
        rainCloud = null;
        wipes.length = 0;
      }
      if (!a.flash || still()) bolt = null;
      if (!before?.lightning || !before.flash) nextBolt = t + 1.1;
      if (!before?.cover && a.cover) cover = a.cover * .24;
      if (!a.cover && !a.snow && !a.blueSnow) snowman = 0;
      request(true);
    }
    function destroy() {
      if (stopped) return;
      stopped = true;
      controller.abort();
      cancelHold();
      cancelAnimationFrame(frame);
      observer?.disconnect();
      signal?.removeEventListener('abort', destroy);
      for (const s of sheets) s.canvas.width = s.canvas.height = 1;
      lake.style.touchAction = initialTouch;
      textures.clear();
    }
    if (signal?.aborted) destroy();
    else signal?.addEventListener('abort', destroy, {once: true});
    return {update, destroy};
  }
  window.LttoWeatherFX = {create};
})();
