/* 只做天气到画面的转换。主题从博客读取，画面不能写回主题和阅读明暗。 */
(() => {
  'use strict';
  const groups = {
    '风雨': { rain:'雨量', snow:'飘雪', cover:'积雪', wind:'风力', direction:'风向', lightning:'闪电', fog:'湖雾', haze:'灰霾' },
    '天光': { sun:'阳光', cloud:'云量', sunset:'晚霞', stars:'星光', moon:'月光', rainbow:'彩虹' },
    '点缀': { leaves:'落叶', petals:'花瓣', flies:'萤火虫', lotus:'荷灯', lanterns:'孔明灯', dust:'金色光尘', aurora:'极光', meteors:'流星雨', blueSnow:'蓝雪花' }
  };
  const blank = Object.fromEntries(Object.values(groups).flatMap(group => Object.keys(group)).map(k => [k,0]));
  const seasons = {art:'花园',spring:'春天',summer:'夏天',autumn:'秋天',winter:'冬天'};
  const sounds = {auto:'随天气',window:'窗边听雨',eaves:'屋檐滴雨',leaf:'荷叶听雨',lake:'湖面听雨',thunder:'远处雷声'};
  const presets = [
    ['晴天',11,{sun:88,wind:10,dust:16}],
    ['少云',10,{sun:77,cloud:23,wind:18}],
    ['多云',14,{sun:48,cloud:58,wind:28}],
    ['阴天',13,{cloud:98,wind:14}],
    ['太阳雨',15,{sun:83,rain:26,rainbow:70,cloud:17}],
    ['烟雨江南',8,{rain:24,wind:12,cloud:75,fog:35}],
    ['大雨',16,{rain:90,wind:44,cloud:95}],
    ['雷雨夜',21,{rain:85,wind:58,cloud:98,lightning:55}],
    ['初雪',15,{snow:35,wind:15,cover:18,cloud:49}],
    ['断桥残雪',18.5,{snow:68,wind:19,cover:83,cloud:20,stars:12}],
    ['暴风雪',16,{snow:100,wind:96,cover:98,cloud:94,fog:24}],
    ['雨夹雪',9,{snow:42,rain:38,cover:12,wind:29,cloud:77}],
    ['湖雾',7,{fog:81,wind:12,cloud:27}],
    ['灰霾',15,{haze:81,sun:20}],
    ['微风',9,{sun:60,wind:23,petals:35,dust:15}],
    ['大风',14,{wind:95,leaves:66,cloud:52}],
    ['雨后初晴',16.5,{rainbow:96,wind:12,sun:66,cloud:20,sunset:42}],
    ['晴朗夜晚',22,{moon:78,stars:89,wind:9,flies:32,meteors:22}],
    ['极光雪夜',23,{snow:21,cover:52,aurora:92,stars:74,blueSnow:55,meteors:56}],
    ['西湖灯会',19,{lotus:85,lanterns:65,flies:23,moon:73,stars:42}],
    ['落日余晖',17.5,{sunset:89,cloud:24,sun:60,dust:38,leaves:24}]
  ];
  const bound = (x,max=100) => Math.min(max,Math.max(0,Number(x)||0));
  const hourOf = time => Number(time.slice(11,13)) + Number(time.slice(14,16))/60;
  const clock = hour => [Math.floor(hour),Math.round(60 * (hour%1))].map(n => String(n).padStart(2,'0')).join(':');
  const now = () => new Date(Date.now()+28800000).toISOString().slice(0,16);
  function light(hour,day) {
    const rise = day?.sunrise ? hourOf(day.sunrise) : 6;
    const set = day?.sunset ? hourOf(day.sunset) : 18;
    return bound(Math.min(hour-rise,set-hour)+.5,1);
  }
  function normalize(value={}) {
    const hour = bound(value.hour,24);
    const s = { hour, daylight:value.daylight == null ? light(hour) : bound(value.daylight,1),
      season:Object.hasOwn(seasons,value.season) ? value.season : 'art',
      sound:Object.hasOwn(sounds,value.sound) ? value.sound : 'auto' };
    for (const key of Object.keys(blank)) s[key] = Math.round(bound(value[key],key==='direction'?360:100));
    return s;
  }
  const preset = (index,season) => {
    const [,hour,defaults] = presets[index];
    return normalize({season,hour,direction:290,...defaults});
  };
  function intensity(row) {
    return (row.precip||0)*60 / (row.precipMinutes||60);
  }
  function name(row) {
    const amount = intensity(row);
    switch(row.condition) {
      case 'snow': return amount>=4?'大雪':amount>=1?'中雪':'小雪';
      case 'rain': return amount>=8?'大雨':amount>=2?'中雨':'小雨';
      case 'showers':return '阵雨';
      default: return ({ clear:'晴',partly:'少云',cloudy:'多云',overcast:'阴',storm:'雷雨',sleet:'雨夹雪',
        ice:'冻雨',fog:'雾',haze:'霾' })[row.condition] || '天气待更新';
    }
  }
  function derive(row,day,season,hour=hourOf(row.time)) {
    const daylight = light(hour,day), night=1-daylight;
    const cloudy = {clear:4,partly:28,cloudy:59,overcast:99};
    const kind=row.condition;
    const cloud = row.cloud ?? cloudy[kind] ?? 75;
    const precipitation = intensity(row);
    const wet = ['rain','showers','sleet','storm','ice'].includes(kind);
    const snow = kind === 'snow' || kind === 'sleet';
    const wind = Math.sqrt(bound(row.wind,24)/24)*100;
    const sky = (100-cloud)/100;
    const twilight = Math.min(Math.abs(hour-(day?.sunrise?hourOf(day.sunrise):6)),Math.abs(hour-(day?.sunset?hourOf(day.sunset):18)));
    return normalize({ hour, daylight, season, cloud, wind, direction:row.direction ?? 270,
      sun:daylight*sky*90, moon:night*sky*75, stars:night*sky*78,
      sunset:Math.max(0,1-twilight/1.2)*sky*82,
      rain:wet ? (19+Math.sqrt(precipitation)*23)*(kind==='sleet'?.61:1) : 0,
      snow:snow ? 24+Math.sqrt(precipitation)*22 : 0,
      cover:snow ? (kind==='sleet'?14:bound(42-(row.temp||0)*7+precipitation*9)) : 0,
      fog:kind==='fog' ? 52+46/(1+(row.visibility??1)) : 0,
      haze:kind==='haze' ? 46+52/(1+(row.visibility??2)*.38) : 0,
      lightning:kind==='storm' ? 36 : 0,
      leaves:season==='autumn'?wind*.65:0, petals:season==='spring'&&!snow?wind*.56:0,
      flies:season==='summer'&&!wet&&!snow?night*34:0,dust:season==='art'?daylight*sky*20:0
    });
  }
  function mix(s,summerScene) {
    const night=s.daylight<.5;
    const bases=night ? {spring:'frogs',summer:'crickets',autumn:'owl',winter:'fire',art:'crickets'} :
      {spring:'birds',summer:summerScene==='meadow'?'birds':'ocean',autumn:'woodpecker',winter:'fire',art:s.hour<10?'birds':'river'};
    const soundscapes={window:{'rain-window':64,rain:19},eaves:{'water-drops':44,'rain-window':37},
      leaf:{rain:51,'water-drops':23,frogs:27},lake:{boat:21,rain:44,river:23},thunder:{thunder:48,rain:39,wind:10}};
    let tracks=soundscapes[s.sound];
    if (!tracks) {
      const base=s.snow>20 && s.season!=='winter'?'wind':bases[s.season];
      tracks={[base]:s.snow>20?24:43};
      const layers=[['rain',s.rain],['wind',s.wind*.65],['footsteps-leaves',s.leaves*.38],['rain-window',s.rain>65?30:0]];
      for (const [id,volume] of layers.sort((a,b)=>b[1]-a[1])) {
        if (volume>0) tracks[id]=Math.max(8,Math.round(volume),tracks[id]||0);
        if (Object.keys(tracks).length>=(s.lightning?2:3)) break;
      }
    }
    return {master:48,tracks};
  }
  window.LttoWeatherScenes = { groups, seasons, sounds, presets, normalize, preset, derive, light, clock, now, name, mix };
})();
