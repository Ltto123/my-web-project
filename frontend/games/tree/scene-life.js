/* 跟随舞台时钟的像素小景。画面只取决于时间、构图和这一次彩蛋的进度。 */
(() => {
  'use strict';
  const {sin, cos, PI, round, min, max} = Math;
  const surprises = {
    forest:'雪地知更鸟', berry:'草莓糖雨', frost:'冰晶蝶群', stars:'星星雨', hearth:'烟花之夜'
  };
  const palette = {
    k:'#391e2a', b:'#814136', c:'#d58a45', o:'#ff994c', y:'#ffdf79', w:'#fffce3',
    r:'#b32539', p:'#fa5165', h:'#ffafa1', g:'#28573f', l:'#a6dd61', m:'#42b686',
    d:'#283767', u:'#3470bb', v:'#71dfff', a:'#cffbff', s:'#eebaff'
  };
  // 小图只栅格化一次。不同尺寸共用一份，不预存逐帧动画。
  function sprite(rows) {
    let img;
    return (ctx,x,y,scale,stretch=1) => {
      if(!img) {
        img=document.createElement('canvas');
        img.width=rows[0].length;img.height=rows.length;
        const brush=img.getContext('2d');
        rows.forEach((row,j)=>{
          for(let i=0;i<row.length;i++) {
            if(row[i]==='.')continue;
            brush.fillStyle=palette[row[i]];
            brush.fillRect(i,j,1,1);
          }
        });
      }
      const w=round(img.width*scale*stretch), h=round(img.height*scale);
      ctx.drawImage(img,round(x-w/2),round(y-h/2),w,h);
    };
  }
  const robin=sprite([
    '........kkkkkk....',
    '......kkcccccck...',
    '.....kbccchhyyyk..',
    '.....kbccohwkkhk..',
    '....kbbbcopkkkhkk.',
    '...kbbbbrpppppokyk',
    'kkkbbbbrrppppookk.',
    'kbbbbbcrrrrrooowk.',
    '.kkbcccywoooowwk..',
    '...kccywwwwwwwk...',
    '....kkcyyyyywk....',
    '......kkkkkkk.....'
  ]);
  const wing=sprite([
    'kk.......','kck......','kbckk....','.kbbckk..',
    '.kbckcck.','..kbbcyyk','...kkccyk','.....kkk.'
  ]);
  const note=sprite(['..kkk','..kyk','..ky.','..ky.','kkkk.','kyyk.','kyyk.','.kk..']);
  const berry=sprite([
    '....g..g.....','..gglgglgg...','..gllmlmlg...',
    '.rrrggmggrr..','rpwwprgrpprr.','rpwhyppppypr.',
    'rphppppypppr.','rppyppppyppr.','.rppppypppr..',
    '.rrppyppprr..','..rrpppyrr...','...rrpppr....','....rrrr.....'
  ]);
  const heart=sprite([
    '.rrr.rrr.','rhhhrhhhr','rwhpppppr','rpppppppr',
    '.rpppppr.','..rpppr..','...rpr...','....r....'
  ]);
  const butterfly=sprite([
    'ddd.........ddd','dwad.......dawd','dvwad.....dawvd',
    'duvvad...davvud','.duwvud.duvwud.','.dduvvdudvvudd.',
    '...dddvdvddd...','..dwsuddduswd..','..dsavdddvasd..',
    '..dvvud.duvvd..','...ddd...ddd...'
  ]);
  const sleep=sprite(['wwwww','...ww','..ww.','.ww..','wwwww']);
  const star=sprite([
    '....y....','....y....','...ywy...','..ywwwy..',
    'yyywwwyyy','..ywwwy..','...ywy...','....y....','....y....'
  ]);
  const envelope=p=>min(1,6*p,5*(1-p));
  function glint(c,x,y,r,tint) {
    if(r<1)return;
    x=round(x);y=round(y);r=round(r);
    c.fillStyle=tint;
    c.fillRect(x-r,y-1,2*r+1,3);c.fillRect(x-1,y-r,3,2*r+1);
    c.fillStyle=palette.w;c.fillRect(x-3,y-3,7,7);
  }
  function smoke(c,t,x,y,strength) {
    c.fillStyle=palette.w;
    for(let i=0;i<5;i++) {
      const p=(t*.43+i/5)%1, r=round(4+14*p);
      const a=round(x+sin(t*3-i*1.26)*10*p+p*p*30), b=round(y-94*p);
      c.globalAlpha=strength*(1-p);
      c.fillRect(a-r,b-r/2,r*2,r);
      c.fillRect(a-r/2,b-r,r*1.2,r*2);
    }
    c.globalAlpha=1;
  }
  function bird(c,x,y,t,flight,size,facing=1) {
    c.save();c.translate(round(x),round(y));c.scale(facing*size,size);
    if(!flight) {
      c.fillStyle=palette.k;
      c.fillRect(-6,21,4,10);c.fillRect(7,21,4,10);
      c.fillRect(-8,29,10,3);c.fillRect(5,29,10,3);
    }
    robin(c,0,0,4);
    if(flight) {
      c.translate(-4,5);
      c.rotate(-.17+sin(t*24)*.94);
      wing(c,-14,-10,4);
    } else {
      wing(c,-12,4,3);
      if(t%2.5<.13) {
        c.fillStyle=palette.h;c.fillRect(8,-12,12,11);
        c.fillStyle=palette.k;c.fillRect(8,-7,12,3);
      }
    }
    c.restore();
  }
  function forest(c,t,b) {
    smoke(c,t,-101,475,.27);smoke(c,t+.9,1127,387,.27);
    // 从画外飞来，轻点雪枝，停下唱歌，再振翅飞走。
    const beat=(t+2)%13;
    if(beat<11) {
      const fly=max(0,(2-beat)/2,(beat-8.5)/2.5);
      const hop=beat%3, jump=hop<.43?sin(PI*hop/.43):0;
      const x=209-530*fly*fly;
      const y=353-200*fly+sin(beat*10)*13*fly-18*jump;
      bird(c,x,y,beat,fly>0||jump>0,1.03,beat>8.5?-1:1);
      if(fly===0&&hop>1&&hop<2.4) {
        const p=(hop-1)/1.4;
        c.globalAlpha=envelope(p);
        note(c,x+52+16*p,y-22-58*p,4);
        c.globalAlpha=1;
      }
    }
    if(b<0)return;
    for(let i=0;i<3;i++) {
      const p=(b-i*.095)/.8;
      if(p<0||p>1)continue;
      const x=-295+1610*p, y=216-111*sin(PI*p)+i*43+12*sin(19*p);
      c.globalAlpha=envelope(p);
      bird(c,x,y,t+i,true,1-i*.14);
      glint(c,x-55,y+6,9+6*sin(t*7+i),palette.y);
    }
  }
  function bakery(c,t,b,square) {
    const x=(square?135:54)+60*sin(t*1.3), y=470+112*cos(t*.86)+14*sin(4*t);
    for(const side of [-1,1]) {
      c.save();c.translate(round(x+side*21),round(y-3));c.scale(-side,1);
      c.rotate(.3+sin(t*19)*.68);c.fillStyle=palette.w;
      c.fillRect(-21,-10,22,11);c.fillRect(-15,1,15,6);
      c.fillStyle=palette.y;c.fillRect(-15,0,12,3);c.restore();
    }
    berry(c,x,y,4);
    for(let i=0;i<3;i++) {
      const p=(i/3+t*.49)%1;
      c.globalAlpha=envelope(p)*.92;
      heart(c,x-15+sin(i*4+t*2)*22,y-40-95*p,3-p);
    }
    c.globalAlpha=1;
    for(let i=0;i<4;i++){
      const angle=t+i*1.6;
      glint(c,(square?910:1124)+69*sin(angle),340+66*cos(angle),6+9*cos(t*3+i*2),palette.y);
    }
    if(b<0)return;
    for(let i=0;i<32;i++) {
      const p=(b-(i*13%31)*.014)/.58;
      if(p<0||p>1)continue;
      const side=i%2?1:-1;
      const a=512+side*(285+(i*37%200)+25*sin(6*p+i)), d=730*p;
      c.globalAlpha=envelope(p);
      if(i%5===0) berry(c,a,d,2.7);
      else if(i%3===0) heart(c,a,d,3);
      else {
        c.fillStyle=[palette.y,palette.p,palette.m,palette.w][i%4];
        c.fillRect(round(a),round(d),i%3===1?7:16,i%3===1?16:7);
      }
    }
  }
  function ice(c,t,b,square) {
    for(let i=0;i<8;i++) {
      const x=(square?60:-90)+i*(square?128:172);
      const y=874+i*31%105;
      glint(c,x+8*sin(t+i),y,1+15*sin(t*2.5+i*3.7),palette.v);
    }
    const x=(square?150:32)+78*sin(t*1.34), y=544+131*sin(.91*t)+24*cos(t*2.7);
    butterfly(c,x,y,4,.65+.35*sin(18*t));
    for(let i=1;i<=3;i++)glint(c,x+24*sin(t+i),y+21*i,6+5*sin(t*4+i),palette.v);
    if(b<0)return;
    for(let i=0;i<8;i++) {
      const p=(b-i*.04)/.72;
      if(p<0||p>1)continue;
      const a=512+(i%2?1:-1)*(374+56*sin(8*p+i)+31*cos(i));
      const d=800-692*p+32*sin(12*p+i);
      c.globalAlpha=envelope(p);
      butterfly(c,a,d,2.8+i%3*.6,.65+.35*sin(16*t+i));
      glint(c,a-8,d+36,10,palette.a);
    }
  }
  const dipper=[[13,171],[68,168],[104,191],[134,215],[138,256],[198,264],[216,225]];
  const smallDipper=[[106,185],[154,182],[185,201],[213,224],[216,258],[268,265],[282,231]];
  function meteor(c,x,y,p,scale) {
    if(p<0||p>1)return;
    const a=x-308*p, d=y+186*p;
    c.fillStyle=palette.a;
    for(let i=1;i<=24;i++) {
      c.globalAlpha=envelope(p)*(1-i/25)*.82;
      c.fillRect(round(a+5*i*scale),round(d-3*i*scale),6*scale,(i>12?2:4)*scale);
    }
    c.globalAlpha=envelope(p);
    star(c,a,d,3.4*scale);
  }
  function stars(c,t,b,square) {
    const points=square?smallDipper:dipper;
    for(let i=0;i<points.length;i++) {
      const [x,y]=points[i];
      glint(c,x,y,5+12*sin(t*2.5-i*.63),palette.y);
    }
    meteor(c,442,21,(t+1)%5/2.2,.85);
    meteor(c,1080,162,(t+3)%5.4/1.75,1.16);
    if(b<0)return;
    for(let i=0;i<10;i++) {
      const p=(b-i*.067)/.38;
      meteor(c,(i%2?1180:352)+82*sin(i*2),46+275*(i%5)/5,p,.83+i%3*.22);
    }
  }
  const candles=[[44,102],[85,150],[166,190]];
  const smallCandles=[[172,182],[201,221],[238,244]];
  // 窗棂在雪和焰火前方；直接过滤落在木框上的像素，避免每一帧重新裁切大画布。
  function pane(x,y,size) {
    return x*x+y*y<=(size-5)**2 && Math.abs(y)>8 && Math.abs(x)>8 && Math.abs(Math.abs(x)-size*.5)>6;
  }
  function fireworks(c,x,y,p,color,size) {
    if(p<0||p>1)return;
    if(p<.21) {
      for(let i=0;i<10;i++) {
        const d=y+(1-p/.21)*116+i*6;
        if(!pane(x,d,size))continue;
        c.globalAlpha=1-i/10;c.fillStyle=i?color:palette.w;
        c.fillRect(x-2,round(d),5,6);
      }
      return;
    }
    p=(p-.21)/.79;
    const radius=64*(1-(1-p)**3);
    c.globalAlpha=min(1,4*(1-p));
    for(let i=0;i<14;i++) {
      const r=radius*(i%2 ? .76 : 1), angle=i*PI/7;
      for(let j=0;j<3;j++) {
        const a=x+cos(angle)*r*(1-j*.13), d=y+sin(angle)*r*(1-j*.13)+19*p*p;
        if(!pane(a,d,size))continue;
        c.fillStyle=j?color:palette.w;
        c.fillRect(round(a)-3,round(d)-3,6-j,6-j);
      }
    }
  }
  function hearth(c,t,b,square) {
    const x=square?116:-65;
    for(let i=0;i<12;i++) {
      const p=(i/12+t*(.5+.035*i))%1;
      c.globalAlpha=envelope(p);
      c.fillStyle=i%3?palette.y:palette.o;
      c.fillRect(round(x+54*sin(i*2.5)+9*sin(t*4+i)),round(622-177*p),4,7);
    }
    c.globalAlpha=1;
    for(const [a,d] of square?smallCandles:candles) {
      glint(c,a+2*sin(t*7+d),d,10+4*sin(t*8.4+a),palette.y);
    }
    smoke(c,t,square?325:261,square?809:834,b<0 ? .45 : .74);
    const z=t%5;
    if(z<3) {
      for(let i=0;i<2;i++){
        const p=(z-i*.72)/2.28;
        if(p<0||p>1)continue;
        c.globalAlpha=envelope(p)*.92;
        sleep(c,(square?180:13)+p*27,765-p*76,3+p*2);
      }
    }
    const size=square?126:152;
    c.translate(square?798:873,211);
    c.globalAlpha=.84;c.fillStyle=palette.a;
    for(let i=0;i<26;i++) {
      const a=round((i*79)%(2*size)-size+10*sin(i+t));
      const d=round((i*43+t*(26+i%4*8))%(2*size)-size);
      if(pane(a,d,size))c.fillRect(a,d,3+i%3,3+i%3);
    }
    if(b<0)return;
    fireworks(c,-42,-46,b/.47,palette.y,size);
    fireworks(c,47,-56,(b-.19)/.53,palette.s,size);
    fireworks(c,-30,31,(b-.48)/.52,palette.v,size);
  }
  const painters={forest,berry:bakery,stars,frost:ice,hearth};
  function draw(ctx,{scene,now,unit,left,top,square,burst=-1}) {
    if(!unit || !Object.hasOwn(painters,scene))return;
    ctx.save();ctx.translate(left,top);ctx.scale(unit/1024,unit/1024);
    ctx.imageSmoothingEnabled=false;
    painters[scene](ctx,now/1000,burst,square);
    ctx.restore();
  }
  window.TreeLife={draw,surprises};
})();
