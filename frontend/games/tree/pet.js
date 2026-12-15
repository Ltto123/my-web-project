/* 小院和树下的小德牧、玩具球与空中雪橇。场景统一授时，静止时复用上次绘制的像素帧。 */
(() => {
  'use strict';
  const ink = 0x251721, coat = 0x392731, fur = 0x593836, brown = 0x8c4a2d;
  const tan = 0xc77136, honey = 0xf2a64d, biscuit = 0xffcd7b, cream = 0xffe8a9;
  const white = 0xfffae7, blush = 0xef856b, pink = 0xff8f89, tongue = 0xe64759;
  const wine = 0x75172c, red = 0xd52b30, coral = 0xff5743, gold = 0xffb633;
  const green = 0x26735c, mint = 0x7dc78c, ice = 0x8ed5de, shade = 0xc88e6b;
  const TAU = Math.PI * 2;
  const { round, sin, cos } = Math;
  const puppy = {}, train = {}, toy = {};
  let buf, w, h, ox, oy;

  // 三张按需创建的小画布，总计不到 18,000 个像素。整数栅格上绘制，放大不插值。
  function frame(layer, key, width, height, paint) {
    if (layer.key === key) return;
    if (!layer.canvas) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      layer.canvas = canvas;
      layer.ctx = canvas.getContext('2d');
      layer.image = layer.ctx.createImageData(width, height);
    }
    buf = layer.image.data;
    buf.fill(0);
    w = width; h = height;
    origin(0, 0);
    paint();
    layer.ctx.putImageData(layer.image, 0, 0);
    layer.key = key;
  }
  function stamp(ctx, layer, x, y, scale) {
    const width = layer.canvas.width * scale, height = layer.canvas.height * scale;
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(layer.canvas, x - width / 2, y - height / 2, width, height);
    ctx.imageSmoothingEnabled = smooth;
  }
  function origin(x, y) { ox = round(x); oy = round(y); }
  function rect(c, x, y, width, height) {
    const x0 = Math.max(0, ox + x), x1 = Math.min(w, ox + x + width);
    const y0 = Math.max(0, oy + y), y1 = Math.min(h, oy + y + height);
    for (let v = y0; v < y1; v++) {
      let i = (v * w + x0) * 4;
      for (let u = x0; u < x1; u++) {
        buf[i++] = c >> 16; buf[i++] = (c >> 8) & 255; buf[i++] = c & 255; buf[i++] = 255;
      }
    }
  }
  function oval(c, x, y, rx, ry = rx) {
    for (let dy = -ry; dy <= ry; dy++) {
      const dx = Math.floor((rx + .27) * Math.sqrt(1 - (dy / (ry + .25)) ** 2));
      rect(c, x - dx, y + dy, dx * 2 + 1, 1);
    }
  }
  function line(c, radius, ...p) {
    for (let i = 2; i < p.length; i += 2) {
      const x = p[i - 2], y = p[i - 1], dx = p[i] - x, dy = p[i + 1] - y;
      const count = Math.max(1, Math.abs(dx), Math.abs(dy));
      for (let j = 0; j <= count; j++) oval(c, round(x + j * dx / count), round(y + j * dy / count), radius);
    }
  }
  function poly(c, ...p) {
    let top = h, bottom = -h;
    for (let i = 1; i < p.length; i += 2) {
      top = Math.min(top, p[i]); bottom = Math.max(bottom, p[i]);
    }
    const crossings = [];
    for (let y = top; y < bottom; y++) {
      crossings.length = 0;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        const yi = p[i + 1], yj = p[j + 1];
        if ((yi > y) !== (yj > y)) crossings.push(round(p[i] + (y - yi) * (p[j] - p[i]) / (yj - yi)));
      }
      crossings.sort((a, b) => a - b);
      for (let k = 0; k < crossings.length; k += 2) rect(c, crossings[k], y, crossings[k + 1] - crossings[k] + 1, 1);
    }
  }
  function sparkle(x, y, c, r) {
    rect(c, x - r, y, r * 2 + 1, 1);
    rect(c, x, y - r, 1, r * 2 + 1);
    if (r > 1) rect(white, x, y, 1, 1);
  }
  function heart(x, y) {
    poly(wine, x - 5, y, x - 4, y - 3, x - 2, y - 4, x, y - 2, x + 2, y - 4, x + 4, y - 3,
      x + 5, y, x, y + 6);
    poly(coral, x - 4, y, x - 3, y - 2, x - 2, y - 2, x, y - 1, x + 2, y - 2, x + 3, y - 2,
      x + 4, y, x, y + 4);
    rect(white, x - 3, y - 1, 2, 1);
  }

  function ear(side, lean, fold) {
    const x = side * (15 + lean), y = -21 + fold;
    const p = side;
    poly(ink, 4*p, -9, x - 3*p, y, x + p, y - 1, x + 3*p, y + 4, 18*p, -6, 14*p, 1);
    poly(tan, 6*p, -9, x - 2*p, y + 1, x, y, x + 2*p, y + 5, 16*p, -6, 13*p, -2);
    poly(biscuit, 6*p, -9, x, y, x + p, y + 6, 15*p, -7, 13*p, -3);
    poly(brown, 8*p, -8, x, y + 4, 14*p, -5, 12*p, -3);
    poly(blush, 10*p, -9, x, y + 7, 13*p, -6);
    line(honey, 0, x - 3*p, y + 4, 8*p, -8);
  }
  function face(turn, blink, rest, happy, earWiggle, lick) {
    for (const p of [-1, 1]) {
      const lean = round(rest * 3 + p * earWiggle * (1 - rest));
      ear(p, lean, Math.max(round(rest * 9), lean));
    }
    oval(ink, 0, 0, 16, 12);
    oval(ink, 0, 5, 17, 8);
    oval(coat, 0, 0, 15, 11);
    oval(tan, 0, 5, 16, 7);
    oval(honey, 0, 5, 15, 6);
    oval(coat, turn, 0, 13, 10);
    line(fur, 1, -12, -6, -8, -9, -3, -10, 4, -9);
    line(brown, 0, -9, -8, -6, -10, -3, -10);
    poly(fur, turn - 4, -9, turn, -8, turn + 3, -10, turn + 1, -5, turn - 1, -3);
    for (const side of [-1, 1]) {
      const x = turn + side * 7;
      poly(honey, x - 4*side, 3, x, 0, x + side*6, -2, x + side*6, 6, x, 9);
      oval(tan, x, -4, 3, 2);
      oval(honey, x - side, -4, 2, 1);
      rect(biscuit, x - 1, -5, 2, 1);
      oval(blush, x + 4*side, 6, 2, 1);
      if (blink) {
        const curve = happy ? -2 : 1;
        line(ink, 1, x - 3, 2, x, 2 + curve, x + 3, 2);
        if (rest > .8) rect(brown, x - 1, 4, 3, 1);
      } else {
        oval(ink, x, 1, 3, 3);
        oval(0x190f19, x, 1, 2, 3);
        rect(brown, x - 1, 3, 3, 1);
        rect(white, x - 2, -1, 2, 2);
        rect(cream, x + 1, 2, 1, 1);
      }
    }
    const nose = turn * 2;
    oval(cream, nose, 9, 8, 4);
    oval(fur, nose, 7, 7, 5);
    for (const side of [-1, 1]) oval(coat, nose + side * 3, 7, 4, 3);
    oval(0x180f1a, nose, 5, 4, 3);
    rect(0x927277, nose - 2, 3, 3, 1);
    rect(white, nose - 2, 3, 1, 1);
    if (happy) {
      oval(ink, nose, 10, 4, 3);
      oval(tongue, nose, 12 + lick, 3, 3);
      oval(pink, nose, 13 + lick, 2, 2);
      rect(tongue, nose, 11 + lick, 1, 3);
    } else {
      line(ink, 0, nose - 5, 9, nose - 3, 10, nose, 9, nose + 3, 10, nose + 5, 9);
    }
  }
  function paw(x, y, up) {
    oval(ink, x, y, 5, 4);
    oval(up ? biscuit : honey, x, y, 4, 3);
    if (up) {
      oval(brown, x, y + 1, 2, 1);
      for (const dx of [-2, 0, 2]) rect(brown, x + dx, y - 2, 1, 2);
    } else {
      oval(biscuit, x, y - 1, 3, 2);
      for (const dx of [-2, 1]) rect(tan, x + dx, y + 1, 1, 2);
      rect(cream, x - 2, y - 2, 3, 1);
    }
  }
  function body(wag, rest, happy, stretch, lift) {
    const tipX = 49 + round(wag * 4), tipY = 32 + round(rest * 11 + wag * 6);
    line(ink, 4, 37, 46, 46, 45, tipX, tipY + 4);
    line(coat, 3, 37, 46, 46, 45, tipX, tipY + 4);
    line(fur, 1, 40, 44, 46, 43, tipX - 1, tipY + 4);
    oval(ink, tipX, tipY + 2, 4, 5);
    oval(tan, tipX, tipY + 2, 3, 4);
    oval(biscuit, tipX - 1, tipY + 1, 2, 3);
    if (rest > .65) {
      oval(ink, 31, 42, 18, 11);
      oval(coat, 31, 42, 17, 10);
      oval(fur, 35, 40, 11, 7);
      oval(tan, 39, 46, 8, 5);
      paw(13, 49, false);
      paw(32, 49, false);
      return;
    }
    oval(ink, 28, 39, 15, 14);
    oval(coat, 28, 39, 14, 13);
    oval(fur, 31, 40, 11, 10);
    for (const p of [-1, 1]) {
      const x = 28 + p * 11;
      oval(ink, x, 45, 6, 7);
      oval(tan, x, 45, 5, 6);
      oval(fur, x, 43, 5, 4);
      oval(honey, x, 48, 4, 3);
      rect(biscuit, x - 2, 47, 3, 2);
    }
    oval(tan, 26, 38, 10, 10);
    poly(honey, 15, 35, 38, 35, 26, 49);
    poly(cream, 16, 36, 36, 36, 30, 42, 29, 40, 26, 45, 23, 40, 22, 42);
    for (const side of [-1, 1]) {
      const isUp = (happy && stretch > 0) || (lift && side === -1);
      const x = 26 + side * (isUp ? 11 + stretch : 6);
      const y = isUp ? 41 - stretch : 49;
      line(brown, 4, 26 + side * 6, 39, x, y);
      line(honey, 3, 26 + side * 6, 39, x, y);
      paw(x, y, isUp);
    }
    line(wine, 3, 35, 32, 40, 37, 42, 41);
    line(red, 2, 35, 32, 40, 37, 42, 41);
    rect(gold, 39, 38, 5, 1);
    line(wine, 3, 13, 31, 25, 35, 38, 31);
    line(red, 2, 13, 31, 25, 35, 38, 31);
    line(coral, 0, 13, 30, 25, 34, 38, 30);
    oval(brown, 25, 37, 3);
    oval(gold, 25, 37, 2);
    rect(white, 24, 36, 2, 1);
    rect(brown, 25, 38, 1, 2);
  }
  function paintPuppy(t, happy, sleep, beg, mirrored) {
    const phase = t % 12;
    const n = happy || beg ? 0 : sleep ? 1 : Math.max(0, Math.min(1, (phase - 4.6) * 2, (8.75 - phase) * 2));
    const rest = n * n * (3 - 2 * n);
    const watching = !happy && !sleep && !beg && phase >= 9.5;
    const bounce = happy ? Math.max(0, sin(t * TAU * 1.65)) : 0;
    const breath = sin(t * TAU * .75);
    const jump = round(8 * bounce);
    const look = watching ? 2 * sin(phase * 2) : 1.6 * sin(phase * 1.5);
    const turn = beg ? 1 : happy ? round(sin(t * 6)) : round((1 - rest) * look - rest);
    const blink = happy ? bounce > .72 : rest > .08 || (phase > 1.5 && phase < 1.72) || (phase > 9 && phase < 9.18);
    const wag = rest * breath * .24 + (1 - rest) * sin(t * TAU * (happy || beg ? 3.2 : 1.25));
    const dx = watching ? turn : 0;
    origin(8 + dx, 8 - jump);
    body(wag, rest, happy, beg ? round(3 + sin(t * 8) * 2) : round(bounce * 4), beg || (watching && phase > 10.5 && phase < 11.4));
    const nod = Math.max(22, 22 + round(breath * .7) + 16 * rest);
    origin(8 + dx + 25 + turn - 4 * rest, 8 + nod - jump);
    face(turn, blink, rest, happy, round(sin(t * 5)), round(bounce * 2));
    origin(8, 8);
    if (beg) {
      sparkle(1, 32 + round(2 * breath), cream, 2);
      sparkle(9, 24 - round(2 * breath), gold, 2);
    } else if (happy) {
      const rise = (t * 1.3) % 1;
      heart(49, 15 - round(14 * rise));
      sparkle(3, 15 - round(3 * wag), cream, 2);
      sparkle(55, 20 + round(3 * wag), white, 1);
    } else if (rest > .94) {
      for (let k = 0; k < 2; k++) {
        const rise = (t * .8 + k / 2) % 1;
        const x = 34 + round(rise * 8), y = 19 - round(rise * 15), r = 3 + round(rise * 3);
        // 朝左时画布会翻转，睡觉的 Z 仍正向显示。
        const a = mirrored ? x+r : x, b = mirrored ? x : x+r;
        line(cream, 0, a, y, b, y, a, y + r, b, y + r);
      }
    } else if (watching) {
      const x = 25 + round(22 * sin(phase * 2)), y = -5 + round((phase - 9.5) * 17);
      sparkle(x, y, white, 3);
      for (const d of [-1, 1]) line(ice, 0, x - 2*d, y - 2, x + 2*d, y + 2);
    }
  }

  function paintBall(x,y) {
    oval(ink, x,y,6);
    oval(wine, x,y,5);
    oval(red, x,y-1,5,4);
    oval(coral, x-1,y-2,3,2);
    line(cream, 1, x-4,y, x-1,y+1, x+2,y, x+4,y-2);
    line(gold, 0, x-4,y+2, x-1,y+3, x+2,y+2, x+4,y);
    rect(white, x-3,y-3,3,2);
  }
  function ball(ctx, x, y, diameter, rotation = 0) {
    frame(toy, 1, 13, 13, () => paintBall(6,6));
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(rotation);
    stamp(ctx, toy, 0,0, diameter / 13);
    ctx.restore();
  }

  // 脚落地后向后蹬，离地时弯膝前送。慢走时对角换脚，奔跑时前后腿成对伸展。
  function leg(x,y,phase,rear,near,fast,moving,air) {
    const swing = moving ? cos(phase) : 0;
    const lift = moving ? Math.max(0, -sin(phase)) : 0;
    const footX = x + round((fast ? 10 : 6) * swing) + (near ? 0 : 3);
    const footY = 57 - air - round(lift * (fast ? 6 : 4));
    const kneeX = round((x+footX)/2 + (rear ? 3 : -2) * (1+lift));
    const kneeY = round((y+footY)/2);
    const legColor = near ? honey : tan;
    line(ink, 4, x,y, kneeX,kneeY, footX,footY);
    line(legColor, 3, x,y, kneeX,kneeY, footX,footY);
    oval(ink, footX+1,footY, 5,3);
    oval(near ? biscuit : tan, footX+1,footY, 4,2);
    line(near ? cream : honey, 0, footX,footY-2, footX+2,footY-2);
    rect(near ? tan : brown, footX+2,footY,1,2);
  }
  function profileHead(x,y,fold,blink,low,mood,t) {
    origin(x,y);
    // 耳根藏在头后，跑动时耳尖向后压。
    for (const offset of [-11,6]) {
      const tipX = offset - 3 - fold, tipY = -22 + fold;
      poly(ink, offset-5,-2, tipX-2,tipY+1, tipX+1,tipY, offset+8,-7, offset+4,-1);
      poly(honey, offset-4,-4, tipX,tipY+2, offset+6,-7, offset+2,-3);
      poly(brown, offset-3,-5, tipX+1,tipY+6, offset+4,-7);
      poly(blush, offset-3,-6, tipX+2,tipY+8, offset+2,-6);
      line(cream, 0, tipX,tipY+2, tipX+3,tipY+5);
    }
    oval(ink, -1,0,15,13);
    oval(coat, -1,0,14,12);
    line(fur, 1, -13,-4, -10,-8, -5,-10, 3,-10);
    line(brown, 0, -12,-6, -9,-9, -4,-10);
    oval(tan, -2,6,12,6);
    oval(honey, -1,6,12,5);
    poly(honey, -11,7, -12,0, -6,3, 1,4, 8,8);
    oval(blush, -5,5,3,1);
    const eyeY = low ? 2 : 0, muzzleY = low ? 10 : 5;
    oval(honey, 2,eyeY-5,3,2);
    rect(biscuit, 1,eyeY-6,3,1);
    if (blink) line(ink,1, -1,eyeY+1, 2,eyeY, 5,eyeY+1);
    else {
      oval(ink, 2,eyeY,4,4);
      rect(brown, 2,eyeY+2,2,1);
      rect(white, 0,eyeY-2,3,2);
      rect(cream, 4,eyeY,1,1);
    }
    const nose=low ? 12 : 16;
    oval(ink, nose-5,muzzleY+2,8,6);
    oval(cream, nose-5,muzzleY+2,7,5);
    oval(fur, nose-3,muzzleY,6,4);
    oval(coat, nose-2,muzzleY+1,5,3);
    oval(ink, nose,muzzleY-2,4,3);
    rect(white, nose-2,muzzleY-4,3,1);
    if (mood==='fetch') {
      paintBall(nose-3,muzzleY+7);
    } else if (low) {
      line(brown,0, nose-8,muzzleY+3, nose-6,muzzleY+4, nose-2,muzzleY+3);
    } else {
      const lick=round(sin(t * 15));
      oval(ink, nose-6,muzzleY+5,4,4);
      oval(tongue, nose-6,muzzleY+6+lick,3,3);
      oval(pink, nose-6,muzzleY+7+lick,2,2);
    }
  }
  function paintProfile(t,mood) {
    const fast = mood==='run' || mood==='fetch';
    const low = mood==='sniff' || mood==='eat';
    const a = t * TAU * (fast ? 2.35 : 1.42);
    const air = fast ? round(4 * Math.max(0,cos(a))) : 0;
    const bob = low ? 0 : round(cos(2*a)) - air;
    const back=41+bob, chest=back+(low ? 5 : 0);
    // 尾巴的末端比腰部慢半拍。
    const tipY=back-10+round(sin(a-.8)*5);
    line(ink,4, 18,back, 9,back-2, 5,tipY);
    line(coat,3, 18,back, 9,back-2, 5,tipY);
    line(fur,1, 15,back-2, 10,back-3, 6,tipY);
    oval(tan, 5,tipY,3,3);
    oval(biscuit, 5,tipY-1,2,2);
    leg(17,back+2, a+(fast ? Math.PI+.85 : 0),true,false,fast,!low,air);
    leg(36,chest+1, a+(fast ? .85 : Math.PI),false,false,fast,!low,air);
    oval(ink, 26,back,18,11);
    oval(coat, 26,back,17,10);
    oval(fur, 23,back-4,11,5);
    oval(tan, 24,back+6,12,4);
    oval(biscuit, 27,back+7,10,3);
    oval(ink, 36,chest-2,11,13);
    oval(honey, 36,chest-2,10,12);
    oval(coat, 31,back-3,10,8);
    oval(cream, 42,chest,4,7);
    leg(17,back+2, a+Math.PI,true,true,fast,!low,air);
    leg(36,chest+1, a,false,true,fast,!low,air);
    oval(tan, 17,back+3,6,6);
    oval(honey, 18,back+4,5,5);
    oval(honey, 36,chest+2,5,5);
    // 围巾结和飘带。
    const edge = back - (fast ? 15 : 8) + round(sin(a+1)*3);
    const end = fast ? 12 : 15;
    line(wine,3, 34,chest-5, 24,back-10, end,edge);
    line(red,2, 34,chest-5, 24,back-10, end,edge);
    line(coral,0, 32,chest-7, 24,back-11, end,edge-1);
    rect(gold,end+1,edge-2,2,4);
    line(wine,3, 31,chest-7, 38,chest-1, 47,chest-1);
    line(red,2, 31,chest-7, 38,chest-1, 47,chest-1);
    oval(brown, 42,chest+2,3);
    oval(gold, 42,chest+2,2);
    rect(white,41,chest+1,2,1);
    const nibble = mood==='eat';
    const dip = sin(t * (nibble ? 18 : 10));
    const hx = low ? 47+round(sin(t*5)*2) : 46;
    const hy = low ? 42+round(dip*2) : 29+bob;
    const fold = (fast ? 5 : 2) + round(sin(a)*1.5);
    profileHead(hx,hy,fold,(nibble && dip>.1) || t%3.3>3.15,low,mood,t);
    if (nibble) {
      origin(0,0);
      oval(brown,57,59,5,2);
      oval(biscuit,57,58,4,2);
      rect(tan,55,57,2,1);
      rect(tan,58,58,1,1);
      rect(gold,64,54+round(4*dip),2,2);
      rect(cream,67,57-round(dip*2),2,2);
    }
  }
  function draw(ctx, x, y, size, time = 0, state = 'idle', facing = 1) {
    const tick = Math.floor(time / 65);
    frame(puppy, state + (facing<0 ? '<' : '>') + tick, 72, 72, () => {
      if (state==='walk'||state==='run'||state==='fetch'||state==='sniff'||state==='eat') {
        paintProfile(tick*.065,state);
      } else {
        paintPuppy(tick*.065,state==='happy',state==='sleep',state==='beg',facing<0);
      }
    });
    if (facing<0) {
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(-1,1);
      stamp(ctx,puppy,0,0,size/56);
      ctx.restore();
    } else stamp(ctx,puppy,x,y,size/56);
  }

  function parcel(x, y, m, band, width, height) {
    rect(ink, x - 1, y - 1, width + 2, height + 2);
    rect(m, x, y, width, height);
    rect(band, x + Math.floor(width / 2) - 1, y, 3, height);
    rect(band, x, y + 3, width, 2);
    const center = x + Math.floor(width / 2);
    for (const p of [-1, 1]) {
      line(band, 0, center, y, center + 3*p, y - 3, center + 4*p, y - 1, center, y);
    }
  }
  function carriage(bob) {
    origin(0, 1 + bob);
    // 金色滑轨、雪橇和车上的礼物各自有轮廓，以免缩小时融成一团。
    for (const x of [18, 42]) {
      line(brown, 2, x, 45, x + 4, 52);
      line(gold, 1, x, 45, x + 4, 52);
    }
    const rail = [6, 52, 54, 52, 61, 48, 63, 43, 60, 42];
    line(brown, 2, ...rail);
    line(gold, 1, ...rail);
    line(cream, 0, 6, 51, 54, 51, 61, 47);
    oval(brown, 18, 27, 12, 12);
    oval(tan, 17, 26, 11, 10);
    parcel(9, 14, green, gold, 13, 15);
    parcel(20, 20, gold, wine, 14, 13);
    // 圣诞老人
    oval(wine, 37, 29, 13, 11);
    oval(red, 38, 28, 12, 10);
    oval(white, 38, 18, 10, 11);
    oval(biscuit, 41, 15, 8, 6);
    poly(wine, 22, 14, 26, 4, 33, 1, 42, 4, 47, 12);
    poly(red, 23, 13, 29, 4, 34, 3, 41, 5, 46, 11);
    line(coral, 0, 27, 8, 33, 4, 36, 4);
    line(white, 2, 30, 12, 46, 11);
    oval(white, 22, 14, 3);
    oval(ink, 44, 15, 1, 2);
    rect(white, 44, 14, 1, 1);
    oval(blush, 41, 18, 2, 1);
    oval(coral, 49, 17, 2);
    oval(shade, 44, 22, 5, 3);
    oval(wine, 46, 21, 2, 2);
    oval(white, 43, 20, 4, 2);
    line(white, 2, 39, 25, 44, 27, 49, 23);
    line(wine, 4, 35, 29, 50, 31);
    line(red, 3, 35, 28, 50, 30);
    rect(white, 48, 26, 4, 8);
    oval(green, 54, 30, 4);
    rect(mint, 53, 27, 3, 1);
    poly(wine, 2, 21, 12, 22, 24, 33, 54, 33, 60, 28, 59, 39, 49, 48, 15, 48);
    poly(red, 5, 23, 10, 24, 23, 35, 56, 35, 53, 41, 47, 45, 15, 45);
    line(gold, 1, 3, 21, 11, 22, 24, 33, 53, 33, 60, 29);
    line(cream, 0, 3, 20, 11, 21, 24, 32, 53, 32, 60, 28);
    line(gold, 0, 15, 45, 47, 45, 51, 43);
    for (const x of [20, 32, 44]) sparkle(x, 39, cream, x === 32 ? 3 : 1);
    sparkle(10, 25, white, 2);
  }
  function reindeer(x, y, stride, leader) {
    origin(x, y);
    function leg(hip, sign, near) {
      const swing = round(sign * stride * (near ? 7 : -7));
      const knee = hip + swing;
      const foot = knee + round(swing * .55) - 3, lift = round(Math.abs(swing) * .7);
      line(ink, 2, hip, 3, knee, 11 - lift, foot, 17 - lift);
      line(near ? honey : brown, 1, hip, 3, knee, 11 - lift, foot, 17 - lift);
      rect(ink, foot - 2, 16 - lift, 4, 3);
    }
    leg(-13, -1, false); leg(4, 1, false);
    line(ink, 2, -16, -2, -22, -6);
    line(cream, 1, -16, -2, -22, -6);
    oval(ink, -5, 0, 14, 7);
    oval(tan, -5, 0, 13, 6);
    oval(biscuit, -5, 3, 10, 3);
    leg(-13, -1, true); leg(4, 1, true);
    oval(tan, -13, 0, 5);
    oval(honey, -13, -2, 3, 2);
    line(ink, 5, 4, 0, 10, -9);
    line(tan, 4, 4, 0, 10, -9);
    line(biscuit, 1, 7, 2, 12, -7);
    for (const offset of [-3, 3]) {
      line(brown, 1, 12 + offset, -13, 10 + offset, -19, 7 + offset, -22);
      line(honey, 0, 12 + offset, -13, 10 + offset, -19, 7 + offset, -22);
      line(honey, 1, 10 + offset, -19, 11 + offset, -22);
    }
    oval(ink, 13, -11, 8, 7);
    oval(honey, 13, -11, 7, 6);
    oval(tan, 6, -14, 4, 2);
    oval(cream, 19, -9, 6, 3);
    oval(ink, 15, -12, 2);
    rect(white, 14, -13, 2, 2);
    oval(blush, 12, -9, 2, 1);
    oval(leader ? red : ink, 24, -10, 3);
    rect(white, 23, -12, 2, 1);
    line(wine, 2, 4, -8, 12, -3);
    line(coral, 1, 4, -8, 12, -3);
    line(brown, 1, -4, -6, -4, 5);
    rect(gold, -5, -1, 4, 3);
    oval(brown, 11, 0, 3); oval(gold, 11, 0, 2);
    rect(white, 10, -1, 2, 1);
    for (const xp of [-14, -10, -7]) rect(cream, xp, -4, 2, 1);
  }
  function paintTrain(t) {
    const a = t * TAU * 1.6;
    const bob = round(1.7 * sin(a / 2));
    const y1 = 31 + round(3 * cos(a)), y2 = 26 + round(3 * cos(a + 1));
    for (const offset of [0, 2]) {
      line(gold, 0, 52, 30 + bob + offset, 73, 35 + offset, 98, y1 + offset, 124, 30 + offset, 149, y2 + offset);
    }
    carriage(bob);
    reindeer(99, y1, sin(a), false);
    reindeer(148, y2, sin(a + 1), true);
    origin(0, 0);
    for (let i = 0; i < 8; i++) {
      const x = 11 + i * 20;
      const y = 56 - round(5 * sin(a / 2 + i)) - (i > 2 ? 6 : 0);
      sparkle(x, y, i % 2 ? cream : white, i % 3 ? 1 : 2);
    }
  }
  function sleigh(ctx, x, y, width, time = 0) {
    const tick = Math.floor(time / 65);
    frame(train, tick, 176, 64, () => paintTrain(tick * .065));
    stamp(ctx, train, x, y, width / 176);
  }
  window.TreePet = { draw, sleigh, ball };
})();
