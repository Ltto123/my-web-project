"""Rebuild the curated CC0 recording library (development only).

Requires NumPy and ffmpeg; paths can be overridden with --ffmpeg/--cache.
No microphone recordings are synthesized. Original Freesound HQ previews are
trimmed, DC-centred, gain-adjusted, crossfaded/padded and MP3-encoded.
"""
import argparse
import concurrent.futures
import hashlib
import json
import math
import os
from pathlib import Path
import subprocess
import shutil
import urllib.request
import numpy as np
import collect_sources
from collect_sources import CACHE, page

ROOT = Path(__file__).resolve().parents[2]
DEST = ROOT / 'frontend/games/sound'
RATE = 32000
SELECTION = [
    ('rain', '细雨', 'weather', '细密雨滴，落在屋外', 0, 2, 30, 2),
    ('rain-window', '窗上雨滴', 'weather', '雨点轻敲玻璃', 0, 3, 30, 2),
    ('rain-tent', '帐篷听雨', 'weather', '雨落篷布，近处的轻响', 1, 8, 30, 2),
    ('thunder', '远处雷声', 'weather', '缓缓滚过的低沉雷鸣', 0, 0, 21, 2),
    ('wind', '旷野微风', 'nature', '草地上掠过的一阵风', 0, 5, 30, 2),
    ('ocean', '海浪', 'nature', '潮水涌来，又缓缓退下', 0, 10, 30, 2),
    ('river', '小溪', 'nature', '清浅流水绕过石子', 0, 5, 30, 2),
    ('fire', '炉火', 'nature', '木柴燃烧的细小噼啪', 2, 5, 30, 2),
    ('birds', '清晨鸟鸣', 'animals', '树梢上的清亮啼鸣', 2, 15, 30, 2),
    ('crickets', '夏夜虫鸣', 'animals', '夏夜里一阵阵蟋蟀声', 1, 5, 30, 2),
    ('seagulls', '海鸥', 'animals', '海岸上空的几声呼唤', 0, 5, 30, 2),
    ('frogs', '池边蛙鸣', 'animals', '池塘边此起彼伏的合唱', 0, 0, 19, 1),
    ('owl', '夜枭', 'animals', '夜色里的一声轻轻咕鸣', 0, 0, 5, 1),
    ('cat', '猫咪呼噜', 'animals', '近处柔软低低的呼噜', 2, 8, 24, 1),
    ('woodpecker', '啄木鸟', 'animals', '林间灰头啄木鸟的叫声', 2, 5, 30, 2),
    ('keyboard', '机械键盘', 'desk', '清楚的按键声，连成节奏', 1, 6, 24, 1),
    ('typewriter', '老式打字机', 'desk', '机械字键的利落回声', 2, 5, 24, 1),
    ('paper', '翻书', 'desk', '指尖翻过几页纸', 0, 0, 18, 1),
    ('writing', '铅笔写字', 'desk', '笔尖在纸上轻轻划过', 0, 3, 24, 1),
    ('clock', '老钟滴答', 'desk', '旧木钟安稳的节拍', 1, 0, 8.8, 1),
    ('chimes', '风铃', 'home', '清脆铃音，留一点空白', 1, 7, 30, 2),
    ('bowl', '颂钵', 'home', '钵沿摩擦的悠长泛音', 0, 15, 30, 1),
    ('water-drops', '水滴', 'home', '水珠落入碗中的轻响', 0, 8, 24, 1),
    ('boiling-water', '煮水', 'home', '水慢慢沸腾的小气泡', 0, 3, 24, 1),
    ('bubbles', '水中气泡', 'home', '水下圆润的咕噜声', 2, 0, 19, 1),
    ('water-pour', '倒一杯水', 'home', '水流注入杯中，稍作停歇', 0, 0, 8.3, 1),
    ('footsteps-gravel', '走过碎石', 'walk', '鞋底踩过细碎的石子', 2, 0, 12.8, 1),
    ('footsteps-snow', '雪地脚步', 'walk', '积雪被踩实的松脆声', 1, 8, 24, 1),
    ('footsteps-leaves', '落叶脚步', 'walk', '鞋底拨动地上的干叶', 1, 5, 24, 1),
    ('cafe', '街角咖啡馆', 'places', '远处交谈与杯碟轻碰', 2, 15, 30, 2),
    ('train', '列车车厢', 'places', '车厢里平稳的行进声', 1, 0, 15, 2),
    ('boat', '河上划船', 'places', '船尾细浪，远处船桨入水', 0, 2, 30, 2),
]
CATEGORIES = [
    {'id':'weather','name':'雨与天气'}, {'id':'nature','name':'山海自然'},
    {'id':'animals','name':'动物小邻居'}, {'id':'desk','name':'书桌时光'},
    {'id':'home','name':'日常细响'}, {'id':'walk','name':'散步途中'},
    {'id':'places','name':'远方与人间'},
]
PINNED = {x['id']:x for x in json.loads((Path(__file__).parent/'sources.json').read_text(encoding='utf-8'))}

