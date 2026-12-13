/* 真实录音引擎：网络、解码、生命周期与旧配方回归。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../frontend/games/sound/sound-core.js'), 'utf8');
const ids = ['rain', 'ocean', 'wind', 'fire', 'river', 'thunder', 'birds', 'crickets', 'seagulls', 'frogs', 'owl', 'cat', 'keyboard', 'typewriter', 'paper', 'clock', 'chimes', 'bowl', 'water-drops', 'boiling-water', 'bubbles', 'footsteps-gravel', 'footsteps-snow', 'footsteps-leaves', 'cafe', 'train', 'boat', 'rain-window', 'rain-tent', 'woodpecker', 'water-pour', 'writing'];
const sandbox = { LttoSoundCatalog: { sounds: ids.map(id => ({ id, name: id, category: 'nature', src: `audio/${id}.mp3` })), categories: [{ id: 'nature', name: '自然' }] }, setTimeout, clearTimeout, AbortController, console };
vm.runInNewContext(source, sandbox);
const sound = sandbox.LttoSound;
const plain = value => JSON.parse(JSON.stringify(value));
const tick = () => new Promise(resolve => setImmediate(resolve));
function deferred() { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; }
class Param {
  constructor(value = 0) { this.value = value; }
  cancelScheduledValues() {}
  setValueAtTime(value) { this.value = value; }
  linearRampToValueAtTime(value) { this.value = value; }
  setTargetAtTime(value) { this.value = value; }
}
class Context {
  constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; this.nodes = []; this.decodes = 0; this.nextResume = null; this.nextSuspend = null; this.nextDecode = null; this.bufferBytes = 800; }
  addEventListener(name, handler) { if (name === 'statechange') this.changed = handler; }
  removeEventListener() {}
  createGain() { const node = { type: 'gain', gain: new Param(), connect() { this.connected = true; }, disconnect() { this.connected = false; } }; this.nodes.push(node); return node; }
  createBufferSource() { const node = { type: 'source', loop: false, connect() { this.connected = true; }, disconnect() { this.connected = false; }, start() { this.started = true; }, stop() { this.stopped = true; if (this.onended) this.onended(); } }; this.nodes.push(node); return node; }
  async decodeAudioData(data) { this.decodes++; if (this.nextDecode) { const pending = this.nextDecode; this.nextDecode = null; await pending.promise; } return { length: this.bufferBytes / 4, numberOfChannels: 1, sampleRate: 100, duration: this.bufferBytes / 400 }; }
  async resume() { if (this.nextResume) { const pending = this.nextResume; this.nextResume = null; await pending.promise; } this.state = 'running'; this.changed?.(); }
  async suspend() { if (this.nextSuspend) { const pending = this.nextSuspend; this.nextSuspend = null; await pending.promise; } this.state = 'suspended'; this.changed?.(); }
  async close() { this.state = 'closed'; }
}
function setup(options = {}) {
  const context = new Context(); const requests = [], states = [], tracks = [];
  let creations = 0;
  const fetchAudio = async (url, opts) => { requests.push({ url, signal: opts.signal }); return { ok: true, arrayBuffer: async () => new ArrayBuffer(16) }; };
  const engine = new sound.SoundEngine({ createContext: () => { creations++; return context; }, fetchAudio, onState: (state, reason) => states.push({ state, reason }), onTrack: (id, state) => tracks.push({ id, state }), ...options });
  return { engine, context, requests, states, tracks, creations: () => creations };
}
const mix = (tracks, master = 55) => sound.normalizeMix({ version: 2, master, tracks });

test('catalog provides 32 independent tracks and nine usable presets', () => {
  assert.equal(sound.TRACKS.length, 32);
  assert.equal(sound.CATALOG.length, 32);
  assert.equal(Object.keys(sound.PRESETS).length, 9);
  for (const preset of Object.values(sound.PRESETS)) assert.ok(sound.parseSavedMix(JSON.stringify(preset.mix)));
});
test('version 1 recipes migrate without losing their original four volumes', () => {
  const old = { version: 1, master: 63, tracks: { rain: 72, ocean: 0, wind: 16, fire: 24 } };
  const saved = sound.parseSavedMix(JSON.stringify(old));
  assert.equal(saved.version, 2); assert.equal(saved.master, 63);
  for (const id of ['rain', 'ocean', 'wind', 'fire']) assert.equal(saved.tracks[id], old.tracks[id]);
  assert.equal(saved.tracks.birds, 0);
  const data = new Map([['ltto.sound.v1', JSON.stringify(old)]]);
  const storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  assert.equal(sound.loadSavedMix(storage).status, 'ok');
  assert.equal(sound.saveMix(storage, saved), true); assert.ok(data.has('ltto.sound.v2')); assert.ok(data.has('ltto.sound.v1'));
});
test('saved recipe rejects malformed, unknown and nonfinite values and accepts new missing catalog tracks', () => {
  const good = { version: 2, master: 50, tracks: { birds: 30 } };
  assert.equal(sound.parseSavedMix(JSON.stringify(good)).tracks.rain, 0);
  for (const raw of ['', '[]', '{}', 'null', 'x'.repeat(70000), '{"version":2,"master":1e999,"tracks":{}}', JSON.stringify({ ...good, master: 101 }), JSON.stringify({ ...good, master: '20' }), JSON.stringify({ ...good, tracks: { mystery: 10 } }), JSON.stringify({ ...good, tracks: { birds: null } }), JSON.stringify({ ...good, version: 3 }), JSON.stringify({ ...good, extra: 1 })]) assert.equal(sound.parseSavedMix(raw), null);
  const blocked = { getItem() { throw Error(); }, setItem() { throw Error(); } };
  assert.equal(sound.loadSavedMix(blocked).status, 'unavailable'); assert.equal(sound.saveMix(blocked, mix({ birds: 30 })), false);
});
test('before playback there is no audio context, request or decoded buffer', () => {
  const s = setup(); s.engine.setMix(mix({ birds: 70 })); s.engine.setSolo('bowl');
  assert.equal(s.creations(), 0); assert.equal(s.requests.length, 0); assert.equal(s.engine.getDiagnostics().cacheBytes, 0);
});
test('only selected recordings are fetched, decoded and looped', async () => {
  const s = setup(); s.engine.setMix(mix({ birds: 40, bowl: 20 })); assert.equal(await s.engine.play(), true);
  assert.equal(s.requests.length, 2); assert.equal(s.context.decodes, 2); assert.equal(s.engine.getDiagnostics().activeSources, 2);
  assert.ok(s.context.nodes.filter(n => n.type === 'source').every(n => n.loop && n.buffer));
  assert.ok(s.context.nodes.every(n => n.type === 'gain' || n.type === 'source'), 'no waveshaper, synthesizer or coloring filters');
  await s.engine.pause(); assert.equal(s.engine.getDiagnostics().activeSources, 0); assert.equal(s.context.state, 'suspended');
});
test('parallel fetch/decode work never exceeds two and zeroed jobs abort', async () => {
  const pending = []; const s = setup({ fetchAudio: (url, options) => { const p = deferred(); pending.push({ ...p, url, signal: options.signal }); options.signal.addEventListener('abort', () => p.reject(Error('aborted'))); return p.promise; } });
  s.engine.setMix(mix({ rain: 40, ocean: 40, wind: 40, fire: 40 })); const started = s.engine.play(); await tick();
  assert.equal(pending.length, 2); assert.equal(s.engine.getDiagnostics().pendingLoads, 2);
  s.engine.setMix(mix({ fire: 50 })); await tick(); assert.ok(pending[0].signal.aborted); assert.ok(pending[1].signal.aborted);
  assert.equal(pending.length, 3); pending[2].resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
  assert.equal(await started, true); assert.equal(s.engine.getDiagnostics().activeSources, 1); await s.engine.pause();
});
test('a decode completing after pause cannot start a source or repopulate the cache', async () => {
  const s = setup(); const decoded = deferred(); s.context.nextDecode = decoded;
  s.engine.setMix(mix({ birds: 50 })); const started = s.engine.play(); await tick();
  await s.engine.pause('hidden'); decoded.resolve(); assert.equal(await started, false); await tick();
  assert.equal(s.engine.state, 'paused'); assert.equal(s.engine.getDiagnostics().activeSources, 0); assert.equal(s.engine.getDiagnostics().cacheBytes, 0);
});
test('late old fetch cannot replace the new generation during fast pause/replay', async () => {
  const first = deferred(); let calls = 0;
  const s = setup({ fetchAudio: async () => { calls++; if (calls === 1) await first.promise; return { ok: true, arrayBuffer: async () => new ArrayBuffer(1) }; } });
  s.engine.setMix(mix({ birds: 50 })); const old = s.engine.play(); await tick(); await s.engine.pause(); const latest = s.engine.play(); first.resolve();
  assert.equal(await old, false); assert.equal(await latest, true); assert.equal(calls, 2); assert.equal(s.engine.getDiagnostics().activeSources, 1); await s.engine.pause();
});
test('network error is visible, other tracks keep playing and explicit retry recovers', async () => {
  let bad = true; const s = setup({ fetchAudio: async url => ({ ok: !(bad && url.includes('birds')), arrayBuffer: async () => new ArrayBuffer(1) }) });
  s.engine.setMix(mix({ birds: 40, bowl: 40 })); assert.equal(await s.engine.play(), true);
  assert.ok(s.tracks.some(t => t.id === 'birds' && t.state === 'error')); assert.equal(s.engine.getDiagnostics().activeSources, 1);
  bad = false; s.engine.retryTrack('birds'); await tick(); assert.equal(s.engine.getDiagnostics().activeSources, 2); await s.engine.pause();
});
test('bounded network timeout releases loader and can be retried', async () => {
  let hangs = true; const s = setup({ loadTimeoutMs: 20, fetchAudio: (url, options) => hangs ? new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(Error('aborted')))) : Promise.resolve({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) }) });
  s.engine.setMix(mix({ birds: 50 })); assert.equal(await s.engine.play(), false); assert.equal(s.engine.state, 'error');
  assert.equal(s.engine.getDiagnostics().pendingLoads, 0); hangs = false; assert.equal(await s.engine.play(), true); await s.engine.pause();
});
test('loop reuse keeps one context and inactive PCM cache is bounded', async () => {
  const s = setup({ cacheBudgetBytes: 1600 }); s.context.bufferBytes = 800;
  for (const id of ids.slice(0, 10)) { s.engine.setMix(mix({ [id]: 50 })); await s.engine.play(); await tick(); await s.engine.pause(); assert.ok(s.engine.getDiagnostics().inactiveCacheBytes <= 1600); }
  assert.equal(s.creations(), 1); assert.ok(s.engine.getDiagnostics().cacheBytes <= 1600); assert.equal(s.context.nodes.filter(n => n.type === 'source' && !n.stopped).length, 0);
});
test('normalization keeps linear summed track gains below 0.8 even with all tracks selected', async () => {
  const s = setup(); s.engine.setMix(mix(Object.fromEntries(ids.map(id => [id, 100])), 100)); await s.engine.play();
  const gains = s.context.nodes.filter(n => n.type === 'gain' && n !== s.engine.master && n.connected);
  assert.ok(gains.reduce((sum, node) => sum + node.gain.value, 0) <= .8000001);
  assert.equal(s.engine.getDiagnostics().activeSources, 32); await s.engine.pause();
});
test('solo is reversible and never modifies saved mixer levels', async () => {
  const s = setup(); s.engine.setMix(mix({ rain: 40, fire: 20 })); const original = plain(s.engine.getMix());
  s.engine.setSolo('bowl'); await s.engine.play(); assert.equal(s.engine.getDiagnostics().activeSources, 1); assert.deepEqual(plain(s.engine.getMix()), original);
  s.engine.setSolo(null); await tick(); assert.equal(s.engine.getDiagnostics().activeSources, 2); assert.deepEqual(plain(s.engine.getMix()), original); await s.engine.pause();
});
test('master zero releases all voices and does not fetch muted materials', async () => {
  const s = setup(); s.engine.setMix(mix({ birds: 50 }, 0)); await s.engine.play(); assert.equal(s.requests.length, 0); assert.equal(s.engine.getDiagnostics().activeSources, 0);
  s.engine.setMix(mix({ birds: 50 }, 60)); await tick(); assert.equal(s.engine.getDiagnostics().activeSources, 1);
  s.engine.setMix(mix({ birds: 50 }, 0)); await tick(); assert.equal(s.engine.getDiagnostics().activeSources, 0); await s.engine.pause();
});
test('a pending resume cannot sound or report playing after pause', async () => {
  const s = setup(); const resume = deferred(); s.context.nextResume = resume; const started = s.engine.play(); await s.engine.pause('hidden'); resume.resolve(); await started; await tick();
  assert.equal(s.engine.state, 'paused'); assert.equal(s.requests.length, 0); assert.equal(s.context.state, 'suspended');
});
test('quick replay waits for pending suspension and old resume cannot cancel a newer play', async () => {
  const s = setup(); s.engine.setMix(mix({ birds: 50 })); await s.engine.play(); const susp = deferred(); s.context.nextSuspend = susp; const stopping = s.engine.pause(); const latest = s.engine.play(); await tick(); assert.equal(s.engine.state, 'starting'); susp.resolve(); await stopping; assert.equal(await latest, true); await s.engine.pause();
  const resume = deferred(); s.context.nextResume = resume; const old = s.engine.play(); await tick(); await s.engine.pause(); assert.equal(await s.engine.play(), true); resume.resolve(); assert.equal(await old, false); assert.equal(s.engine.state, 'playing'); await s.engine.pause();
});
test('unsupported context, resume rejection and OS interruption remain recoverable', async () => {
  const unsupported = new sound.SoundEngine(); assert.equal(await unsupported.play(), false); assert.equal(unsupported.state, 'unsupported');
  const s = setup(); const pending = deferred(); s.context.nextResume = pending; const started = s.engine.play(); pending.reject(Error('denied')); assert.equal(await started, false); assert.equal(s.engine.state, 'error');
  assert.equal(await s.engine.play(), true); s.context.state = 'interrupted'; s.context.changed(); await tick(); assert.equal(s.engine.state, 'paused'); assert.equal(s.engine.getDiagnostics().activeSources, 0);
});
test('destroy cancels work, disconnects audio nodes and discards cached PCM', async () => {
  const s = setup(); s.engine.setMix(mix({ birds: 50 })); await s.engine.play(); await s.engine.destroy();
  assert.equal(s.engine.getDiagnostics().cacheBytes, 0); assert.equal(s.context.state, 'closed'); assert.equal(s.context.nodes.filter(n => n.connected).length, 0); assert.equal(await s.engine.play(), false);
});

test('manual pause fades before suspension, hidden pause still silences immediately', async () => {
  const s = setup(); s.engine.setMix(mix({ birds: 50 })); await s.engine.play();
  const paused = s.engine.pause(); assert.equal(s.engine.state, 'paused'); assert.equal(s.context.state, 'running', 'manual pause retains context briefly for click-free tail');
  await paused; assert.equal(s.context.state, 'suspended');
  await s.engine.play(); const hidden = s.engine.pause('hidden'); assert.equal(s.engine.master.gain.value, 0); await hidden;
});
test('decode timeout reports error while retaining a physical slot until native decode returns', async () => {
  const s = setup({ loadTimeoutMs: 15 }); const decoded = deferred(); s.context.nextDecode = decoded;
  s.engine.setMix(mix({ birds: 50 })); assert.equal(await s.engine.play(), false); assert.equal(s.engine.state, 'error');
  assert.equal(s.engine.getDiagnostics().detachedDecodes, 1);
  decoded.resolve(); await tick(); assert.equal(s.engine.getDiagnostics().detachedDecodes, 0); assert.equal(s.engine.getDiagnostics().cacheBytes, 0);
});

test('two stuck native decoders cannot leave the third selected track loading forever', async t => {
  const s = setup({ loadTimeoutMs: 15 });
  t.after(() => s.engine.destroy());
  s.context.decodeAudioData = () => new Promise(() => {});
  s.engine.setMix(mix({ rain: 40, ocean: 40, wind: 40 }));
  let watchdog;
  const result = await Promise.race([
    s.engine.play(),
    new Promise(resolve => { watchdog = setTimeout(() => resolve('unresolved'), 500); })
  ]);
  clearTimeout(watchdog);
  assert.equal(result, false, 'queued work must also reach a bounded terminal state');
  assert.equal(s.engine.state, 'error');
  assert.equal(s.requests.length, 2, 'stuck native decoders must keep their physical slots');
  assert.equal(s.engine.getDiagnostics().detachedDecodes, 2);
  assert.equal(s.engine.getDiagnostics().queuedLoads, 0);
  for (const id of ['rain', 'ocean', 'wind']) assert.equal(s.engine.trackStates.get(id), 'error');
});

test('cancelled decoders may finish during quick replay without failing the queued mix', async t => {
  const s = setup({ loadTimeoutMs: 80 }); const decoded = [deferred(), deferred()]; let calls = 0;
  t.after(() => s.engine.destroy());
  const decode = s.context.decodeAudioData.bind(s.context);
  s.context.decodeAudioData = async data => {
    const pending = decoded[calls++];
    if (pending) await pending.promise;
    return decode(data);
  };
  s.engine.setMix(mix({ rain: 40, ocean: 40, wind: 40 }));
  const first = s.engine.play(); await tick();
  await s.engine.pause('hidden'); assert.equal(await first, false);
  const replay = s.engine.play(); await tick();
  assert.equal(s.engine.state, 'starting');
  assert.equal(s.requests.length, 2, 'replay must wait for cancelled native decoders');
  assert.equal(s.engine.getDiagnostics().detachedDecodes, 2);
  decoded[0].resolve(); decoded[1].resolve();
  assert.equal(await replay, true);
  assert.equal(s.engine.getDiagnostics().activeSources, 3);
  assert.equal(s.engine.getDiagnostics().detachedDecodes, 0);
  assert.ok(!s.tracks.some(track => track.state === 'error'));
  await s.engine.pause('hidden');
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(s.engine.state, 'paused', 'an obsolete stall deadline cannot change the paused state');
  assert.equal(s.requests.length, 5);
});

test('淡出回调未到达时，暂停仍要释放声音和增益节点', async () => {
  const s = setup();
  s.engine.setMix(mix({ birds: 40, bowl: 20 }));
  assert.equal(await s.engine.play(), true);
  const voices = [...s.engine.active.values()];
  for (const voice of voices) voice.source.stop = () => { voice.source.stopped = true; };
  await s.engine.pause();
  assert.equal(s.engine.getDiagnostics().retiringSources, 0);
  for (const voice of voices) {
    assert.equal(voice.source.connected, false);
    assert.equal(voice.gain.connected, false);
  }
  assert.equal(await s.engine.play(), true);
  assert.equal(s.engine.getDiagnostics().activeSources, 2);
  await s.engine.pause('hidden');
});
