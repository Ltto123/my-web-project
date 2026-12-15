/* 32 格手绘挂饰。每款只在初次使用时栅格化，树上动画和纪念图共用一张小图集。 */
(() => {
  'use strict';

  const N = 32;
  const items = [];
  const sprites = new Map();
  let atlas, pixels, category = '经典圣诞';
  const ink = '#421e22', cocoa = '#803321', white = '#fffbe3', cream = '#ffdf9a';
  // 从暗部到反光。保留暖色描边，方便浅色纸张与深色树叶同时显示。
  const colors = {
    red:   '71192a a71826 dd2324 ff4c30 ff9860',
    gold:  '8e3914 ca6417 f69d26 ffcd42 fff191',
    snow:  '947888 bda5a4 ebd6bf fff2d5 fffef4',
    fir:   '14322d 165240 188057 45ad67 9ad872',
    wood:  '7a2e1d a24921 d16c2b ed9840 ffc46a',
    fur:   '652e1c 934627 c46934 e79b54 ffd386',
    dark:  '2c1922 49232b 6a3332 9f5943 cf8660',
    sky:   '275283 328bb4 4cbbd1 8adce2 d3fbef',
    blue:  '25244c 32458a 416ec2 679ee3 a4e4ff',
    rose:  '93274b ca4265 f36d7b ff9f9a ffcfb8',
    plum:  '4a2548 653479 96519e c589cf f4bde6',
    mint:  '195655 258878 56bca0 9fe0b1 e0f4bd',
    gray:  '393443 594d57 80747a b6a8a2 e9d7bc',
  };
  for (const key of Object.keys(colors)) colors[key] = colors[key].split(' ').map(c => '#' + c);
  function add(id, name, paint) {
    items.push({ id, name, category });
    sprites.set(id, { paint, index: items.length - 1 });
  }
  function dot(c, x, y) {
    if (x >= 0 && y >= 0 && x < N && y < N) pixels[y * N + x] = c;
  }
  function shape(material, x0, y0, x1, y1, contains, round = false) {
    const ramp = colors[material];
    const width = Math.max(1, x1 - x0), height = Math.max(1, y1 - y0);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!contains(x, y)) continue;
        if (!ramp) { dot(material, x, y); continue; }
        const u = (x - x0) / width, v = (y - y0) / height;
        const depth = round ? Math.hypot((u - .34) * .9, v - .32) * 1.23 : u * .36 + v * .64;
        let light = depth < .18 ? 4 : depth < .42 ? 3 : depth < .63 ? 2 : depth < .8 ? 1 : 0;
        if (!contains(x, y + 1) || !contains(x + 1, y)) light = 0;
        else if (!contains(x, y - 1) || !contains(x - 1, y)) light = u + v > .87 ? 2 : 4;
        dot(ramp[light], x, y);
      }
    }
  }
  function oval(m, x, y, rx, ry = rx) {
    shape(m, x - rx, y - ry, x + rx, y + ry,
      (a, b) => ((a - x) / (rx + .18)) ** 2 + ((b - y) / (ry + .18)) ** 2 <= 1, true);
  }
  function box(m, x, y, w, h) {
    shape(m, x, y, x + w - 1, y + h - 1, (a, b) => a >= x && b >= y && a < x + w && b < y + h);
  }
  function poly(m, ...points) {
    const xs = [], ys = [];
    for (let i = 0; i < points.length; i += 2) { xs.push(points[i]); ys.push(points[i + 1]); }
    shape(m, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), (x, y) => {
      let inside = false;
      for (let i = 0, j = xs.length - 1; i < xs.length; j = i++) {
        if ((ys[i] > y) !== (ys[j] > y) &&
          x < (xs[j] - xs[i]) * (y - ys[i]) / (ys[j] - ys[i]) + xs[i]) inside = !inside;
      }
      return inside;
    });
  }
  function line(c, width, ...points) {
    const color = colors[c]?.[2] || c;
    const r = (width - 1) / 2;
    for (let i = 2; i < points.length; i += 2) {
      const x = points[i - 2], y = points[i - 1];
      const dx = points[i] - x, dy = points[i + 1] - y;
      const n = Math.max(1, Math.abs(dx), Math.abs(dy));
      for (let j = 0; j <= n; j++) {
        const a = Math.round(x + dx * j / n), b = Math.round(y + dy * j / n);
        for (let u = 0; u < width; u++) {
          for (let v = 0; v < width; v++) {
            if (Math.hypot(u - r, v - r) <= r + .3) dot(color, a + u - Math.floor(r), b + v - Math.floor(r));
          }
        }
      }
    }
  }
  function shine(x, y) {
    box(white, x - 1, y, 3, 1);
    box(white, x, y - 1, 1, 3);
  }
  function star(m, x, y, r, inner = .52) {
    const points = [];
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI / 5, size = i % 2 ? r * inner : r;
      points.push(Math.round(x + Math.sin(a) * size), Math.round(y - Math.cos(a) * size));
    }
    poly(m, ...points);
  }
  function eyes(x, y, d = 5) {
    for (const a of [x - d, x + d]) {
      oval(ink, a, y, 1, 2);
      dot(white, a, y - 1);
    }
  }
  function ribbon(m, x, y) {
    for (const s of [-1, 1]) {
      line(colors[m][0], 3, x, y, x + s * 4, y - 3, x + s * 6, y - 2, x + s * 5, y, x, y + 1);
      line(colors[m][3], 1, x, y, x + s * 4, y - 3, x + s * 6, y - 2, x + s * 5, y, x, y);
    }
    oval(m, x, y, 2);
  }
  function bauble(m, detail) {
    oval(m, 16, 18, 11);
    box('gold', 12, 4, 9, 5);
    line(cocoa, 1, 14, 6, 14, 8);
    line(cocoa, 1, 18, 6, 18, 8);
    line(colors[m][2], 1, 22, 25, 24, 23, 25, 20);
    if (detail) detail();
    line(white, 2, 9, 15, 10, 13, 12, 12);
    dot(white, 14, 11);
    dot(cream, 8, 18);
  }
  function present(m, band) {
    box(m, 5, 12, 22, 16);
    box(colors[m][0], 5, 14, 22, 2);
    box(m, 3, 9, 26, 6);
    box(band, 13, 9, 6, 19);
    ribbon(band, 16, 8);
    shine(8, 19);
    dot(cream, 23, 23);
  }

  add('bow', '丝绒蝴蝶结', () => {
    for (const s of [-1, 1]) {
      const x = n => 16 + s * n;
      poly('red', 16, 14, x(5), 12, x(6), 18, x(13), 25, x(7), 24, x(6), 30, x(1), 22);
      line('gold', 1, x(3), 18, x(4), 21, x(7), 26);
      poly('red', 16, 13, x(8), 5, x(13), 5, x(15), 9, x(14), 17, x(10), 19);
      line('#8f1521', 2, x(3), 14, x(8), 12, x(12), 13, x(13), 15);
      line('#ff7150', 1, x(4), 12, x(9), 8, x(12), 8);
      dot(white, x(10), 7);
    }
    oval('red', 16, 14, 4);
    box('gold', 15, 10, 3, 9);
  });
  add('cane', '拐杖糖', () => {
    const path = [7, 27, 18, 6, 21, 4, 24, 5, 26, 8, 24, 13];
    line('#ba7f6c', 7, ...path);
    line('#ffefd4', 5, ...path);
    line(white, 1, 5, 26, 16, 5, 19, 2, 23, 2);
    for (const [x, y] of [[8, 25], [11, 19], [14, 13], [17, 7]]) {
      line('#ab1822', 3, x - 3, y, x + 2, y - 1);
      line('#ff3930', 2, x - 3, y - 1, x + 1, y - 2);
    }
    line('red', 3, 22, 2, 21, 6);
    line('red', 3, 24, 8, 28, 9);
    line('red', 2, 22, 13, 25, 14);
  });
  add('bell', '金铃铛', () => {
    oval('gold', 16, 25, 4);
    oval(ink, 16, 23, 13, 3);
    oval('gold', 16, 15, 9, 10);
    poly('gold', 7, 14, 26, 14, 27, 19, 30, 23, 25, 24, 7, 24, 2, 23, 6, 19);
    box('#b45418', 7, 19, 19, 2);
    line(cream, 1, 6, 21, 26, 21);
    line(white, 2, 10, 16, 11, 12, 13, 10);
    dot(white, 10, 18);
    ribbon('red', 16, 6);
  });
  add('ginger', '姜饼人', () => {
    line(cream, 9, 9, 26, 16, 17, 23, 26);
    line(cream, 9, 6, 14, 16, 16, 26, 14);
    line('wood', 7, 9, 26, 16, 17, 23, 26);
    line('wood', 7, 6, 14, 16, 16, 26, 14);
    oval('#ce6f2c', 16, 17, 5, 6);
    oval(white, 16, 8, 8, 7);
    oval('#d7742d', 16, 8, 7, 6);
    line('#ffae51', 1, 10, 7, 13, 4, 17, 3);
    for (const s of [-1, 1]) {
      oval(ink, 16 + s * 3, 7, 1);
      dot(white, 16 + s * 3, 6);
      box('#ff8e67', 15 + s * 5, 9, 2, 1);
      line(white, 1, 16 + s * 7, 12, 16 + s * 8, 14, 16 + s * 7, 17);
      line(white, 1, 16 + s * 3, 25, 16 + s * 5, 25, 16 + s * 6, 23, 16 + s * 8, 23);
    }
    line(white, 1, 13, 10, 14, 11, 18, 11, 19, 10);
    oval('red', 16, 17, 1);
    oval('fir', 16, 21, 1);
  });
  add('stocking', '圣诞袜', () => {
    poly('red', 12, 6, 28, 6, 26, 22, 22, 26, 9, 30, 4, 27, 4, 21, 12, 18);
    oval('snow', 7, 24, 5);
    oval('snow', 24, 21, 3, 4);
    box('snow', 10, 3, 19, 7);
    for (const x of [12, 16, 20, 24, 27]) oval('snow', x, 8, 2);
    for (const [a, b] of [[4, 0], [0, 4], [2, 2], [-2, 2]]) line(white, 1, 18 - a, 15 - b, 18 + a, 15 + b);
    dot(cream, 13, 22);
    dot(cream, 17, 21);
  });
  add('bauble-red', '樱桃红球', () => bauble('red'));
  add('bauble-gold', '蜂蜜金球', () => bauble('gold'));
  add('letter', '火漆信', () => {
    box('snow', 2, 6, 28, 20);
    line('#cd8754', 1, 3, 24, 16, 14, 28, 24);
    line(cocoa, 2, 3, 8, 16, 18, 28, 8);
    poly('snow', 2, 6, 30, 6, 16, 18);
    oval('red', 16, 17, 4);
    oval('#b52220', 16, 17, 2);
    shine(15, 16);
  });
  add('gift', '红丝带礼物', () => present('red', 'gold'));
  add('snowman', '胡萝卜雪人', () => {
    line('wood', 2, 4, 14, 16, 23, 27, 15);
    line('wood', 1, 6, 15, 6, 12);
    line('wood', 1, 26, 16, 25, 12);
    oval('snow', 16, 22, 9, 8);
    oval('snow', 16, 12, 7, 6);
    box('dark', 10, 2, 12, 6);
    box('red', 10, 5, 12, 3);
    box('dark', 7, 7, 18, 2);
    eyes(16, 11, 3);
    poly('wood', 15, 12, 23, 14, 15, 15);
    box('red', 8, 16, 16, 4);
    box('red', 19, 18, 4, 8);
    box(cream, 19, 23, 4, 1);
    oval(ink, 15, 22, 1);
    oval(ink, 15, 26, 1);
  });
  add('deer', '小驯鹿', () => {
    for (const s of [-1, 1]) {
      const x = n => 16 + s * n;
      line('wood', 3, x(5), 13, x(6), 5, x(5), 2);
      line('wood', 3, x(6), 8, x(10), 5, x(10), 3);
      oval('fur', x(10), 13, 4, 3);
      oval('#ffaca1', x(11), 13, 2, 1);
    }
    oval('fur', 16, 19, 10, 10);
    eyes(16, 18);
    oval('snow', 16, 24, 6, 4);
    oval('red', 16, 22, 3);
    dot(white, 15, 21);
    for (const x of [13, 16, 19]) box(cream, x, x === 16 ? 11 : 13, 1, 2);
  });
  add('star', '金星星', () => {
    star('gold', 16, 17, 15);
    star('#f8ad22', 16, 17, 10);
    star('#ffe76a', 15, 16, 7);
    shine(14, 14);
  });

  function heart(m, x, y, r) {
    const k = Math.round(r / 2);
    oval(m, x - k, y - k, k);
    oval(m, x + k, y - k, k);
    poly(m, x - r, y - k, x + r + 1, y - k, x, y + r + 1);
    if (m) dot(white, x - k, y - k);
  }
  function tree(x, y, r) {
    const h = Math.round(r * .7);
    box('wood', x - 1, y - 1, 3, 4);
    for (let i = 0; i < 3; i++) {
      const w = r - Math.round(i * r * .16), b = y - i * h;
      poly('fir', x - w, b, x, b - r - h, x + w + 1, b);
      for (let j = x - w + 1; j < x + w; j++) dot(white, j, b - 1 - Math.abs(j - x) % 2);
    }
  }
  function house(m, roof) {
    box(m, 6, 14, 20, 15);
    box(m, 21, 4, 5, 10);
    box('snow', 20, 4, 7, 3);
    poly(roof, 1, 17, 16, 2, 31, 17);
    line('snow', 3, 3, 15, 16, 3, 29, 15);
    line(white, 1, 3, 14, 16, 2, 29, 14);
    oval('gold', 16, 11, 2);
    box('dark', 13, 20, 6, 9);
    dot(cream, 17, 24);
    for (const x of [7, 20]) {
      box('gold', x, 19, 5, 6);
      line(white, 1, x + 2, 19, x + 2, 24);
      line(white, 1, x, 21, x + 4, 21);
    }
    box('snow', 4, 28, 24, 3);
  }
  function hat(m, y) {
    poly(m, 5, y, 8, y - 7, 15, y - 12, 23, y - 11, 29, y - 3, 22, y - 6, 25, y);
    line(colors[m][0], 1, 20, y - 8, 23, y - 3);
    box('snow', 4, y - 2, 22, 5);
    oval('snow', 27, y - 3, 3);
  }
  function cheeks(x, y, d) {
    for (const sign of [-1, 1]) oval('#ff8b7d', x + d * sign, y, 2, 1);
  }
  category = '冬日故事';
  add('santa', '圣诞老人', () => {
    oval('snow', 15, 20, 11, 10);
    oval('#ffbb84', 15, 17, 9, 4);
    eyes(15, 17, 4);
    hat('red', 13);
    cheeks(15, 20, 7);
    oval(ink, 15, 24, 2);
    oval('snow', 11, 22, 4, 2);
    oval('snow', 19, 22, 4, 2);
    oval('rose', 15, 20, 2);
  });
  add('elf', '森林精灵', () => {
    poly('fur', 1, 13, 15, 18, 31, 13, 27, 22, 5, 22);
    oval('wood', 15, 18, 11, 10);
    oval('snow', 15, 21, 9, 8);
    for (const x of [8, 12, 17, 22]) oval('wood', x, 15, 3, 2);
    eyes(15, 20, 4);
    cheeks(15, 23, 7);
    line(ink, 1, 13, 24, 15, 26, 17, 24);
    hat('fir', 13);
    star('gold', 9, 13, 4);
  });
  add('santa-hat', '绒球帽', () => {
    poly('red', 2, 24, 6, 12, 16, 4, 24, 6, 29, 15, 20, 12, 23, 24);
    line('#ae1124', 2, 19, 11, 21, 14, 21, 18);
    box('snow', 2, 21, 22, 7);
    oval('snow', 26, 16, 4);
    for (const x of [4, 8, 13, 18, 22]) oval('snow', x, 22, 2);
    shine(9, 14);
  });
  add('cabin', '雪夜木屋', () => house('wood', 'red'));
  add('fir', '霜雪松树', () => {
    tree(16, 26, 10);
    star('gold', 16, 5, 5);
    for (const [x, y] of [[14, 11], [19, 15], [12, 21], [20, 22]]) oval('red', x, y, 1);
  });
  add('wreath', '冬青花环', () => {
    for (let i = 0; i < 16; i++) {
      const a = i * Math.PI / 8;
      const x = Math.round(16 + 10 * Math.sin(a)), y = Math.round(16 - 10 * Math.cos(a));
      oval('fir', x, y, 4);
      if (i % 3 === 0) oval('gold', x, y, 2);
      else if (i % 2 === 0) oval('red', x, y, 2);
    }
    ribbon('red', 16, 7);
  });
  add('skates', '白色冰鞋', () => {
    line('#a2c8d1', 3, 8, 21, 8, 27, 20, 27, 20, 22);
    line('sky', 2, 4, 28, 24, 28, 29, 25);
    line(white, 1, 4, 27, 24, 27, 29, 24);
    poly('snow', 4, 5, 17, 5, 19, 14, 27, 18, 28, 23, 4, 23);
    box('rose', 3, 3, 15, 5);
    box('wood', 4, 22, 23, 2);
    for (let i = 0; i < 4; i++) line('rose', 1, 13 + i, 10 + 3 * i, 17 + i, 9 + 3 * i);
    shine(9, 15);
  });
  add('scarf', '条纹围巾', () => {
    for (const [x, y] of [[9, 26], [18, 23]]) {
      box('red', x, 11, 7, y - 10);
      for (const dx of [0, 3, 6]) box('#da3025', x + dx, y, 1, 4);
      for (const dy of [3, 8]) box('snow', x, y - dy, 7, 2);
    }
    oval('red', 15, 8, 12, 6);
    oval(ink, 15, 6, 8, 2);
    line(white, 2, 4, 8, 11, 11, 20, 11, 26, 8);
  });
  add('mitten', '雪花手套', () => {
    oval('red', 14, 13, 10, 11);
    oval('red', 24, 15, 4, 6);
    box('red', 7, 16, 16, 9);
    box('snow', 6, 23, 18, 6);
    for (const x of [8, 11, 14, 17, 20]) line('#d79e89', 1, x, 24, x, 27);
    for (const [a, b] of [[5, 0], [0, 5], [3, 3], [-3, 3]]) line(white, 1, 14 - a, 13 - b, 14 + a, 13 + b);
    for (const x of [12, 16]) for (const y of [9, 17]) dot(cream, x, y);
  });
  add('snowglobe', '雪景水晶球', () => {
    oval('sky', 16, 14, 12);
    oval('blue', 16, 14, 10);
    oval('snow', 16, 21, 8, 2);
    tree(16, 20, 5);
    shine(10, 11); shine(22, 14);
    line(white, 1, 6, 11, 9, 6, 12, 5);
    box('wood', 7, 24, 18, 4);
    box('gold', 5, 27, 22, 3);
    box('red', 7, 25, 18, 2);
  });
  add('sleigh', '装满礼物的雪橇', () => {
    line('gold', 2, 3, 28, 25, 28, 29, 25, 29, 22);
    for (const x of [7, 20]) box('gold', x, 21, 3, 7);
    box('fir', 7, 6, 11, 13);
    box('gold', 11, 6, 3, 13);
    ribbon('gold', 12, 6);
    box('gold', 17, 11, 8, 8);
    box('red', 20, 11, 2, 8);
    poly('red', 2, 8, 7, 10, 11, 17, 25, 17, 28, 14, 27, 21, 23, 24, 7, 24);
    line(cream, 1, 2, 8, 7, 10, 11, 17, 25, 17, 28, 14);
    shine(14, 20);
  });
  add('fire', '温暖壁炉', () => {
    box('wood', 4, 7, 24, 22);
    for (const y of [11, 15, 19, 23]) box(cocoa, 4, y, 24, 1);
    box('dark', 8, 12, 16, 16);
    poly('red', 10, 26, 9, 18, 13, 21, 16, 13, 19, 20, 22, 17, 22, 26);
    poly('gold', 12, 26, 16, 19, 20, 26);
    box('dark', 2, 26, 28, 4);
    box('dark', 2, 6, 28, 4);
    for (const x of [6, 11, 16, 21, 26]) oval('fir', x, 6, 3);
    ribbon('red', 16, 6);
  });

  category = '彩球灯饰';
  add('bauble-snow', '雪花蓝球', () => bauble('blue', () => {
    for (const [x, y] of [[7, 0], [0, 7], [4, 4], [-4, 4]]) line(white, 1, 16 - x, 18 - y, 16 + x, 18 + y);
    for (const x of [14, 18]) for (const y of [13, 23]) dot(white, x, y);
    oval('sky', 16, 18, 2);
  }));
  add('bauble-heart', '桃心粉球', () => bauble('rose', () => heart('red', 16, 19, 6)));
  add('bauble-mint', '薄荷绿球', () => bauble('mint', () => {
    for (let x = 6; x <= 26; x++) {
      const y = 18 + Math.abs((x - 6) % 8 - 4);
      box(cream, x, y, 1, 2);
      if (x % 4 === 2) dot(white, x, y - 3);
    }
  }));
  add('bauble-night', '紫夜星球', () => bauble('plum', () => {
    star('gold', 16, 19, 7);
    shine(22, 15); shine(10, 21);
  }));
  add('lamp', '提灯', () => {
    oval('gold', 16, 6, 4);
    oval(null, 16, 6, 2);
    poly('red', 3, 12, 14, 5, 18, 5, 29, 12);
    box('gold', 6, 11, 20, 15);
    for (const x of [6, 11, 20, 24]) box('red', x, 11, 2, 15);
    box('red', 4, 10, 24, 3);
    box('red', 4, 25, 24, 4);
    box(cream, 14, 20, 4, 5);
    oval(white, 16, 17, 1, 2);
  });
  add('snowflake', '六角雪花', () => {
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      const p = (r, offset = 0) => [16 + Math.round(Math.sin(a + offset) * r), 16 + Math.round(Math.cos(a + offset) * r)];
      line('#7bc9df', 3, 16, 16, ...p(13));
      line(white, 1, 16, 16, ...p(13));
      for (const side of [-1, 1]) line('#cff8fa', 2, ...p(7), ...p(11, side * .34));
    }
    oval('sky', 16, 16, 5); shine(15, 15);
  });
  add('moon', '弯月', () => {
    oval('gold', 15, 16, 13);
    oval(null, 21, 11, 12);
    star('gold', 21, 12, 7);
    shine(8, 19);
    shine(26, 4);
  });
  add('shooting-star', '流星', () => {
    poly('gold', 10, 14, 30, 3, 15, 23);
    line(cream, 1, 18, 16, 29, 10);
    line('gold', 1, 11, 10, 21, 4);
    star('gold', 11, 20, 11); shine(9, 18);
  });
  add('bulb', '彩虹灯泡', () => {
    oval('gold', 16, 8, 6, 5);
    for (const y of [5, 8]) box(cocoa, 11, y, 11, 1);
    oval('red', 16, 19, 9, 11);
    line(cream, 1, 8, 17, 12, 19, 20, 19, 24, 17);
    poly('gold', 8, 18, 16, 20, 25, 18, 24, 22, 16, 24, 9, 22);
    line(white, 2, 11, 14, 13, 12);
    shine(19, 25);
  });
  add('candle', '冬青蜡烛', () => {
    oval('gold', 16, 6, 3, 5);
    oval(white, 16, 7, 1, 2);
    box(ink, 15, 9, 2, 5);
    box('red', 10, 12, 12, 15);
    box('snow', 10, 12, 12, 4);
    for (const [x, y] of [[11, 3], [15, 5], [19, 2]]) box('#ffefd9', x, 14, 2, y);
    for (const x of [7, 16, 25]) oval('fir', x, 26, 5, 3);
    ribbon('gold', 16, 27);
  });
  add('gem', '冰晶', () => {
    poly('sky', 2, 12, 8, 5, 24, 5, 30, 12, 16, 28);
    poly('blue', 3, 13, 29, 13, 16, 28);
    poly('sky', 10, 13, 22, 13, 16, 28);
    line(white, 1, 3, 12, 28, 12);
    line(white, 1, 9, 12, 15, 5, 22, 12);
    shine(8, 9);
  });
  add('windchime', '水晶风铃', () => {
    line('gold', 1, 9, 10, 9, 21);
    line('gold', 1, 16, 10, 16, 26);
    line('gold', 1, 23, 10, 23, 22);
    oval('sky', 9, 21, 3, 4);
    oval('sky', 23, 22, 3, 4);
    star('gold', 16, 26, 5);
    poly('blue', 2, 12, 16, 2, 30, 12);
    box('gold', 3, 11, 26, 3);
    shine(15, 7);
  });


  function strawberry(x, y, r) {
    oval('red', x, y, r);
    poly('red', x - r, y + 1, x + r + 1, y + 1, x, y + r + Math.ceil(r * .7));
    star('fir', x, y - r, Math.max(3, Math.round(r * .72)));
    if (r >= 6) {
      for (const dy of [-4, 0, 4, 8]) {
        for (const dx of [-5, 0, 5]) box(cream, x + dx + dy % 3, y + dy, 1, 2);
      }
      shine(x - 6, y - 3);
    }
  }
  function mug(m, drink) {
    oval(m, 24, 18, 6, 7);
    oval(null, 24, 18, 3, 4);
    box(m, 3, 11, 21, 14);
    oval(m, 13, 23, 10, 5);
    oval(m, 13, 12, 10, 4);
    oval(drink, 13, 12, 8, 2);
  }
  category = '甜点小铺';
  add('cookie-house', '姜饼屋', () => {
    house('wood', 'wood');
    for (const x of [6, 9, 12, 15, 18, 21, 24]) oval(x % 2 ? 'red' : 'fir', x, 16, 1);
    ribbon('red', 16, 7);
  });
  add('cocoa', '热可可', () => {
    mug('red', 'dark');
    heart('snow', 13, 21, 4);
    box('snow', 6, 9, 5, 4);
    box('snow', 11, 7, 5, 5);
    box('snow', 16, 10, 4, 3);
    line(cream, 2, 19, 10, 22, 4, 25, 4, 26, 6);
    line('red', 1, 20, 7, 22, 7);
  });
  add('cake', '草莓蛋糕', () => {
    box('wood', 3, 13, 26, 15);
    box('snow', 3, 18, 26, 5);
    for (const x of [6, 12, 18, 24]) oval('red', x, 20, 2, 1);
    box('snow', 3, 11, 26, 6);
    for (const x of [6, 11, 16, 21, 26]) oval('snow', x, 12, 3, 4);
    strawberry(16, 8, 4);
    oval('fir', 21, 7, 3, 1);
    box('snow', 2, 27, 28, 3);
  });
  add('strawberry', '冬日草莓', () => strawberry(16, 15, 10));
  add('lollipop', '漩涡棒棒糖', () => {
    line(cream, 3, 14, 15, 23, 29);
    oval('rose', 13, 12, 11);
    const path = [];
    for (let i = 0; i <= 52; i++) {
      const a = i * Math.PI / 13, r = i / 5.5;
      path.push(13 + Math.round(r * Math.sin(a)), 12 + Math.round(r * Math.cos(a)));
    }
    line(white, 2, ...path);
    ribbon('red', 19, 22);
  });
  add('flan', '焦糖布丁', () => {
    oval('snow', 16, 24, 14, 5);
    poly('gold', 8, 9, 24, 9, 28, 23, 24, 26, 8, 26, 4, 23);
    oval('wood', 16, 10, 8, 3);
    for (const [x, len] of [[9, 4], [13, 7], [18, 4], [21, 5]]) box('#a94b22', x, 10, 2, len);
    oval('snow', 16, 8, 5, 3);
    oval('red', 16, 5, 3);
    shine(10, 18);
  });
  add('donut', '莓果甜甜圈', () => {
    oval('wood', 16, 16, 13);
    oval('rose', 16, 15, 12);
    for (const x of [7, 13, 21, 24]) oval('#ff7287', x, 19, 2, 3);
    oval(cocoa, 16, 15, 5);
    oval(null, 16, 16, 4);
    const sprinkles = ['snow', 'blue', 'gold', 'red', 'mint'];
    for (let i = 0; i < 13; i++) {
      const x = Math.round(15 + 9 * Math.sin(i * .5)), y = Math.round(14 + 8 * Math.cos(i * .5));
      line(sprinkles[i % 5], 1, x, y, x + 2, y + (i % 2 ? 1 : -1));
    }
  });
  add('cupcake', '樱桃纸杯糕', () => {
    poly('rose', 4, 15, 28, 15, 24, 30, 8, 30);
    for (const x of [10, 14, 18, 22]) line(cream, 1, x, 18, x, 27);
    oval('snow', 16, 15, 12, 4);
    oval('snow', 15, 11, 9, 4);
    oval('snow', 16, 8, 6, 3);
    oval('red', 16, 5, 3);
    heart('red', 16, 23, 3);
  });
  add('choco', '巧克力', () => {
    box('dark', 5, 3, 22, 26);
    for (const x of [6, 13, 20]) for (const y of [4, 11]) box('dark', x, y, 6, 6);
    poly('red', 4, 19, 28, 13, 28, 30, 4, 30);
    line(cream, 2, 4, 18, 27, 12);
    star('gold', 16, 23, 6);
  });
  add('candy', '牛奶糖', () => {
    for (const s of [-1, 1]) {
      poly('rose', 16 + s * 6, 16, 16 + s * 14, 8, 16 + s * 14, 24);
      box('gold', 15 + s * 8, 12, 3, 8);
    }
    oval('red', 16, 16, 8, 9);
    line(white, 3, 10, 19, 21, 12);
    line(cream, 2, 14, 23, 23, 18);
    shine(12, 12);
  });
  add('cookie', '巧克力曲奇', () => {
    oval('wood', 16, 16, 13);
    oval('fur', 16, 15, 12);
    for (const [x, y] of [[10, 10], [7, 17], [13, 22], [14, 14], [19, 7], [23, 19], [20, 25]]) oval('dark', x, y, 2);
    for (const [x, y] of [[23, 7], [26, 12], [29, 16]]) oval(null, x, y, 3);
  });
  add('macarons', '马卡龙', () => {
    for (const [x, y, m] of [[15, 25, 'rose'], [18, 16, 'mint'], [14, 7, 'plum']]) {
      oval(m, x, y, 11, 5);
      box('snow', x - 11, y - 1, 23, 3);
      line(white, 1, x - 6, y - 3, x - 4, y - 4);
    }
  });

  category = '森林伙伴';
  function muzzle(x, y, m) {
    if (m) oval(m, x, y, 6, 4);
    line(ink, 1, x - 4, y, x - 3, y + 1, x - 2, y + 1, x, y, x + 2, y + 1, x + 3, y + 1, x + 4, y);
    oval(ink, x, y - 1, 1);
  }
  function furry(m, ears, details) {
    for (const s of [-1, 1]) {
      const x = n => 16 + s * n;
      if (ears === 'round') {
        oval(m, x(9), 9, 5);
        oval(m === 'dark' ? '#4c272b' : '#ff9981', x(9), 9, 3);
      } else if (ears === 'tall') {
        oval(m, x(6), 10, 4, 9);
        oval('#ff9981', x(6), 10, 2, 6);
      } else {
        poly(m, x(4), 9, x(12), 3, x(13), 17);
        poly('#ff9981', x(7), 10, x(11), 6, x(11), 13);
      }
    }
    oval(m, 16, 18, 13, 11);
    if (details) details();
    eyes(16, 17, 6);
    cheeks(16, 21, 9);
  }
  add('cat', '橘猫', () => {
    furry('fur', 'point', () => {
      for (const x of [12, 16, 20]) box('#b85623', x, 9, 2, x === 16 ? 5 : 3);
    });
    muzzle(16, 22, 'snow');
    for (const x of [2, 26]) for (const y of [19, 23]) box(ink, x, y, 5, 1);
  });
  add('bear', '蜂蜜熊', () => {
    furry('fur', 'round');
    muzzle(16, 22, 'snow');
  });
  add('rabbit', '棉花兔', () => {
    furry('snow', 'tall');
    muzzle(16, 22);
    ribbon('rose', 22, 11);
  });
  add('fox', '小狐狸', () => {
    furry('wood', 'point', () => {
      poly('snow', 3, 17, 16, 23, 29, 17, 26, 25, 16, 30, 6, 25);
    });
    oval(ink, 16, 22, 2, 1);
  });
  add('panda', '胖达', () => {
    furry('dark', 'round', () => {
      oval('snow', 16, 18, 13, 11);
      for (const x of [10, 22]) oval('dark', x, 17, 4, 5);
    });
    muzzle(16, 23);
  });
  add('penguin', '围巾企鹅', () => {
    oval('dark', 16, 16, 12, 14);
    for (const x of [11, 21]) oval('snow', x, 16, 6, 9);
    eyes(16, 14);
    poly('gold', 12, 17, 20, 17, 16, 21);
    cheeks(16, 17, 8);
    box('red', 4, 23, 24, 5);
    box('red', 19, 25, 6, 6);
    box('gold', 19, 26, 6, 2);
  });
  add('seal', '小海豹', () => {
    oval('snow', 16, 16, 14, 12);
    eyes(16, 15, 7);
    cheeks(16, 19, 10);
    muzzle(16, 21);
    oval(ink, 16, 18, 2, 1);
    for (const x of [4, 23]) for (const y of [20, 22]) box('#ae8973', x, y, 5, 1);
  });
  add('owl', '猫头鹰', () => {
    oval('wood', 16, 16, 12, 14);
    oval('snow', 16, 20, 8, 9);
    for (const x of [10, 22]) {
      oval('gold', x, 13, 7);
      oval('snow', x, 13, 5);
      oval(ink, x, 13, 3);
      shine(x - 1, 12);
      oval('gold', x, 27, 2);
    }
    poly('wood', 13, 17, 19, 17, 16, 21);
    for (const x of [6, 26]) oval('fur', x, 22, 3, 5);
  });
  add('duck', '小黄鸭', () => {
    line('gold', 3, 16, 9, 14, 3, 10, 2);
    line('gold', 3, 16, 8, 18, 3, 20, 3);
    oval('gold', 16, 17, 13, 12);
    eyes(16, 15, 6);
    cheeks(16, 19, 9);
    oval('wood', 16, 20, 6, 3);
    box(cocoa, 12, 20, 9, 1);
  });
  add('koala', '树袋熊', () => {
    for (const x of [7, 25]) {
      oval('gray', x, 12, 6, 7);
      oval('rose', x, 12, 4, 4);
    }
    oval('gray', 16, 18, 11, 11);
    eyes(16, 17, 6);
    oval('snow', 16, 23, 5, 4);
    oval('dark', 16, 20, 3, 4);
    cheeks(16, 21, 8);
  });
  add('frog', '小青蛙', () => {
    oval('fir', 16, 18, 14, 9);
    oval('mint', 16, 22, 10, 5);
    for (const x of [8, 24]) {
      oval('fir', x, 10, 6);
      oval('snow', x, 10, 4);
    }
    eyes(16, 10, 8);
    line(ink, 1, 10, 18, 13, 20, 19, 20, 22, 18);
    cheeks(16, 17, 10);
  });
  add('squirrel', '小松鼠', () => {
    furry('wood', 'point', () => {
      for (const x of [10, 22]) oval('fur', x, 22, 7);
      for (const x of [14, 18]) box(cream, x, 9, 1, 5);
    });
    box('snow', 14, 22, 5, 4);
    box(cocoa, 16, 22, 1, 3);
    muzzle(16, 21);
  });


  function flower(x, y, m) {
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      oval(m, x + Math.round(Math.cos(a) * 5), y + Math.round(Math.sin(a) * 5), 4);
    }
    oval('gold', x, y, 4);
    shine(x - 1, y - 1);
  }
  function landscape(x, y, w, h) {
    box('blue', x, y, w, h);
    oval('gold', x + 5, y + 4, 3);
    poly('mint', x, y + h, x, y + h - 3, x + 5, y + 7, x + 11, y + h);
    poly('fir', x + 6, y + h, x + 12, y + 5, x + w, y + h - 2, x + w, y + h);
    shine(x + 12, y + 3);
  }
  category = '写给你';
  add('heart', '红宝石心', () => {
    heart('red', 16, 16, 14);
    line('#ff7850', 1, 16, 25, 24, 16);
    line(white, 2, 6, 11, 7, 8, 9, 7);
    shine(22, 9);
  });
  add('plane', '纸飞机', () => {
    poly('snow', 2, 15, 30, 3, 9, 29, 8, 19);
    poly('gray', 9, 19, 30, 3, 10, 29);
    poly('snow', 11, 21, 30, 3, 25, 28);
    heart('red', 21, 19, 4);
  });
  add('camera', '复古相机', () => {
    box('dark', 6, 5, 5, 4);
    box('gray', 13, 4, 10, 6);
    box('snow', 2, 8, 28, 18);
    box('wood', 2, 12, 28, 10);
    box('gold', 24, 9, 4, 3);
    oval('gray', 16, 17, 9);
    oval('dark', 16, 17, 7);
    oval('blue', 16, 17, 5);
    oval(ink, 16, 17, 3);
    shine(14, 15);
    dot(white, 19, 20);
  });
  add('photo', '拍立得', () => {
    box('snow', 4, 4, 24, 26);
    landscape(7, 7, 18, 15);
    box('wood', 14, 1, 4, 7);
    heart('rose', 22, 26, 2);
    line('#b1887d', 1, 8, 25, 10, 26, 13, 25, 16, 26);
  });
  add('ticket', '双人车票', () => {
    box('gold', 2, 7, 28, 18);
    box('red', 4, 9, 24, 14);
    for (const x of [2, 29]) oval(null, x, 16, 3);
    for (let y = 8; y < 24; y += 3) box(cream, 20, y, 1, 2);
    star('gold', 12, 16, 7);
    box(cream, 23, 11, 2, 10);
  });
  add('daisy', '雏菊', () => {
    line('fir', 3, 16, 28, 16, 11);
    oval('fir', 10, 23, 5, 3);
    oval('fir', 22, 21, 5, 3);
    flower(16, 11, 'snow');
  });
  add('rose', '一枝玫瑰', () => {
    line('fir', 3, 15, 13, 16, 29);
    poly('fir', 16, 26, 4, 22, 3, 18, 10, 18);
    poly('fir', 16, 24, 21, 17, 29, 16, 26, 21);
    oval('red', 16, 10, 9);
    poly('red', 7, 4, 23, 15, 14, 20, 8, 15);
    line('#941b29', 2, 15, 11, 13, 8, 17, 6, 21, 8, 16, 13, 10, 16);
    line('#ff9170', 1, 8, 7, 14, 11);
  });
  add('wish-bottle', '许愿瓶', () => {
    box('sky', 11, 6, 10, 8);
    box('wood', 12, 2, 8, 6);
    oval('sky', 16, 20, 11, 10);
    poly('snow', 10, 15, 16, 13, 22, 24, 15, 27);
    line('red', 2, 14, 21, 19, 18);
    ribbon('red', 16, 10);
    shine(10, 17);
    shine(23, 23);
  });
  add('key', '秘密钥匙', () => {
    line('gold', 5, 18, 13, 5, 26);
    line('gold', 3, 7, 26, 10, 29);
    line('gold', 3, 11, 22, 14, 25);
    line(white, 1, 15, 14, 4, 25);
    oval('gold', 21, 10, 9);
    heart(null, 21, 10, 5);
    shine(16, 6);
  });
  add('lock', '同心锁', () => {
    oval('gold', 16, 12, 9, 10);
    oval(null, 16, 12, 5, 6);
    box('red', 4, 12, 24, 17);
    heart('gold', 16, 20, 7);
    oval(ink, 16, 19, 2);
    box(ink, 15, 20, 3, 4);
  });
  add('diary', '心愿日记', () => {
    box('red', 5, 2, 22, 27);
    box('snow', 7, 24, 20, 4);
    box('wood', 7, 3, 3, 22);
    box('gold', 12, 5, 12, 2);
    heart('gold', 18, 15, 5);
    poly('fir', 20, 25, 24, 25, 24, 31, 22, 29, 20, 31);
  });
  add('music-box', '音乐盒', () => {
    box('wood', 5, 6, 22, 22);
    box('dark', 7, 8, 18, 13);
    box('gold', 3, 20, 26, 8);
    box('red', 4, 22, 24, 4);
    oval('gold', 16, 24, 2);
    line('gold', 2, 13, 15, 13, 7, 22, 4, 22, 12);
    oval('gold', 11, 15, 3, 2);
    oval('gold', 20, 13, 3, 2);
    shine(8, 5);
  });

  category = '日常收藏';
  add('milk-tea', '珍珠奶茶', () => {
    line('rose', 3, 16, 12, 20, 2);
    poly('snow', 5, 10, 27, 10, 24, 30, 8, 30);
    poly('fur', 7, 14, 25, 14, 22, 28, 10, 28);
    box('rose', 4, 8, 24, 4);
    for (const [x, y] of [[12, 25], [16, 26], [20, 25], [14, 22], [19, 21]]) oval(ink, x, y, 1);
    box(white, 10, 15, 2, 5);
  });
  add('coffee', '咖啡', () => {
    mug('mint', 'dark');
    line(white, 1, 9, 8, 11, 6, 9, 4, 10, 2);
    line(cream, 2, 15, 8, 17, 5, 16, 2);
    oval('wood', 13, 21, 3, 4);
    line(cocoa, 1, 12, 18, 14, 21, 12, 24);
  });
  add('perfume', '香水', () => {
    box('dark', 10, 2, 12, 6);
    box('gold', 12, 8, 8, 4);
    box('rose', 5, 12, 22, 17);
    box('snow', 10, 16, 12, 10);
    heart('rose', 16, 21, 4);
    box(white, 7, 14, 1, 7);
    ribbon('gold', 16, 11);
  });
  add('gamepad', '游戏手柄', () => {
    line(ink, 2, 16, 13, 16, 7, 20, 5);
    oval('snow', 9, 18, 7, 9);
    oval('snow', 23, 18, 7, 9);
    box('snow', 9, 9, 14, 12);
    box(ink, 5, 15, 8, 3);
    box(ink, 8, 12, 3, 9);
    oval('red', 25, 15, 2); oval('blue', 21, 18, 2);
    box('gray', 14, 18, 4, 2);
  });
  add('headphones', '耳机', () => {
    oval('rose', 16, 16, 14, 13);
    oval(null, 16, 17, 10, 10);
    box(null, 9, 20, 14, 10);
    for (const x of [7, 25]) {
      oval('rose', x, 21, 5, 7);
      oval('snow', x, 21, 3, 5);
      heart('rose', x, 21, 2);
    }
  });
  add('mic', '麦克风', () => {
    box('dark', 14, 19, 4, 8);
    box('gold', 9, 26, 14, 4);
    line('gold', 3, 6, 13, 6, 18, 11, 23, 21, 23, 26, 18, 26, 13);
    oval('gray', 16, 11, 7, 10);
    for (const y of [7, 11, 15]) for (const x of [10, 18]) box(ink, x, y, 5, 2);
    shine(14, 5);
  });
  add('laptop', '笔记本电脑', () => {
    box('gray', 4, 5, 24, 18);
    landscape(6, 7, 20, 14);
    poly('snow', 4, 22, 28, 22, 31, 27, 1, 27);
    box('gray', 2, 26, 28, 2);
    box('gray', 12, 24, 8, 2);
  });
  add('umbrella', '小红伞', () => {
    line('gold', 2, 15, 3, 15, 7);
    oval('red', 16, 16, 14, 11);
    box(null, 1, 16, 30, 13);
    poly('snow', 10, 16, 13, 6, 19, 6, 22, 16);
    for (const x of [6, 16, 26]) oval(x === 16 ? 'snow' : 'red', x, 16, 4, 2);
    line('gold', 2, 15, 16, 15, 26, 12, 29, 9, 27, 9, 25);
    shine(8, 11);
  });
  add('clock', '闹钟', () => {
    for (const x of [7, 25]) {
      oval('red', x, 7, 5, 4);
      box('gold', x - 1, 23, 3, 6);
    }
    oval('red', 16, 17, 12);
    oval('snow', 16, 17, 9);
    for (const [x, y] of [[16, 10], [16, 24], [9, 17], [23, 17]]) box(cocoa, x, y, 2, 1);
    line(ink, 1, 16, 12, 16, 17, 20, 20);
    oval('red', 16, 17, 1);
  });
  add('phone', '复古电话', () => {
    poly('red', 7, 13, 25, 13, 30, 27, 2, 27);
    box('dark', 3, 26, 26, 3);
    line('red', 5, 4, 11, 7, 6, 25, 6, 28, 11);
    oval('red', 5, 11, 4, 3);
    oval('red', 27, 11, 4, 3);
    oval('snow', 16, 20, 6);
    oval('dark', 16, 20, 3);
    oval('gold', 16, 20, 2);
  });
  add('train', '蒸汽小火车', () => {
    box('red', 4, 8, 12, 17);
    box('dark', 2, 6, 16, 4);
    box('sky', 7, 11, 6, 7);
    box('gold', 20, 9, 5, 7);
    box('dark', 19, 7, 7, 3);
    box('fir', 16, 14, 12, 10);
    box('gold', 3, 22, 27, 3);
    for (const x of [8, 17, 25]) {
      oval('dark', x, 25, 4); oval('red', x, 25, 2);
    }
    shine(10, 13);
  });
  add('vinyl', '黑胶唱片', () => {
    oval('dark', 16, 16, 14);
    for (const r of [10, 12]) {
      line('#bca0a9', 1, 16 - r, 14, 18 - r, 10, 22 - r, 7);
      line('#88677a', 1, 16 + r, 18, 14 + r, 22, 10 + r, 25);
    }
    oval('red', 16, 16, 6);
    oval('gold', 16, 16, 3);
    oval(ink, 16, 16, 1);
  });


  function bake(sprite) {
    if (!atlas) {
      const canvas = document.createElement('canvas');
      canvas.width = N * 10;
      canvas.height = N * Math.ceil(items.length / 10);
      atlas = canvas.getContext('2d');
    }
    pixels = Array(N * N).fill(null);
    sprite.paint();
    const data = atlas.createImageData(N, N);
    let minX = N, maxX = 0, minY = N, maxY = 0;
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const i = y * N + x;
        let color = pixels[i];
        if (!color && ((x && pixels[i - 1]) || (x < N - 1 && pixels[i + 1]) || pixels[i + N] || pixels[i - N])) color = ink;
        if (!color) continue;
        const rgb = parseInt(color.slice(1), 16);
        data.data[i * 4] = rgb >>> 16;
        data.data[i * 4 + 1] = (rgb >>> 8) & 255;
        data.data[i * 4 + 2] = rgb & 255;
        data.data[i * 4 + 3] = 255;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x);
        minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
    }
    pixels = null;
    const left = sprite.index % 10 * N, top = Math.floor(sprite.index / 10) * N;
    atlas.putImageData(data, left, top);
    sprite.bounds = [left + minX, top + minY, maxX + 1 - minX, maxY + 1 - minY];
  }
  function draw(ctx, id, x, y, size) {
    const sprite = sprites.get(id);
    if (!sprite || size <= 0) return false;
    if (!sprite.bounds) bake(sprite);
    const [sx, sy, w, h] = sprite.bounds;
    const scale = size * .935 / Math.max(w, h);
    const smoothing = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(atlas.canvas, sx, sy, w, h, x - w * scale / 2, y - h * scale / 2, w * scale, h * scale);
    ctx.imageSmoothingEnabled = smoothing;
    return true;
  }
  window.TreeOrnaments = { items, draw };
})();
