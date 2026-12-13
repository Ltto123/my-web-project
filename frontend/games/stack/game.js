/* 页面控制与 Canvas 2D 绘制；只在本地浏览器运行。 */
(function () {
    "use strict";
    const UIcopy = window.UIcopy || { text: (_, original) => original };
    const Core = window.StackCore;
    const $ = (id) => document.getElementById(id);
    const canvas = $("tower");
    const ctx = canvas.getContext("2d", { alpha: false });
    const field = $("field");
    const PREFIX = "ltto.arcade.stack.";
    const SAVE_KEY = PREFIX + "run.v1";
    const BEST_KEY = PREFIX + "best.v1";
    const MUTE_KEY = PREFIX + "muted.v1";
    let storage = null;
    let storageFailed = false;
    try { storage = window.localStorage; } catch (_) { storageFailed = true; }
    function storageIssue() {
        storageFailed = true;
        $("storage-note").textContent = "浏览器存储不可用，纪录仅保留在本次打开中。";
    }
    function read(key) { try { return storage?.getItem(key) ?? null; } catch (_) { storageIssue(); return null; } }
    function write(key, value) {
        if (!storage) { storageIssue(); return; }
        try { if (value === null) storage.removeItem(key); else storage.setItem(key, value); }
        catch (_) { storageIssue(); }
    }
    function bestValue(raw) {
        if (typeof raw !== "string" || !/^\d{1,10}$/.test(raw)) return 0;
        const value = Number(raw);
        return Number.isSafeInteger(value) && value <= 1e9 ? value : 0;
    }
    let best = bestValue(read(BEST_KEY));
    let state = Core.restore(read(SAVE_KEY)) || Core.createGame();
    best = Math.max(best, state.score);
    let muted = read(MUTE_KEY) !== "false";
    let raf = 0;
    let lastTime = null;
    let lastDrop = -Infinity;
    let cameraX = state.layers.at(-1).x;
    let cameraY = Math.max(0, state.score - 7) * 22;
    let viewWidth = 0;
    let viewHeight = 0;
    let scale = 1;
    const compact = window.matchMedia("(pointer: coarse)").matches;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const fragments = Array.from({ length: compact ? 3 : 6 }, () => ({ active: false, x: 0, width: 0, level: 0, age: 0, direction: 1 }));
    let fragmentCursor = 0;
    const style = getComputedStyle(document.documentElement);
    const color = (name) => style.getPropertyValue(name).trim();
    const paper = color("--stack-paper");
    const grid = color("--stack-grid");
    const shadow = color("--stack-shadow");
    const palette = ["sage", "gold", "rose", "blue", "moss"].map((name) => ["top", "front", "side"].map((face) => color(`--stack-${name}-${face}`)));
    let audio = null;
    let audioBusy = false;
    const voices = new Set();
    const soundWanted = () => !muted && state.status === "running" && !document.hidden;
    function syncSound() {
        if (!audio || audio.state === "closed" || audioBusy) return;
        const wanted = soundWanted();
        if (audio.state === (wanted ? "running" : "suspended")) return;
        audioBusy = true;
        const done = () => {
            audioBusy = false;
            // 快速暂停/继续时，只让最后一次意图决定音频状态。
            if (soundWanted() !== wanted) syncSound();
        };
        try { (wanted ? audio.resume() : audio.suspend()).then(done, done); }
        catch (_) { audioBusy = false; }
    }
    function stopSound() {
        for (const voice of voices) { try { voice.stop(); } catch (_) { /* 已结束 */ } }
        voices.clear();
        syncSound();
    }
    function prepareSound() {
        if (muted) return;
        try {
            if (!audio) { const Audio = window.AudioContext || window.webkitAudioContext; if (Audio) audio = new Audio(); }
            syncSound();
        } catch (_) { /* 音频不可用时仍可游玩 */ }
    }
    function tone(perfect) {
        if (muted || audio?.state !== "running" || voices.size >= 4) return;
        try {
            const voice = audio.createOscillator();
            const gain = audio.createGain();
            voice.type = "sine";
            voice.frequency.value = perfect ? 440 + Math.min(state.streak, 8) * 55 : 330;
            gain.gain.setValueAtTime(0.055, audio.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.12);
            voice.connect(gain); gain.connect(audio.destination);
            voices.add(voice);
            voice.onended = () => { voices.delete(voice); voice.disconnect(); gain.disconnect(); };
            voice.start(); voice.stop(audio.currentTime + 0.14);
        } catch (_) { /* 声音只是可选反馈 */ }
    }
    function persist() { write(SAVE_KEY, Core.serialize(state)); }
    function rememberBest() {
        const previous = best;
        best = Math.max(best, bestValue(read(BEST_KEY)), state.score);
        write(BEST_KEY, String(best));
        if (best > previous) publish();
    }
    function publish() {
        try { window.Arcade?.recordBest({ value: best, label: `${best} 层`, mode: "classic", higherIsBetter: true }); }
        catch (_) { /* 公共纪录失败不影响游戏 */ }
    }
    let lastMessage;
    function update(message) {
        field.dataset.status = state.status;
        $("score").textContent = String(state.score);
        $("best").textContent = String(best);
        const width = state.layers.at(-1).width;
        $("width-label").textContent = `${(width / 2).toFixed(width < 20 ? 1 : 0)}%`;
        $("width-meter").value = width;
        $("combo").textContent = state.streak ? `连续完美 × ${state.streak}` : UIcopy.text('等待对齐', '寻找节奏');
        $("pause").disabled = state.status === "ready" || state.status === "gameover";
        $("pause").innerHTML = `${state.status === "paused" ? "继续" : "暂停"} <span class="stack-key">P</span>`;
        const labels = { ready: "开始叠塔", running: "落下这一块", paused: "继续叠塔", gameover: "再叠一次" };
        $("drop").innerHTML = `${labels[state.status]} <span class="stack-key">Space</span>`;
        $("overlay").hidden = state.status === "running";
        if (state.status === "ready") {
            $("overlay-title").textContent = UIcopy.text('准备叠塔', '一层，再一层。');
            $("overlay-copy").textContent = UIcopy.text('方块对齐时，点击或按空格放下。', '等方块对齐，轻轻落下。');
        } else if (state.status === "paused") {
            $("overlay-title").textContent = UIcopy.text('已暂停', '停一停，也很好。');
            $("overlay-copy").textContent = UIcopy.text("点「继续叠塔」恢复本局。", `已叠 ${state.score} 层 · 点击继续，接住刚才的节奏。`);
        } else if (state.status === "gameover") {
            $("overlay-title").textContent = `这一回，${state.score} 层。`;
            $("overlay-copy").textContent = state.score > 0 && state.score >= best ? UIcopy.text('已达到个人最佳纪录。', '这是你的个人最佳。再向上试一层？') : UIcopy.text('方块与上一层没有重叠，本局结束。', '没有接住上一层。再找一次节奏。');
        }
        $("mute").textContent = muted ? "声音：关" : "声音：开";
        $("mute").setAttribute("aria-pressed", String(muted));
        if (message) lastMessage = message;
        if (lastMessage) $("status").textContent = typeof lastMessage === 'function' ? lastMessage() : lastMessage;
    }
    document.addEventListener('copy-changed', () => { update(); draw(); });
    function slab(x, width, y, level, opacity = 1) {
        const left = x - width / 2;
        const right = x + width / 2;
        const depthX = 38;
        const depthY = -26;
        const height = 19;
        const colors = palette[level % palette.length];
        ctx.globalAlpha = opacity;
        ctx.fillStyle = colors[1];
        ctx.fillRect(left, y, width, height);
        ctx.fillStyle = colors[2];
        ctx.beginPath(); ctx.moveTo(right, y); ctx.lineTo(right + depthX, y + depthY);
        ctx.lineTo(right + depthX, y + depthY + height); ctx.lineTo(right, y + height); ctx.closePath(); ctx.fill();
        ctx.fillStyle = colors[0];
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + depthX, y + depthY);
        ctx.lineTo(right + depthX, y + depthY); ctx.lineTo(right, y); ctx.closePath(); ctx.fill();
        ctx.globalAlpha = 1;
    }
    function draw() {
        if (!ctx || !viewWidth) return;
        ctx.fillStyle = paper;
        ctx.fillRect(0, 0, viewWidth, viewHeight);
        ctx.save();
        ctx.translate(viewWidth / 2 - 19 * scale, viewHeight * 0.8);
        ctx.scale(scale, scale);
        ctx.strokeStyle = grid; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-250, 32); ctx.lineTo(235, 32); ctx.stroke();
        ctx.fillStyle = shadow;
        ctx.beginPath(); ctx.ellipse(18, 34, 128, 13, 0, 0, Math.PI * 2); ctx.fill();
        for (const layer of state.layers) {
            const y = -layer.level * 22 + cameraY;
            if (y > 65 || y < -viewHeight / scale - 50) continue;
            slab(layer.x - cameraX, layer.width, y, layer.level);
        }
        if (state.status !== "gameover") slab(state.moving.x - cameraX, state.moving.width, -(state.score + 1) * 22 + cameraY, state.score + 1);
        for (const part of fragments) {
            if (!part.active) continue;
            const fall = part.age * part.age * 430;
            slab(part.x - cameraX + part.direction * part.age * 45, part.width,
                -part.level * 22 + cameraY + fall, part.level, Math.max(0, 1 - part.age / 0.8));
        }
        ctx.restore();
    }
    function clearFragments() { for (const part of fragments) part.active = false; }
    function fragment(offcut) {
        if (!offcut || reducedMotion) return;
        const part = fragments[fragmentCursor];
        fragmentCursor = (fragmentCursor + 1) % fragments.length;
        part.active = true; part.x = offcut.x; part.width = offcut.width; part.level = offcut.level;
        part.age = 0; part.direction = offcut.x >= state.layers.at(-1).x ? 1 : -1;
    }
    function stopLoop() {
        if (raf) cancelAnimationFrame(raf);
        raf = 0; lastTime = null; stopSound();
    }
    function frame(time) {
        raf = 0;
        if (state.status !== "running" || document.hidden) return;
        const seconds = advanceTo(time);
        if (seconds === null) return;
        const ease = reducedMotion ? 1 : 1 - Math.exp(-seconds * 12);
        cameraX += (state.layers.at(-1).x - cameraX) * ease;
        cameraY += (Math.max(0, state.score - 7) * 22 - cameraY) * ease;
        for (const part of fragments) {
            if (part.active) { part.age += seconds; if (part.age >= 0.8) part.active = false; }
        }
        draw();
        raf = requestAnimationFrame(frame);
    }
    function advanceTo(time) {
        const seconds = lastTime === null ? 0 : Math.max(0, (time - lastTime) / 1000);
        lastTime = Math.max(lastTime ?? time, time);
        if (seconds > 0.25) { pause("画面暂时停顿，已为你暂停。点击继续。"); return null; }
        Core.advance(state, seconds);
        return seconds;
    }
    function startLoop() { if (!raf && state.status === "running" && !document.hidden) { lastTime = performance.now(); raf = requestAnimationFrame(frame); } }
    function pause(message) {
        if (state.status !== "running") return;
        Core.pause(state); stopLoop(); persist(); update(message || "已暂停。点击继续即可接着叠。"); draw();
    }
    function resume() {
        if (document.hidden) return;
        Core.resume(state); lastDrop = performance.now();
        update("看准上一层，按空格或轻触落块。"); prepareSound(); startLoop();
    }
    function restart() {
        state = Core.createGame(); stopLoop(); clearFragments();
        cameraX = 0; cameraY = 0; lastDrop = -Infinity;
        write(SAVE_KEY, null); update("新的一局。准备好了就开始。"); draw();
    }
    function action() {
        if (document.hidden || !ctx) return;
        if (state.status === "gameover") restart();
        if (state.status === "ready") {
            Core.start(state); lastDrop = performance.now(); persist();
            update("看准上一层，按空格或轻触落块。"); prepareSound(); startLoop(); return;
        }
        if (state.status === "paused") { resume(); return; }
        const now = performance.now();
        if (now - lastDrop < 140) return;
        if (advanceTo(now) === null) return;
        lastDrop = now;
        const result = Core.drop(state);
        if (result.kind === "miss") {
            stopLoop(); clearFragments(); rememberBest(); persist(); publish();
            update(`没有重合，本局完成 ${state.score} 层。点击“再叠一次”重新开始。`); draw(); return;
        }
        fragment(result.offcut); rememberBest(); persist(); tone(result.kind === "perfect");
        update(result.kind === "perfect" ? (result.restored > 0 ? `完美连击 ${state.streak} 次，恢复了一点宽度。` : `完美对齐！连续 ${state.streak} 次。`) : () => UIcopy.text('未重叠的部分已切掉。', '边缘已切掉。下一块，稳一点。'));
        draw();
    }
    function resize() {
        const box = field.getBoundingClientRect();
        viewWidth = Math.max(1, box.width - 2); viewHeight = Math.max(1, box.height - 2);
        const ratio = Math.min(window.devicePixelRatio || 1, compact ? 1.5 : 2);
        canvas.width = Math.round(viewWidth * ratio); canvas.height = Math.round(viewHeight * ratio);
        ctx?.setTransform(ratio, 0, 0, ratio, 0, 0);
        scale = Math.min(1.15, (viewWidth - 25) / 570, viewHeight / 440);
        draw();
    }
    $("drop").addEventListener("click", action);
    canvas.addEventListener("click", action);
    $("pause").addEventListener("click", () => state.status === "paused" ? resume() : pause());
    $("restart").addEventListener("click", restart);
    $("mute").addEventListener("click", () => {
        muted = !muted; write(MUTE_KEY, String(muted));
        if (muted) stopSound(); else if (state.status === "running") prepareSound();
        update();
    });
    document.addEventListener("keydown", (event) => {
        if (event.ctrlKey || event.altKey || event.metaKey || event.target.closest("input, textarea, select, [contenteditable=true]")) return;
        const key = event.key.toLowerCase();
        if (key === " " || key === "enter") {
            if (event.repeat) { event.preventDefault(); return; }
            if (event.target.closest("button, a")) return;
            event.preventDefault(); action();
        } else if (["p", "r", "m"].includes(key)) {
            event.preventDefault(); if (event.repeat) return;
            if (key === "p") { if (state.status === "paused") resume(); else pause(); }
            if (key === "r") restart();
            if (key === "m") $("mute").click();
        }
    });
    document.addEventListener("visibilitychange", () => { if (document.hidden) pause("离开页面时已自动暂停，点击继续。"); });
    window.addEventListener("blur", () => pause("窗口失去焦点，已自动暂停。"));
    window.addEventListener("pagehide", () => { pause(); stopLoop(); persist(); });
    window.addEventListener("storage", (event) => {
        if (event.key === BEST_KEY) { best = Math.max(best, bestValue(event.newValue)); update(); }
    });
    window.addEventListener("resize", resize);
    if (storageFailed) storageIssue();
    if (best > 0) publish();
    update(state.status === "paused" ? "找到了上次的一局。点击继续叠塔。" : undefined);
    if (!ctx) {
        $("status").textContent = "当前浏览器无法绘制游戏，请更换浏览器后再试。";
        $("drop").disabled = true; $("restart").disabled = true;
    }
    resize();
})();
