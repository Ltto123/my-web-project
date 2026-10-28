const key = mode => `ltto.arcade.pelican.best.${mode === 'challenge' ? 'challenge' : 'easy'}.v1`;
const empty = () => ({score:0,distance:0,fish:0});
export function readBest(storage, mode) {
  try {
    const raw=storage?.getItem(key(mode));
    if(!raw || raw.length>512) return empty();
    const data=JSON.parse(raw);
    if(!data || !['score','distance','fish'].every(k=>Number.isSafeInteger(data[k])&&data[k]>=0&&data[k]<=1e9)) return empty();
    if(data.score!==data.distance+data.fish*10) return empty();
    return {score:data.score,distance:data.distance,fish:data.fish};
  } catch { return empty(); }
}
export function saveBest(storage, mode, result) {
  const best=readBest(storage,mode);
  const distance=Math.floor(result.distance),fish=Math.floor(result.fish),score=distance+fish*10;
  if(![distance,fish,score].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=1e9) || score<=best.score) return best;
  const next={score,distance,fish};
  try { storage?.setItem(key(mode),JSON.stringify(next)); } catch { /* 禁用存储仍可继续游戏。 */ }
  return next;
}
