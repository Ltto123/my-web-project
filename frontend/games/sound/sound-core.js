(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sound-catalog.js'));
  else root.LttoSound = factory(root.LttoSoundCatalog);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (catalog) {
  'use strict';

  const CATALOG = Object.freeze(catalog.sounds.slice());
  const CATEGORIES = Object.freeze(catalog.categories.slice());
  const TRACKS = Object.freeze(CATALOG.map(sound => sound.id));
  const BY_ID = new Map(CATALOG.map(sound => [sound.id, sound]));
  const STORAGE_KEY = 'ltto.sound.v2';
  const LEGACY_STORAGE_KEY = 'ltto.sound.v1';
  const LEGACY_TRACKS = ['rain', 'ocean', 'wind', 'fire'];
  const FADE_SECONDS = 0.035;

  function clampLevel(value) {
    return typeof value === 'number' && Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  }
  function normalizeMix(mix) {
    const source = mix && typeof mix === 'object' ? mix : {};
    const levels = source.tracks && typeof source.tracks === 'object' ? source.tracks : {};
    return { version: 2, master: clampLevel(source.master), tracks: Object.fromEntries(TRACKS.map(id => [id, Object.hasOwn(levels, id) ? clampLevel(levels[id]) : 0])) };
  }
  function recipe(name, description, tracks, master = 55) {
    const mix = normalizeMix({ master, tracks });
    Object.freeze(mix.tracks);
    return Object.freeze({ name, description, mix: Object.freeze(mix) });
  }
  const PRESETS = Object.freeze({
    study: recipe('雨夜书房', '雨落窗边，翻过一页书。', { 'rain-window': 24, paper: 42, writing: 35 }),
    coast: recipe('海边发呆', '潮水退去，远处一声海鸥。', { ocean: 62, seagulls: 24, boat: 12 }),
    hearth: recipe('冬日炉火', '木柴轻响，热水慢慢沸腾。', { fire: 65, 'boiling-water': 24, 'rain-window': 12 }),
    morning: recipe('清晨小院', '几声鸟鸣，风铃有了回音。', { birds: 60, chimes: 30 }),
    forest: recipe('林间溪流', '溪水与鸟鸣，林间偶有应答。', { river: 48, birds: 28, woodpecker: 25 }),
    night: recipe('夏夜听虫', '虫鸣近一些，蛙声远一些。', { crickets: 45, frogs: 24, owl: 18 }),
    cafe: recipe('窗边咖啡', '小店的日常，键盘与翻书声。', { cafe: 22, keyboard: 45, paper: 24 }),
    tea: recipe('留白茶室', '颂钵低吟，水落杯中。', { bowl: 42, 'water-pour': 35, chimes: 16 }),
    journey: recipe('慢行途中', '车轮轻轻向前，窗外一点雨。', { train: 45, 'rain-window': 18, paper: 25 })
  });

  function record(value) { return value && typeof value === 'object' && !Array.isArray(value); }
  function validLevel(value) { return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100; }
  function parseSavedMix(raw) {
    if (typeof raw !== 'string' || !raw || raw.length > 65536) return null;
    try {
      const value = JSON.parse(raw);
      if (!record(value) || Object.keys(value).length !== 3 || !['version', 'master', 'tracks'].every(key => Object.hasOwn(value, key))
        || !validLevel(value.master) || !record(value.tracks) || (value.version !== 1 && value.version !== 2)) return null;
      const keys = Object.keys(value.tracks);
      const allowed = value.version === 1 ? LEGACY_TRACKS : TRACKS;
      if (value.version === 1 && keys.length !== LEGACY_TRACKS.length) return null;
      if (!keys.every(id => allowed.includes(id) && validLevel(value.tracks[id]))) return null;
      // v2 允许目录扩充后新增的轨道缺省为零；未知键始终拒绝。
      return normalizeMix(value);
    } catch (_) { return null; }
  }
  function loadSavedMix(storage) {
    try {
      let raw = storage.getItem(STORAGE_KEY);
      let migrated = false;
      if (raw === null) { raw = storage.getItem(LEGACY_STORAGE_KEY); migrated = raw !== null; }
      if (raw === null) return { status: 'empty', mix: null };
      const mix = parseSavedMix(raw);
      return { status: mix ? 'ok' : 'invalid', mix, migrated: Boolean(mix && migrated) };
    } catch (_) { return { status: 'unavailable', mix: null }; }
  }
  function saveMix(storage, mix) {
    try {
      const checked = parseSavedMix(JSON.stringify(mix));
      if (!checked) return false;
      storage.setItem(STORAGE_KEY, JSON.stringify(checked));
      return true;
    } catch (_) { return false; }
  }

  class SoundEngine {
    constructor(options = {}) {
      this.createContext = options.createContext || null;
      this.fetchAudio = options.fetchAudio || ((url, init) => fetch(url, init));
      this.onState = typeof options.onState === 'function' ? options.onState : function () {};
      this.onTrack = typeof options.onTrack === 'function' ? options.onTrack : function () {};
      this.cacheBudgetBytes = Math.max(0, options.cacheBudgetBytes ?? 24 * 1024 * 1024);
      this.loadTimeoutMs = Math.max(10, options.loadTimeoutMs ?? 20000);
      this.context = null;
      this.master = null;
      this.active = new Map();
      this.retiring = new Set();
      this.cache = new Map();
      this.jobs = new Map();
      this.queue = [];
      this.failed = new Set();
      this.trackStates = new Map();
      this.pendingLoads = 0;
      this.detachedDecodes = new Set();
      this.queueStallTimer = null;
      this.mix = normalizeMix(PRESETS.morning.mix);
      this.solo = null;
      this.state = 'idle';
      this.desired = false;
      this.generation = 0;
      this.ready = false;
      this.destroyed = false;
      this.pendingSuspend = null;
      this.playPromise = null;
      this.playResolve = null;
    }
    emit(state, reason = state) {
      if (this.state === state && reason === state) return;
      this.state = state;
      this.onState(state, reason);
    }
    track(id, state) {
      if (this.trackStates.get(id) === state) return;
      this.trackStates.set(id, state);
      this.onTrack(id, state);
    }
    getMix() { return normalizeMix(this.mix); }
    wanted() {
      if (!this.desired || !this.mix.master) return [];
      return this.solo ? [this.solo] : TRACKS.filter(id => this.mix.tracks[id] > 0);
    }
    setMix(mix) {
      const next = normalizeMix(mix);
      for (const id of TRACKS) if (!this.mix.tracks[id] && next.tracks[id]) this.failed.delete(id);
      this.mix = next;
      this.reconcile();
    }
    setSolo(id) {
      if (id !== null && !BY_ID.has(id)) return false;
      this.solo = id;
      if (id) this.failed.delete(id);
      this.reconcile();
      return true;
    }
    retryTrack(id) {
      if (!BY_ID.has(id)) return;
      this.failed.delete(id);
      if (!this.desired) return this.play();
      this.reconcile();
      return this.playPromise || Promise.resolve(true);
    }
    retry(id) { return this.retryTrack(id); }
    ramp(param, value, now = this.context.currentTime, duration = FADE_SECONDS) {
      const current = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(current, now);
      param.linearRampToValueAtTime(value, now + duration);
    }
    prepare() {
      if (this.context) return;
      this.context = this.createContext();
      this.master = this.context.createGain();
      this.master.gain.setValueAtTime(0, this.context.currentTime);
      this.master.connect(this.context.destination);
      this.onContextChange = () => {
        if (this.ready && this.desired && this.context.state !== 'running') this.pause('interrupted');
      };
      this.context.addEventListener('statechange', this.onContextChange);
    }
    applyGains() {
      if (!this.master) return;
      const now = this.context.currentTime;
      const wanted = this.wanted();
      const total = this.solo ? 100 : wanted.reduce((sum, id) => sum + this.mix.tracks[id], 0);
      const divisor = Math.max(100, total);
      // 对各轨线性分配余量，和不超过 0.8；无饱和器、失真器或滤波染色。
      // 所有声道在同一时刻线性过渡；包括正在退场的声源，过渡中也不会叠加过载。
      for (const [id, voice] of this.active) this.ramp(voice.gain.gain, 0.8 * (this.solo ? 100 : this.mix.tracks[id]) / divisor, now);
      for (const voice of this.retiring) this.ramp(voice.gain.gain, 0, now, Math.max(0, voice.stopAt - now));
      this.ramp(this.master.gain, this.desired ? this.mix.master / 100 : 0, now);
    }
    releaseVoice(voice) {
      voice.source.onended = null;
      try { voice.source.disconnect(); } catch (_) { /* 已断开。 */ }
      try { voice.gain.disconnect(); } catch (_) { /* 已断开。 */ }
      this.retiring.delete(voice);
    }
    stopVoice(id, immediate = false) {
      const voice = this.active.get(id);
      if (!voice) return;
      this.active.delete(id);
      this.retiring.add(voice);
      const now = this.context.currentTime;
      if (immediate) voice.gain.gain.setValueAtTime(0, now);
      else this.ramp(voice.gain.gain, 0, now);
      voice.stopAt = now + (immediate ? 0 : FADE_SECONDS);
      try { voice.source.stop(voice.stopAt); }
      catch (_) { this.releaseVoice(voice); }
      if (immediate) this.releaseVoice(voice);
      this.track(id, 'idle');
    }
    startVoice(id, buffer) {
      if (this.active.has(id)) return;
      const source = this.context.createBufferSource();
      let gain;
      try { gain = this.context.createGain(); } catch (error) { source.disconnect(); throw error; }
      const voice = { id, source, gain };
      source.buffer = buffer;
      source.loop = true;
      source.loopStart = 0;
      source.loopEnd = buffer.duration;
      gain.gain.setValueAtTime(0, this.context.currentTime);
      source.connect(gain); gain.connect(this.master);
      source.onended = () => { this.releaseVoice(voice); this.pruneCache(); };
      this.active.set(id, voice);
      try { source.start(); } catch (error) { this.active.delete(id); this.releaseVoice(voice); throw error; }
      this.track(id, 'ready');
      this.applyGains();
    }
    touch(id) {
      const entry = this.cache.get(id);
      if (entry) { this.cache.delete(id); this.cache.set(id, entry); }
      return entry;
    }
    pruneCache() {
      const protectedIds = new Set([...this.active.keys(), ...Array.from(this.retiring, voice => voice.id)]);
      let inactiveBytes = 0;
      for (const [id, entry] of this.cache) if (!protectedIds.has(id)) inactiveBytes += entry.bytes;
      for (const [id, entry] of this.cache) {
        if (inactiveBytes <= this.cacheBudgetBytes) break;
        if (!protectedIds.has(id)) { this.cache.delete(id); inactiveBytes -= entry.bytes; }
      }
    }
    reconcile() {
      const wanted = new Set(this.wanted());
      for (const [id, job] of this.jobs) if (!wanted.has(id) || job.generation !== this.generation) job.cancel();
      for (const id of this.queue) if (!wanted.has(id)) this.track(id, 'idle');
      this.queue = this.queue.filter(id => wanted.has(id));
      for (const id of this.active.keys()) if (!wanted.has(id)) this.stopVoice(id);
      if (!this.desired || !this.ready) { this.clearQueueStall(); this.pruneCache(); return; }
      for (const id of wanted) {
        if (this.active.has(id) || this.jobs.has(id) || this.queue.includes(id) || this.failed.has(id)) continue;
        const cached = this.touch(id);
        if (cached) {
          try { this.startVoice(id, cached.buffer); }
          catch (_) { this.failed.add(id); this.track(id, 'error'); }
        }
        else { this.queue.push(id); this.track(id, 'loading'); }
      }
      this.applyGains();
      this.pruneCache();
      this.pump();
      this.settle();
    }
    pump() {
      while (this.desired && this.ready && this.pendingLoads + this.detachedDecodes.size < 2 && this.queue.length) {
        const id = this.queue.shift();
        if (!this.wanted().includes(id) || this.jobs.has(id)) continue;
        this.load(id);
      }
      this.watchQueueStall();
    }
    clearQueueStall() {
      if (this.queueStallTimer !== null) clearTimeout(this.queueStallTimer);
      this.queueStallTimer = null;
    }
    watchQueueStall() {
      const blocked = () => this.desired && this.ready && this.pendingLoads === 0 && this.detachedDecodes.size >= 2 && this.queue.length > 0;
      if (!blocked()) { this.clearQueueStall(); return; }
      if (this.queueStallTimer !== null) return;
      // 被取消的原生解码通常会很快结束；持续占满槽位时，排队音轨也必须有明确的失败出口。
      this.queueStallTimer = setTimeout(() => {
        this.queueStallTimer = null;
        if (!blocked()) return;
        for (const id of this.queue.splice(0)) { this.failed.add(id); this.track(id, 'error'); }
        this.settle();
      }, this.loadTimeoutMs);
    }
    async load(id) {
      const controller = new AbortController();
      let cancelReject;
      const cancelled = new Promise((resolve, reject) => { cancelReject = reject; });
      const job = { id, generation: this.generation, cancelled: false, controller, cancel: () => {
        if (job.cancelled) return;
        job.cancelled = true;
        controller.abort();
        cancelReject(new Error('cancelled'));
      } };
      this.jobs.set(id, job);
      this.pendingLoads++;
      let timer, decodeToken;
      try {
        const deadline = new Promise((resolve, reject) => {
          timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')); }, this.loadTimeoutMs);
        });
        const download = Promise.resolve(this.fetchAudio(BY_ID.get(id).src, { signal: controller.signal, cache: 'force-cache', credentials: 'same-origin' })).then(async response => {
          if (!response.ok) throw new Error('http-error');
          const bytes = await response.arrayBuffer();
          if (!bytes.byteLength || bytes.byteLength > 16 * 1024 * 1024) throw new Error('invalid-audio-size');
          return bytes;
        });
        const bytes = await Promise.race([download, deadline, cancelled]);
        if (job.cancelled || job.generation !== this.generation || !this.wanted().includes(id)) return;
        decodeToken = { pending: true };
        const nativeDecode = Promise.resolve(this.context.decodeAudioData(bytes));
        const decoded = () => {
          decodeToken.pending = false;
          if (this.detachedDecodes.delete(decodeToken)) this.reconcile();
        };
        nativeDecode.then(decoded, decoded);
        // 原生解码不能取消：超时/暂停后丢弃结果，并仍占一个物理槽直到它结束。
        const buffer = await Promise.race([nativeDecode, deadline, cancelled]);
        if (job.cancelled || job.generation !== this.generation || !this.wanted().includes(id)) return;
        const decodedBytes = buffer.length * buffer.numberOfChannels * 4;
        if (!Number.isFinite(decodedBytes) || decodedBytes <= 0 || decodedBytes > 48 * 1024 * 1024 || !buffer.duration) throw new Error('invalid-audio-buffer');
        this.cache.set(id, { buffer, bytes: decodedBytes });
        this.startVoice(id, buffer);
      } catch (_) {
        if (!job.cancelled && job.generation === this.generation && this.wanted().includes(id)) {
          this.failed.add(id);
          this.track(id, 'error');
        }
      } finally {
        clearTimeout(timer);
        if (decodeToken && decodeToken.pending) this.detachedDecodes.add(decodeToken);
        this.pendingLoads--;
        if (this.jobs.get(id) === job) this.jobs.delete(id);
        if (job.cancelled && !this.active.has(id) && !this.wanted().includes(id)) this.track(id, 'idle');
        this.reconcile();
      }
    }
    settle() {
      if (!this.desired || !this.ready) return;
      const wanted = this.wanted();
      const pending = this.queue.length > 0 || wanted.some(id => this.jobs.has(id));
      if (this.active.size || !wanted.length) this.emit('playing');
      if (pending) return;
      if (wanted.length && !this.active.size) {
        this.desired = false;
        this.ready = false;
        this.emit('error', 'load-error');
        this.resolvePlay(false);
        this.suspendContext();
      } else this.resolvePlay(true);
    }
    resolvePlay(value) {
      const resolve = this.playResolve;
      this.playResolve = null;
      if (resolve) resolve(value);
    }
    suspendContext(delayMs = 0) {
      if (!this.context || this.context.state === 'closed') return Promise.resolve();
      // 暂停后音频时钟也会冻结，尚未送达的 ended 事件可能直到下次播放才触发。
      // 仅清理本次暂停前已进入淡出的节点，保留后续播放新建的节点。
      const tails = [...this.retiring];
      const previous = this.pendingSuspend;
      const pending = (async () => {
        if (previous) await previous;
        if (delayMs) await new Promise(resolve => setTimeout(resolve, delayMs));
        for (const voice of tails) {
          if (!this.retiring.has(voice)) continue;
          this.releaseVoice(voice);
        }
        if (tails.length) this.pruneCache();
        try { await this.context.suspend(); } catch (_) { /* 停止声源已保证静音。 */ }
      })();
      this.pendingSuspend = pending;
      pending.then(() => { if (this.pendingSuspend === pending) this.pendingSuspend = null; });
      return pending;
    }
    play() {
      if (this.destroyed) return Promise.resolve(false);
      if (this.desired) return this.playPromise || Promise.resolve(true);
      if (!this.createContext) { this.emit('unsupported'); return Promise.resolve(false); }
      this.desired = true;
      this.ready = false;
      this.failed.clear();
      const generation = ++this.generation;
      this.emit('starting');
      this.playPromise = new Promise(resolve => { this.playResolve = resolve; });
      const result = this.playPromise;
      const resume = async () => {
        try {
          this.prepare();
          if (this.pendingSuspend) await this.pendingSuspend;
          if (generation !== this.generation || !this.desired) return;
          await this.context.resume();
          if (generation !== this.generation || !this.desired) {
            if (!this.desired && !this.destroyed) this.suspendContext();
            return;
          }
          if (this.context.state !== 'running') throw new Error('audio-not-running');
          this.ready = true;
          this.reconcile();
        } catch (_) {
          if (generation !== this.generation) return;
          this.pause('error');
          this.emit('error');
        }
      };
      // 首次 resume 在点击栈内调用，保留移动端浏览器的音频用户手势。
      resume();
      return result;
    }
    pause(reason = 'paused') {
      this.clearQueueStall();
      this.desired = false;
      this.ready = false;
      ++this.generation;
      this.resolvePlay(false);
      for (const job of this.jobs.values()) { job.cancel(); this.track(job.id, 'idle'); }
      for (const id of this.queue) this.track(id, 'idle');
      this.queue = [];
      const immediate = ['hidden', 'pagehide', 'interrupted', 'error', 'destroyed'].includes(reason);
      const hasTail = this.active.size > 0 || this.retiring.size > 0;
      if (this.master) {
        if (immediate) {
          this.master.gain.cancelScheduledValues(this.context.currentTime);
          this.master.gain.setValueAtTime(0, this.context.currentTime);
        } else this.ramp(this.master.gain, 0);
      }
      for (const id of this.active.keys()) this.stopVoice(id, immediate);
      if (immediate) for (const voice of Array.from(this.retiring)) {
        try { voice.source.stop(); } catch (_) { /* 已停止。 */ }
        this.releaseVoice(voice);
      }
      this.pruneCache();
      this.emit('paused', reason);
      return this.suspendContext(!immediate && hasTail ? Math.ceil(FADE_SECONDS * 1000) + 10 : 0);
    }
    getDiagnostics() {
      const activeIds = new Set([...this.active.keys(), ...Array.from(this.retiring, voice => voice.id)]);
      let cacheBytes = 0, inactiveCacheBytes = 0;
      for (const [id, entry] of this.cache) { cacheBytes += entry.bytes; if (!activeIds.has(id)) inactiveCacheBytes += entry.bytes; }
      return { activeSources: this.active.size, retiringSources: this.retiring.size, cacheBytes, inactiveCacheBytes, activeBufferBytes: cacheBytes - inactiveCacheBytes,
        pendingLoads: this.pendingLoads, detachedDecodes: this.detachedDecodes.size, queuedLoads: this.queue.length, contextState: this.context ? this.context.state : 'none', solo: this.solo };
    }
    async destroy() {
      this.destroyed = true;
      await this.pause('destroyed');
      this.cache.clear();
      if (this.master) { this.master.disconnect(); this.master = null; }
      if (this.context) {
        this.context.removeEventListener('statechange', this.onContextChange);
        try { await this.context.close(); } catch (_) { /* 设备已经关闭。 */ }
      }
    }
  }

  return { TRACKS, CATALOG, CATEGORIES, STORAGE_KEY, LEGACY_STORAGE_KEY, PRESETS, clampLevel, normalizeMix, parseSavedMix, loadSavedMix, saveMix, SoundEngine };
});
