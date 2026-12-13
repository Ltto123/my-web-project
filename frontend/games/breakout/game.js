(function () {
    'use strict';
    const UIcopy = window.UIcopy || { text: (_, original) => original };
    const { Game, WIDTH, HEIGHT, LEVEL_NAMES } = window.BreakoutCore;
    const game = new Game();
    const store = window.BreakoutStorage.createStore();
    const preferences = store.load();
    let best = preferences.best, muted = preferences.muted;
    const $ = id => document.getElementById(id);
    const canvas = $('board'), ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) { $('overlay-title').textContent = '暂时无法绘制球场'; $('overlay-description').textContent = '请使用支持 Canvas 的浏览器。'; $('action').disabled = true; return; }
    const overlay = $('overlay'), action = $('action'), pauseButton = $('pause');
    const coarse = window.matchMedia('(pointer: coarse)');
    const palette = {};
    const colorNames = ['paper', 'grid', 'brick-1', 'brick-2', 'brick-3', 'brick-4', 'green', 'blue'];
    let raf = 0, previous = 0, accumulator = 0, lastPaint = 0;
    let left = false, right = false, pointerId = null, endedRecorded = false;
    let audio = null, lastSound = -1;
    const voices = new Set();
    let lastStatus = '';

    function setText(id, text) {
        const element = $(id);
        if (element.textContent !== text) element.textContent = text;
    }

    function readColors() {
        const style = getComputedStyle(document.documentElement);
        for (const name of colorNames) palette[name] = style.getPropertyValue('--breakout-' + name).trim();
        for (const name of ['ink', 'muted', 'warm', 'accent', 'surface', 'line']) palette[name] = style.getPropertyValue('--arcade-' + name).trim();
    }

    function resize() {
        const scale = Math.min(window.devicePixelRatio || 1, coarse.matches ? 1.25 : 1.5);
        // 固定逻辑尺寸，渲染分辨率不随高像素手机无限增加。
        canvas.width = Math.round(WIDTH * scale);
        canvas.height = Math.round(HEIGHT * scale);
        ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0);
        readColors();
        render();
    }

    function render() {
        ctx.fillStyle = palette.paper;
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
        ctx.strokeStyle = palette.grid;
        ctx.lineWidth = 0.65;
        ctx.beginPath();
        for (let y = 26; y < HEIGHT; y += 30) { ctx.moveTo(12, y); ctx.lineTo(WIDTH - 12, y); }
        ctx.stroke();
        ctx.font = '12px "Times New Roman", SimSun, serif';
        ctx.fillStyle = palette.muted;
        ctx.fillText('LTTO / PAPER COURT', 22, 34);
        ctx.textAlign = 'right';
        ctx.fillText(String(game.level + 1).padStart(2, '0') + ' — 04', WIDTH - 22, 34);
        ctx.textAlign = 'left';
        for (const brick of game.bricks) {
            if (!brick.active) continue;
            ctx.fillStyle = palette['brick-' + (brick.row % 4 + 1)];
            ctx.fillRect(brick.x, brick.y, brick.w, brick.h);
            if (brick.drop) {
                ctx.fillStyle = palette.surface;
                ctx.fillRect(brick.x + brick.w / 2 - 2, brick.y + brick.h / 2 - 2, 4, 4);
            }
        }
        const paddle = game.paddle;
        ctx.fillStyle = palette.ink;
        ctx.fillRect(paddle.x - paddle.w / 2, paddle.y, paddle.w, paddle.h);
        ctx.fillStyle = game.effects.wide > 0 ? palette.green : palette.warm;
        ctx.fillRect(paddle.x - paddle.w / 2, paddle.y, paddle.w, 3);
        for (const ball of game.balls) {
            if (!ball.active) continue;
            ctx.beginPath();
            ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
            ctx.fillStyle = game.effects.slow > 0 ? palette.blue : palette.ink;
            ctx.fill();
            ctx.beginPath(); ctx.arc(ball.x - 1.4, ball.y - 1.7, 1.5, 0, Math.PI * 2);
            ctx.fillStyle = palette.surface; ctx.fill();
        }
        ctx.font = '13px "Times New Roman", SimSun, serif';
        ctx.textAlign = 'center';
        for (const drop of game.drops) {
            if (!drop.active) continue;
            ctx.fillStyle = drop.kind === 'wide' ? palette.green : drop.kind === 'multi' ? palette.warm : palette.blue;
            ctx.fillRect(drop.x - 11, drop.y - 11, 22, 22);
            ctx.fillStyle = palette.surface;
            ctx.fillText(drop.kind === 'wide' ? '宽' : drop.kind === 'multi' ? '多' : '缓', drop.x, drop.y + 4);
        }
        if (game.status === 'ready') {
            ctx.strokeStyle = palette.line;
            ctx.setLineDash([3, 5]); ctx.beginPath();
            ctx.moveTo(paddle.x + 5, paddle.y - 23); ctx.lineTo(paddle.x + 29, paddle.y - 100);
            ctx.stroke(); ctx.setLineDash([]);
        }
        ctx.textAlign = 'left';
    }

    function storageNotice() {
        if (!store.available) setText('storage-note', '浏览器存储不可用；仍可游玩，纪录暂存于本页。');
    }

    function publishResult() {
        if (endedRecorded || (game.status !== 'won' && game.status !== 'lost')) return;
        endedRecorded = true;
        best = store.saveBest(game.score);
        storageNotice();
        try {
            window.Arcade?.recordBest({ value: game.score, label: game.score.toLocaleString() + ' 分', mode: 'classic', higherIsBetter: true });
        } catch (_) { /* 公共纪录不可用不影响本地游戏。 */ }
    }

    function syncUI() {
        publishResult();
        setText('score', String(game.score)); setText('best', String(best));
        setText('level', String(game.level + 1).padStart(2, '0')); setText('lives', String(game.lives));
        setText('level-name', String(game.level + 1).padStart(2, '0') + ' — ' + LEVEL_NAMES[game.level]);
        let remaining = 0, balls = 0;
        for (const brick of game.bricks) if (brick.active) remaining++;
        for (const ball of game.balls) if (ball.active) balls++;
        setText('remaining', remaining + ' 块砖');
        setText('wide-effect', game.effects.wide > 0 ? '宽 ' + Math.ceil(game.effects.wide) + 's' : '宽 —');
        setText('multi-effect', '球 ' + balls + ' / 3');
        setText('slow-effect', game.effects.slow > 0 ? '缓 ' + Math.ceil(game.effects.slow) + 's' : '缓 —');
        $('wide-effect').classList.toggle('active', game.effects.wide > 0);
        $('slow-effect').classList.toggle('active', game.effects.slow > 0);
        $('multi-effect').classList.toggle('active', balls > 1);
        pauseButton.disabled = !['playing', 'paused', 'ready'].includes(game.status);
        pauseButton.textContent = game.status === 'paused' ? '继续' : '暂停';
        $('mute').textContent = muted ? '声音：关' : '声音：开';
        $('mute').setAttribute('aria-pressed', String(muted));
        overlay.hidden = game.status === 'playing';
        if (game.status === lastStatus) return;
        lastStatus = game.status;
        let kicker, title, description, button, status;
        switch (game.status) {
            case 'playing': setText('status', '进行中 · 用挡板边缘改变反弹方向'); return;
            case 'paused':
                kicker = UIcopy.text('暂停', '休息一下'); title = '球场已暂停'; description = '小球与道具倒计时都已停下。\n准备好后，继续这一回合。'; button = '继续游戏'; status = '已暂停 · 点击继续，或按 P'; break;
            case 'level-cleared':
                kicker = 'CLEAR / +' + 100; title = UIcopy.text('本关通过', '这一关，漂亮收尾'); description = '下一关：' + LEVEL_NAMES[game.level + 1] + '\n生命保留，道具效果重新开始。'; button = '前往第 ' + (game.level + 2) + ' 关'; status = '第 ' + (game.level + 1) + ' 关完成 · 奖励 100 分'; break;
            case 'won':
                kicker = 'ALL CLEAR / 四关完成'; title = UIcopy.text('已通过全部关卡', '每一道留白，都有回响'); description = '本局获得 ' + game.score + ' 分。\n四个小球场，全部完成。'; button = '再玩一局'; status = '四关通关 · 得分 ' + game.score; break;
            case 'lost':
                kicker = UIcopy.text('没有剩余生命', '下一次，再接稳一点'); title = '本局结束'; description = '本局获得 ' + game.score + ' 分。\n试试用挡板中间接球，让角度更稳。'; button = '再试一次'; status = '生命用尽 · 本局得分 ' + game.score; break;
            default:
                kicker = '第 ' + (game.level + 1) + ' 关 / ' + LEVEL_NAMES[game.level];
                title = game.lives < 3 ? '还有 ' + game.lives + ' 次机会' : UIcopy.text('准备发球', '从一次反弹开始');
                description = '移动挡板，接住落下的小球。\n击中挡板两侧，可以改变球的方向。';
                button = UIcopy.text('发球', '发球 · 开始'); status = '准备发球 · 剩余 ' + game.lives + ' 条生命';
        }
        setText('overlay-kicker', kicker); setText('overlay-title', title);
        setText('overlay-description', description); action.textContent = button; setText('status', status);
    }

    function stopAudio() {
        for (const voice of voices) {
            voice.osc.onended = null;
            try { voice.osc.stop(); } catch (_) { /* 已停止。 */ }
            voice.osc.disconnect(); voice.gain.disconnect();
        }
        voices.clear();
        if (audio && audio.state !== 'closed') audio.suspend().then(() => {
            // 旧的暂停也可能晚于“继续”兑现，按最新操作重新恢复。
            if (!muted && !document.hidden && game.status === 'playing') wakeAudio();
        }).catch(() => {});
    }

    function wakeAudio() {
        if (muted || document.hidden || game.status !== 'playing') return;
        const AudioType = window.AudioContext || window.webkitAudioContext;
        if (!AudioType) return;
        try {
            if (!audio) audio = new AudioType();
            if (audio.state === 'suspended') audio.resume().then(() => {
                // 恢复可能晚于切后台/静音完成，兑现后再核对是否仍应播放。
                if (muted || document.hidden || game.status !== 'playing') stopAudio();
            }).catch(() => {});
        } catch (_) { /* 音频被浏览器限制时静默游玩。 */ }
    }

    function sound() {
        if (muted || !audio || audio.state !== 'running' || voices.size >= 2 || !game.signals) return;
        const now = audio.currentTime;
        if (now - lastSound < 0.045) return;
        lastSound = now;
        const osc = audio.createOscillator(), gain = audio.createGain();
        const voice = { osc, gain };
        osc.type = 'sine';
        osc.frequency.setValueAtTime(game.signals & 4 ? 680 : game.signals & 1 ? 490 : 280, now);
        gain.gain.setValueAtTime(0.035, now); gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
        osc.connect(gain); gain.connect(audio.destination);
        voices.add(voice);
        osc.onended = () => { osc.disconnect(); gain.disconnect(); voices.delete(voice); };
        osc.start(now); osc.stop(now + 0.085);
    }

    function clearInput() { left = false; right = false; pointerId = null; }
    function stopLoop() {
        if (raf) cancelAnimationFrame(raf);
        raf = 0; previous = 0; accumulator = 0; lastPaint = 0;
        clearInput(); stopAudio();
    }

    function startLoop() {
        if (raf || game.status !== 'playing' || document.hidden) return;
        previous = 0; accumulator = 0;
        raf = requestAnimationFrame(frame);
    }

    function frame(timestamp) {
        raf = 0;
        if (document.hidden || game.status !== 'playing') { stopLoop(); return; }
        const dt = previous ? Math.min((timestamp - previous) / 1000, 0.05) : 0;
        previous = timestamp;
        accumulator += dt;
        while (accumulator >= 1 / 120 && game.status === 'playing') {
            game.movePaddle(game.paddle.x + (Number(right) - Number(left)) * 470 / 120);
            game.step(1 / 120);
            sound();
            accumulator -= 1 / 120;
        }
        if (timestamp - lastPaint >= (coarse.matches ? 1000 / 30 : 1000 / 60) - 0.2 || game.status !== 'playing') {
            render(); syncUI(); lastPaint = timestamp;
        }
        if (game.status === 'playing') raf = requestAnimationFrame(frame);
        else stopLoop();
    }

    function mainAction() {
        if (document.hidden) return;
        if (game.status === 'paused') game.resume();
        else if (game.status === 'ready') game.launch();
        else if (game.status === 'level-cleared') game.nextLevel();
        else if (game.status === 'won' || game.status === 'lost') { game.restart(); endedRecorded = false; }
        if (game.status === 'playing') wakeAudio(); else stopAudio();
        syncUI(); render(); startLoop();
        canvas.focus({ preventScroll: true });
    }

    function pause(auto = false) {
        if (game.status === 'paused' && !auto) { mainAction(); return; }
        game.pause(); stopLoop(); syncUI(); render();
    }

    function movePointer(event) {
        if (game.status !== 'ready' && game.status !== 'playing') return;
        const rect = canvas.getBoundingClientRect();
        game.movePaddle((event.clientX - rect.left) / rect.width * WIDTH);
        if (game.status === 'ready') render();
    }

    action.addEventListener('click', mainAction);
    pauseButton.addEventListener('click', () => pause());
    $('restart').addEventListener('click', () => {
        stopLoop(); game.restart(); endedRecorded = false; lastStatus = '';
        syncUI(); render(); canvas.focus({ preventScroll: true });
    });
    $('mute').addEventListener('click', () => {
        muted = !muted; store.saveMuted(muted); storageNotice();
        if (muted) stopAudio(); else if (game.status === 'playing') wakeAudio();
        syncUI();
    });
    canvas.addEventListener('pointerdown', event => {
        if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        pointerId = event.pointerId;
        canvas.setPointerCapture(pointerId); canvas.focus({ preventScroll: true }); movePointer(event);
    });
    canvas.addEventListener('pointermove', event => {
        if (event.pointerType === 'mouse' || event.pointerId === pointerId) movePointer(event);
    });
    const release = event => { if (pointerId === event.pointerId) pointerId = null; };
    canvas.addEventListener('pointerup', release);
    canvas.addEventListener('pointercancel', release);
    canvas.addEventListener('lostpointercapture', release);
    window.addEventListener('keydown', event => {
        if (event.altKey || event.ctrlKey || event.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
        if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
            event.preventDefault();
            if (event.code === 'ArrowLeft') left = true; else right = true;
            if (game.status === 'ready') { game.movePaddle(game.paddle.x + (event.code === 'ArrowLeft' ? -18 : 18)); render(); }
        } else if (event.code === 'KeyP' && !event.repeat) {
            event.preventDefault(); pause();
        } else if (event.code === 'Space' && !/^(BUTTON|A|SUMMARY)$/.test(event.target.tagName)) {
            event.preventDefault(); if (!event.repeat && game.status !== 'playing') mainAction();
        }
    });
    window.addEventListener('keyup', event => {
        if (event.code === 'ArrowLeft') left = false;
        if (event.code === 'ArrowRight') right = false;
    });
    window.addEventListener('blur', () => pause(true));
    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
    window.addEventListener('pagehide', () => pause(true));
    document.addEventListener('copy-changed', syncUI);
    window.addEventListener('pageshow', () => { syncUI(); render(); });
    window.addEventListener('resize', resize);
    window.addEventListener('storage', event => {
        if (event.key === 'ltto.arcade.breakout.best') { best = store.load().best; syncUI(); }
    });
    resize(); syncUI(); storageNotice();
}());
