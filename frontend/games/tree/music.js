/* 按用户操作启动。录音复用声音实验室的 CC0 素材，八音盒和短铃由本机生成。 */
(() => {
    'use strict';
    const script = document.currentScript;
    const recordings = new URL('../sound/audio/', script?.src || new URL('/games/tree/', location.href));
    const key = 'ltto.tree.music.v1';
    const tracks = [
        ['box', '八音盒 · 初雪', 48, 'M8 17V5l12-3v12M8 17a3 3 0 1 1-3-3h3m12 0a3 3 0 1 1-3-3h3M8 9l12-3'],
        ['fire', '炉火', 24, 'M5 21l14-3m0 3L5 18m5-3C4 12 7 8 8 6c0 2 1 3 2 3 0-3 1-6 4-8-1 5 4 7 4 10 0 2-1 3-3 4m-3 0c-2-2 0-4 1-5 0 1 2 2 1 4'],
        ['wind', '冬风', 0, 'M2 8h12a3 3 0 1 0-3-3M4 12h15a2 2 0 1 0-2-2M2 16h11a3 3 0 1 1-3 3'],
        ['chimes', '风铃', 0, 'M3 7h18l-9-5zM5 10v4m5-4v7m4-7v11m5-11v5']
    ];
    const Context = window.AudioContext || window.webkitAudioContext;
    const levels = Object.fromEntries(tracks.map(([id, , volume]) => [id, volume]));
    const voices = new Map(), loading = new Map(), failed = new Set();
    let ring = true, playing = false, dialog, audio, tine, loop;
    let revision = 0, idle, lastBell = -Infinity, message = '';

    try {
        const saved = JSON.parse(localStorage.getItem(key));
        if (saved) {
            ring = saved.ring !== false;
            for (const id of Object.keys(levels)) {
                if (Number.isInteger(saved[id]) && saved[id] >= 0 && saved[id] <= 100) levels[id] = saved[id];
            }
        }
    } catch (_) { /* 隐私模式下只在本页保留音量。 */ }

    function save() {
        try { localStorage.setItem(key, JSON.stringify({ ...levels, ring })); }
        catch (_) { /* 不影响播放。 */ }
    }

    // 弹片音色。基音柔和地起振，高次泛音更快衰减，结束时收至零。
    function note(ctx) {
        if (tine) return tine;
        const rate = 22050;
        tine = ctx.createBuffer(1, Math.round(rate * 1.65), rate);
        const out = tine.getChannelData(0);
        for (let i = 0; i < out.length; i++) {
            const t = i / rate, angle = t * Math.PI * 2 * 523.251;
            const attack = Math.min(1, t * 155, (out.length - i) / 320);
            out[i] = attack * (
                .72 * Math.sin(angle) * Math.exp(-3.55 * t) +
                .13 * Math.sin(2.008 * angle) * Math.exp(-5 * t) +
                .09 * Math.sin(3.013 * angle) * Math.exp(-9 * t) +
                .06 * Math.sin(5.32 * angle) * Math.exp(-19 * t)
            );
        }
        return tine;
    }

    // 原创《初雪》，6/8 拍。每小节先写三个分解和弦音，再写六个旋律位置，0 留空。
    // 第一次播放才把曲谱混成单声道循环，之后由音频设备播放，不用定时器逐个发音。
    function musicBox(ctx) {
        if (loop) return loop;
        const bars = [
            [60, 67, 76, 76, 0, 79, 84, 0, 83], [57, 64, 72, 81, 0, 76, 72, 0, 0],
            [62, 69, 77, 77, 0, 81, 84, 0, 81], [55, 62, 71, 79, 0, 74, 71, 0, 0],
            [60, 67, 76, 76, 0, 79, 84, 0, 86], [57, 64, 72, 88, 0, 84, 81, 0, 0],
            [53, 60, 69, 79, 0, 77, 76, 0, 72], [55, 62, 71, 74, 0, 0, 79, 0, 0],
            [53, 60, 69, 81, 0, 84, 88, 0, 84], [52, 59, 67, 83, 0, 79, 76, 0, 0],
            [50, 57, 65, 77, 0, 81, 86, 0, 84], [48, 55, 64, 83, 0, 79, 76, 0, 0],
            [57, 64, 72, 81, 0, 84, 88, 0, 86], [50, 57, 65, 84, 0, 81, 77, 0, 74],
            [55, 62, 71, 76, 0, 74, 71, 0, 0], [60, 67, 76, 72, 0, 0, 0, 0, 0]
        ];
        const sample = note(ctx), data = sample.getChannelData(0);
        const beat = Math.round(sample.sampleRate * .325);
        loop = ctx.createBuffer(1, beat * 6 * bars.length, sample.sampleRate);
        const mix = loop.getChannelData(0);
        function hit(midi, position, strength) {
            const ratio = 2 ** ((midi - 72) / 12);
            let at = Math.round(position * beat);
            for (let p = 0; p < data.length - 1; p += ratio) {
                const i = Math.floor(p);
                mix[at] += strength * (data[i] + (data[i + 1] - data[i]) * (p - i));
                if (++at === mix.length) at = 0;
            }
        }
        bars.forEach((bar, n) => {
            const start = n * 6;
            hit(bar[0], start, .33);
            hit(bar[1], start + 1, .2);
            hit(bar[2], start + 2, .19);
            if (n < bars.length - 1) hit(bar[1], start + 4, .18);
            for (let j = 0; j < 6; j++) {
                const pitch = bar[j + 3];
                if (pitch) hit(pitch, start + j + .032, j === 0 ? .71 : j === 3 ? .64 : .47);
            }
        });
        // 一层轻微的房间反射，衔接乐句首尾，保留混音余量。
        const delay = Math.round(.139 * sample.sampleRate);
        for (let i = mix.length - 1; i >= 0; i--) mix[i] += mix[(i + mix.length - delay) % mix.length] * .09;
        let peak = .01;
        for (let i = 0; i < mix.length; i++) peak = Math.max(peak, Math.abs(mix[i]));
        for (let i = 0; i < mix.length; i++) mix[i] *= .62 / peak;
        return loop;
    }

    const total = () => Object.values(levels).reduce((a, b) => a + b, 0);
    function refresh() {
        document.getElementById('music')?.classList.toggle('playing', playing);
        if (!dialog?.open) return;
        const button = dialog.querySelector('[data-play]');
        button.textContent = playing ? '暂停' : '播放';
        button.disabled = !Context || (!playing && !total());
        let text = playing ? (loading.size ? '正在加载声音…' : '正在播放，关掉面板也能听。') : message;
        if (!total()) text = '调高任意一种声音就可以播放。';
        if (failed.size) {
            const names = tracks.filter(([id]) => failed.has(id)).map(([, label]) => label);
            text = names.join('、') + '加载失败，请重新播放。';
        }
        if (!Context) text = '当前浏览器不支持播放。';
        dialog.querySelector('[role=status]').textContent = text || '点播放试听，随时可以调节音量。';
    }

    function context() {
        clearTimeout(idle);
        if (audio) return audio;
        try { audio = new Context({ sampleRate: 32000 }); }
        catch (_) { audio = new Context(); }
        const ctx = audio;
        ctx.onstatechange = () => {
            if (ctx === audio && playing && ctx.state === 'interrupted') pause('播放中断，请再点一次播放。', true);
        };
        return ctx;
    }

    function suspendAfter(ms) {
        if (playing || !audio) return;
        clearTimeout(idle);
        // 点击暂停时让已有的提示铃自然收尾，避免再次播放时响起上次的残音。
        idle = setTimeout(() => {
            if (!playing && audio?.state === 'running') audio.suspend().catch(() => {});
        }, Math.max(ms, 1200 - (performance.now() - lastBell)));
    }

    function stop(id, immediate = false) {
        loading.get(id)?.abort();
        const voice = voices.get(id);
        if (!voice) return;
        voices.delete(id);
        const now = audio.currentTime;
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(immediate ? 0 : voice.gain.gain.value, now);
        voice.gain.gain.linearRampToValueAtTime(0, now + .045);
        voice.source.stop(now + (immediate ? 0 : .05));
    }

    function pause(reason = '已暂停。', immediate = false) {
        revision++;
        playing = false;
        message = reason;
        for (const id of Object.keys(levels)) stop(id, immediate);
        failed.clear();
        refresh();
        if (immediate) {
            clearTimeout(idle);
            audio?.close().catch(() => {});
            audio = tine = loop = null;
            loading.clear();
        } else suspendAfter(100);
    }

    function adjust() {
        // 所有轨道的增益之和至多为 0.72，为点击短铃留出余量。
        const divisor = Math.max(100, total());
        for (const [id, { gain }] of voices) {
            const now = audio.currentTime;
            gain.gain.cancelScheduledValues(now);
            gain.gain.setValueAtTime(gain.gain.value, now);
            gain.gain.linearRampToValueAtTime(.72 * levels[id] / divisor, now + .09);
        }
    }

    async function load(id) {
        const controller = new AbortController(), ctx = audio;
        const signal = controller.signal;
        loading.set(id, controller);
        let timedOut = false;
        const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 12000);
        try {
            let buffer;
            if (id === 'box') buffer = musicBox(ctx);
            else {
                const response = await fetch(new URL(id + '.mp3', recordings), { signal, cache: 'force-cache' });
                if (!response.ok) throw Error();
                const bytes = await response.arrayBuffer();
                if (!bytes.byteLength || bytes.byteLength > 1024 * 1024 || signal.aborted) throw Error();
                buffer = await ctx.decodeAudioData(bytes);
            }
            if (timedOut) throw Error();
            if (signal.aborted || ctx !== audio || !playing || !levels[id]) return;
            const source = ctx.createBufferSource(), gain = ctx.createGain();
            source.buffer = buffer;
            source.loop = true;
            gain.gain.value = 0;
            source.connect(gain);
            gain.connect(ctx.destination);
            source.onended = () => { source.disconnect(); gain.disconnect(); };
            source.start();
            voices.set(id, { source, gain });
            adjust();
        } catch (_) {
            if ((!signal.aborted || timedOut) && playing && ctx === audio && levels[id]) failed.add(id);
        } finally {
            clearTimeout(timer);
            if (loading.get(id) === controller) {
                loading.delete(id);
                // 暂停或音量归零时中断下载。快速重新开启只会补发一次。
                if (signal.aborted && !timedOut && playing && levels[id] && audio?.state === 'running') load(id);
                if (playing && !loading.size && !voices.size && failed.size) {
                    playing = false;
                    suspendAfter(100);
                }
                refresh();
            }
        }
    }

    function syncTracks() {
        if (!total() && playing) return pause();
        for (const [id] of tracks) {
            if (!levels[id]) { stop(id); failed.delete(id); }
            else if (playing && audio?.state === 'running' && !voices.has(id) && !loading.has(id) && !failed.has(id)) load(id);
        }
        adjust();
        refresh();
    }

    async function play() {
        if (playing || !total() || document.hidden) return;
        const current = ++revision;
        playing = true;
        failed.clear();
        refresh();
        try {
            const ctx = context();
            await ctx.resume();
            if (current !== revision) return;
            if (ctx.state !== 'running') throw Error();
            syncTracks();
        } catch (_) {
            if (current === revision) pause('浏览器没有开启声音，点播放重试。', true);
        }
    }

    async function chime() {
        if (!Context || !ring || document.hidden || performance.now() - lastBell < 160) return;
        lastBell = performance.now();
        try {
            const ctx = context();
            await ctx.resume();
            if (audio !== ctx || !ring || document.hidden) return;
            const source = ctx.createBufferSource(), gain = ctx.createGain();
            source.buffer = note(ctx);
            source.playbackRate.value = 1.5;
            gain.gain.value = .112;
            source.connect(gain);
            gain.connect(ctx.destination);
            source.onended = () => { source.disconnect(); gain.disconnect(); };
            source.start();
            suspendAfter(1200);
        } catch (_) { /* 播放受限时，挂件仍可正常打开。 */ }
    }

    function open() {
        if (dialog?.open) return;
        const panel = dialog = document.createElement('dialog');
        panel.className = 'tree-music';
        panel.setAttribute('aria-labelledby', 'tree-sound-title');
        panel.innerHTML = `
            <div class="tm-title"><h2 id="tree-sound-title">圣诞留声机</h2>
                <button type="button" data-close aria-label="关闭声音设置">×</button>
            </div>
            <div class="tm-sliders">${tracks.map(([id, name, , icon]) => `
                <label>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${icon}"/></svg>
                    <span>${name}</span><output aria-hidden="true">${levels[id]}%</output>
                    <input type="range" min="0" max="100" value="${levels[id]}" aria-label="${name}音量" data-id="${id}">
                </label>`).join('')}
            </div>
            <label class="tm-ring"><input type="checkbox" ${ring ? 'checked' : ''}>点挂件时响铃</label>
            <p role="status"></p>
            <div class="tm-buttons">
                <button type="button" data-reset>恢复默认</button>
                <button type="button" data-play>播放</button>
            </div>`;
        const bell = panel.querySelector('input[type=checkbox]');
        const sliders = panel.querySelectorAll('input[type=range]');
        function setValue(slider) {
            levels[slider.dataset.id] = Number(slider.value);
            slider.previousElementSibling.textContent = slider.value + '%';
        }
        for (const slider of sliders) {
            slider.oninput = () => { setValue(slider); syncTracks(); };
            slider.onchange = save;
        }
        bell.onchange = () => { ring = bell.checked; save(); if (ring) chime(); };
        panel.querySelector('[data-play]').onclick = () => playing ? pause() : play();
        panel.querySelector('[data-reset]').onclick = () => {
            sliders.forEach((slider, i) => { slider.value = tracks[i][2]; setValue(slider); });
            ring = bell.checked = true;
            failed.clear(); syncTracks(); save();
        };
        panel.querySelector('[data-close]').onclick = () => panel.close();
        panel.onclose = () => { panel.remove(); if (dialog === panel) dialog = null; };
        document.body.append(panel);
        panel.showModal();
        refresh();
    }

    function hide() {
        if (audio || playing) pause(playing ? '切换页面后已暂停。' : message, true);
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
    window.addEventListener('pagehide', hide);
    window.TreeMusic = { open, chime };
})();