def write_text(path, content):
    path.write_bytes(content.replace('\r\n', '\n').replace('\n', '\r\n').encode('utf-8'))

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def download(source, target):
    if target.exists() and target.stat().st_size > 1000:
        return
    req = urllib.request.Request(source, headers={'User-Agent':'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=25) as response, target.with_suffix('.part').open('wb') as stream:
        while data := response.read(65536):
            stream.write(data)
    target.with_suffix('.part').replace(target)

def build(item, ffmpeg, cache):
    key, name, category, description, index, start, duration, channels = item
    source = page(PINNED[key]['source'])  # verify the pinned original license page
    assert source['licenseUrl'].replace('http:', 'https:') == 'https://creativecommons.org/publicdomain/zero/1.0/', (key, source['licenseUrl'])
    original = cache / (key + '-source.mp3')
    download(source['download'], original)
    expected = PINNED[key].get('sourceSha256')
    if expected and sha(original) != expected:
        raise ValueError(f'{key}: source checksum changed; review the recording before rebuilding')
    raw = subprocess.run([ffmpeg,'-v','error','-ss',str(start),'-i',str(original),'-t',str(duration),'-vn','-ar',str(RATE),'-ac',str(channels),'-f','f32le','pipe:1'], capture_output=True, check=True, timeout=25).stdout
    samples = np.frombuffer(raw, dtype='<f4').reshape(-1, channels).copy()
    assert len(samples) > RATE, key
    samples -= samples.mean(axis=0)
    original_rms = float(np.sqrt(np.mean(samples.astype('float64') ** 2)))
    original_peak = float(np.max(np.abs(samples)))
    # Preserve transients. Only a fixed gain, never per-sample compression/gating.
    gain = min(10 ** (-25 / 20) / max(original_rms, 1e-8), 10 ** (-6 / 20) / max(original_peak, 1e-8), 4)
    samples *= gain
    if key in {'owl', 'water-pour', 'thunder'}:
        fade = min(int(.08 * RATE), len(samples)//4)
        samples[:fade] *= np.linspace(0,1,fade)[:,None]
        samples[-fade:] *= np.linspace(1,0,fade)[:,None]
        silence_seconds = {'owl':9,'water-pour':7,'thunder':8}[key]
        samples = np.concatenate([samples, np.zeros((int(silence_seconds*RATE),channels),dtype=np.float32)])
        seam = {'mode':'natural-pause', 'silenceSeconds':silence_seconds, 'edgeFadeSeconds':.08}
    else:
        crossfade = .35 if key not in {'clock','keyboard','typewriter','writing','paper'} else .06
        n = int(crossfade * RATE)
        # Rotated cyclic join: end blends into the original beginning, then the
        # file wraps into its original continuation. No repeated silent gaps.
        weights = np.linspace(0,1,n,dtype=np.float32)[:,None]
        blend = samples[-n:] * (1-weights) + samples[:n] * weights
        samples = np.concatenate([samples[n:-n], blend])
        # MP3 analysis windows at the file edges do not see the cyclic
        # neighbour. A 4 ms cosine guard prevents edge reconstruction clicks
        # even for steep frog/insect waveforms without filtering the recording.
        guard = int(.004 * RATE)
        envelope = np.sin(np.linspace(0, np.pi/2, guard)) ** 2
        samples[:guard] *= envelope[:,None]
        samples[-guard:] *= envelope[::-1,None]
        seam = {'mode':'cyclic-crossfade', 'seconds':crossfade, 'curve':'linear', 'codecEdgeFadeSeconds':.004}
    output = DEST / 'audio' / (key + '.mp3')
    process = subprocess.run([ffmpeg,'-y','-v','error','-f','f32le','-ar',str(RATE),'-ac',str(channels),'-i','pipe:0','-map_metadata','-1','-c:a','libmp3lame','-q:a','2',str(output)], input=samples.astype('<f4').tobytes(), capture_output=True, timeout=25)
    process.check_returncode()
    title, creator = source['title'].rsplit(' by ',1)
    result = {'id':key,'name':name,'category':category,'description':description,'src':'audio/'+key+'.mp3',
        'sourceTitle':title,'creator':creator,'sourceUrl':source['source'],'downloadUrl':source['download'],
        'license':'CC0-1.0','licenseUrl':'https://creativecommons.org/publicdomain/zero/1.0/',
        'sourceType':'field-recording','sourceSha256':sha(original),'sha256':sha(output),
        'bytes':output.stat().st_size,'duration':round(len(samples)/RATE,4),'sampleRate':RATE,'channels':channels,
        'processing':{'trimStartSeconds':start,'trimRequestedSeconds':duration,'fixedGainDb':round(20*math.log10(gain),3),'dcRemoval':True,'noiseReduction':False,'encoding':'MP3 VBR quality 2, libmp3lame',**seam},
        'sourceDescription':source['description'],'licenseVerifiedAt':'2026-11-16',
        'sourcePageSha256':sha(cache/(source['source'].rstrip('/').split('/')[-1]+'.html')),
        **{field: PINNED[key][field] for field in ('sourceRole', 'upstreamSources') if field in PINNED[key]}}
    print(f'{key}: {result["bytes"]//1024} KiB, {result["duration"]}s, {creator}, CC0', flush=True)
    return result

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--ffmpeg',default=shutil.which('ffmpeg') or 'ffmpeg')
    parser.add_argument('--cache',type=Path,default=CACHE)
    parser.add_argument('--catalog-only',action='store_true',help='Write catalog metadata while audio assets are being built.')
    args=parser.parse_args()
    collect_sources.CACHE = args.cache
    args.cache.mkdir(parents=True, exist_ok=True)
    (DEST/'audio').mkdir(exist_ok=True)
    if args.catalog_only:
        sounds=[{'id':x[0],'name':x[1],'category':x[2],'description':x[3],'src':'audio/'+x[0]+'.mp3','duration':x[6],'bytes':0,'channels':x[7],'sourceUrl':PINNED[x[0]]['source'],'creator':PINNED[x[0]]['title'].rsplit(' by ',1)[1],'license':'CC0-1.0','licenseUrl':'https://creativecommons.org/publicdomain/zero/1.0/'} for x in SELECTION]
        write_catalog(sounds)
        return
    # Two bounded download/decode jobs at a time; not a production dependency.
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        sounds=list(pool.map(lambda item:build(item,args.ffmpeg,args.cache),SELECTION))
    manifest={'version':1,'generatedAt':'2026-11-16','sourcePolicy':'Only genuine recordings whose original Freesound page declares CC0 1.0. No synthesized substitute sounds.', 'sounds':sounds}
    write_text(DEST/'audio-manifest.json',json.dumps(manifest,ensure_ascii=False,indent=2)+'\n')
    write_catalog(sounds)
    write_credits(sounds)
    print('TOTAL',len(sounds),sum(x['bytes'] for x in sounds),'bytes',flush=True)

def write_credits(sounds):
    lines=['# 声音素材来源 / Recording credits','','所有音频来自录音发布者以 **CC0 1.0** 发布的真实录音。逐条核实 Freesound 来源页面；没有使用白噪声或振荡器冒充自然声音。','','[CC0 1.0 完整许可](https://creativecommons.org/publicdomain/zero/1.0/legalcode) · [机器可读来源与处理清单](audio-manifest.json)','','这些文件为 Freesound HQ MP3 版本的剪辑：去除直流偏移、固定增益、自然空隙或循环交叉淡化，并编码为 32 kHz MP3 VBR quality 2。本站处理阶段未额外施加合成混响、硬降噪或动态压缩。部分上游录音已由作者进行均衡、压缩或重剪，具体处理见原页及清单中的 sourceDescription。场景中本来存在的雨、水、风与远处环境声仍保留。','','| 本站声音 | 来源标题 / 发布者 | 来源页面 | 许可 |','| --- | --- | --- | --- |']
    for x in sounds:
        creator = x['creator'] + ('（重剪）' if x.get('sourceRole') == 'edited-recording' else '')
        source_links = [f'[Freesound]({x["sourceUrl"]})']
        for upstream in x.get('upstreamSources', []):
            creator += f' / {upstream["creator"]}（原录音）'
            source_links.append(f'[原录音：{upstream["creator"]}]({upstream["sourceUrl"]})')
        lines.append(f'| {x["name"]} | {x["sourceTitle"].replace("|","/")} — {creator} | {" · ".join(source_links)} | [CC0 1.0]({x["licenseUrl"]}) |')
    lines+=['','素材获取与处理脚本：`scripts/sound-assets/collect_sources.py`、`build_library.py`。源文件下载 URL、SHA-256、导出字节数、时长与处理参数保存在 `audio-manifest.json`。','','交互研究参考：Moodist 的分类声音/配方，A Soft Murmur 的分轨混音和循环体验；本库独立核实素材来源，不将应用代码许可当作素材许可。','']
    write_text(DEST/'CREDITS.md','\n'.join(lines))

def write_catalog(sounds):
    slim=[{k:x[k] for k in ['id','name','category','description','src','duration','bytes','channels','sourceUrl','creator','license','licenseUrl']} for x in sounds]
    payload=json.dumps({'sounds':slim,'categories':CATEGORIES},ensure_ascii=False,indent=2)
    write_text(DEST/'sound-catalog.js',"(function (root, factory) {\n  'use strict';\n  const data = factory();\n  if (typeof module === 'object' && module.exports) module.exports = data;\n  else root.LttoSoundCatalog = data;\n})(typeof globalThis !== 'undefined' ? globalThis : this, function () {\n  'use strict';\n  return "+payload+";\n});\n")

if __name__=='__main__':
    main()
