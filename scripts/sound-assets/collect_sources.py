"""开发时核对真实录音来源；运行时不联网、不处理音频。"""
import concurrent.futures
import html
import json
import os
from pathlib import Path
import re
import tempfile
import urllib.parse
import urllib.request

CACHE = Path(tempfile.gettempdir()) / 'ltto-sound-sources'
CACHE.mkdir(exist_ok=True)
QUERIES = {
    'rain': 'gentle rain', 'ocean': 'ocean waves', 'wind': 'wind trees',
    'fire': 'fireplace', 'river': 'small stream', 'thunder': 'distant thunder',
    'birds': 'bird song', 'crickets': 'crickets', 'seagulls': 'seagulls',
    'frogs': 'frogs', 'owl': 'owl', 'cat': 'cat purr',
    'keyboard': 'keyboard typing', 'typewriter': 'typewriter', 'paper': 'page turn book',
    'clock': 'clock tick', 'chimes': 'wind chimes', 'bowl': 'singing bowl',
    'water-drops': 'water drops', 'boiling-water': 'boiling water', 'bubbles': 'water bubbles',
    'footsteps-gravel': 'footsteps gravel', 'footsteps-snow': 'footsteps snow',
    'footsteps-leaves': 'footsteps leaves', 'cafe': 'coffee shop ambience',
    'train': 'train interior', 'boat': 'rowing boat', 'rain-window': 'rain window',
    'rain-tent': 'rain tent', 'woodpecker': 'woodpecker', 'water-pour': 'pour water',
    'writing': 'pencil writing',
}

def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urllib.request.urlopen(req, timeout=20) as response:
        return response.read().decode('utf-8')

def page(url):
    key = url.rstrip('/').split('/')[-1]
    cache = CACHE / (key + '.html')
    if cache.exists():
        body = cache.read_text(encoding='utf-8')
    else:
        body = fetch(url)
        cache.write_text(body, encoding='utf-8')
    licenses = re.findall(r'href="(https?://creativecommons.org/[^\"]+)"', body)
    mp3 = re.search(r'data-static-file-url="([^"]+hq.mp3)"', body)
    duration = re.search(r'data-duration="([\d.]+)"', body)
    title = re.search(r'<title>Freesound - (.*?)</title>', body, re.S)
    description = re.search(r'<meta name="twitter:description" content="(.*?)"', body, re.S)
    return {'source': url, 'title': html.unescape(title[1]) if title else '',
            'licenseUrl': licenses[0] if licenses else '',
            'download': html.unescape(mp3[1]) if mp3 else '',
            'duration': float(duration[1]) if duration else 0,
            'description': html.unescape(description[1])[:700] if description else ''}

def search(item):
    key, query = item
    try:
        url = 'https://freesound.org/search/?' + urllib.parse.urlencode({
            'q': query, 'f': 'license:"Creative Commons 0"', 's': 'rating_desc'})
        body = fetch(url)
        links = list(dict.fromkeys(re.findall(r'/people/[^/]+/sounds/\d+/', body)))[:3]
        result = [page('https://freesound.org' + link) for link in links]
        (CACHE / (key + '.json')).write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
        print(key + ': ' + ' | '.join(x['title'] + ' [' + str(x['duration']) + 's]' for x in result), flush=True)
        return key, result
    except Exception as exc:
        print(key + ': ERROR ' + str(exc), flush=True)
        return key, []

if __name__ == '__main__':
    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        results = dict(pool.map(search, QUERIES.items()))
    (CACHE / 'candidates.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
