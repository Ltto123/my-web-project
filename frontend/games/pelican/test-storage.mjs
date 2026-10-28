import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('./storage.js',import.meta.url),'utf8');
const {readBest,saveBest}=await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
const map=new Map();const storage={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v)};
assert.deepEqual(readBest(storage,'easy'),{score:0,distance:0,fish:0});
saveBest(storage,'easy',{distance:1200,fish:20});
saveBest(storage,'challenge',{distance:2300,fish:30});
assert.equal(readBest(storage,'easy').score,1400);
assert.equal(readBest(storage,'challenge').score,2600);
saveBest(storage,'easy',{distance:900,fish:1});
assert.equal(readBest(storage,'easy').score,1400);
assert.ok([...map.keys()].every(k=>k.startsWith('ltto.arcade.pelican.')));
for(const bad of ['null','[]','{"score":1e308}','invalid','x'.repeat(2000),'{"score":-1,"distance":12,"fish":0}','{"score":2,"distance":1200,"fish":3}']) {
  map.set('ltto.arcade.pelican.best.easy.v1',bad);
  assert.equal(readBest(storage,'easy').score,0);
}
const denied={getItem(){throw Error('denied')},setItem(){throw Error('quota')}};
assert.equal(readBest(denied,'easy').score,0);
assert.equal(saveBest(denied,'challenge',{distance:80,fish:2}).score,100);
assert.equal(saveBest(null,'easy',{distance:80,fish:2}).score,100);
console.log('PASS mode isolation, best comparison, bounded/corrupt data, denied/quota storage');
