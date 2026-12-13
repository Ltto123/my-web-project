(() => {
    'use strict';
    const Core = window.MinesweeperCore;
    const byId = id => document.getElementById(id);
    const ui = Object.fromEntries(['difficulty', 'pause', 'restart', 'remaining', 'elapsed', 'best', 'status', 'flag-mode', 'stage', 'board', 'board-scroll', 'pause-cover', 'pause-title', 'pause-description', 'resume', 'progress', 'scroll-hint', 'storage-status'].map(id => [id, byId(id)]));
    if (!Core) {
        ui.status.textContent = '游戏资源未加载成功，请刷新页面后重试。';
        return;
    }

    const SAVE_KEY = 'ltto.arcade.minesweeper.save.v1';
    const BEST_KEY = 'ltto.arcade.minesweeper.best.v1';
    const MAX_TIME = Core.MAX_ELAPSED_MS;
    let storageAvailable = true;
    let bestTimes = {};
    let game = Core.createGame();
    let elapsedMs = 0;
    let startedAt = null;
    let timer = null;
    let paused = false;
    let flagMode = false;
    let cells = [];
    let focusIndex = 0;
    let restoredNotice = false;
    let backgroundPause = false;

    function storage(action, key, value) {
        if (!storageAvailable) return null;
        try {
            if (action === 'get') return localStorage.getItem(key);
            if (action === 'set') localStorage.setItem(key, value);
            if (action === 'remove') localStorage.removeItem(key);
        } catch {
            storageAvailable = false;
            ui['storage-status'].textContent = '浏览器存储不可用；仍可游玩，本次纪录仅在当前页面保留。';
        }
        return null;
    }

    function currentElapsed() {
        return Math.min(MAX_TIME, elapsedMs + (startedAt === null ? 0 : Math.max(0, performance.now() - startedAt)));
    }

    function formatTime(ms) {
        const seconds = Math.floor(ms / 1000);
        const minutes = Math.floor(seconds / 60);
        if (minutes >= 60) return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
        return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    }

    function paintTime() {
        ui.elapsed.textContent = formatTime(currentElapsed());
    }

    function stopClock() {
        elapsedMs = currentElapsed();
        startedAt = null;
        if (timer !== null) clearInterval(timer);
        timer = null;
        paintTime();
    }

    function startClock() {
        if (timer !== null || game.status !== 'playing' || paused || document.hidden) return;
        startedAt = performance.now();
        timer = setInterval(paintTime, 1000);
        paintTime();
    }

    function save() {
        const value = Core.serialize(game, Math.floor(currentElapsed()));
        if (value === null) storage('remove', SAVE_KEY);
        else storage('set', SAVE_KEY, value);
    }

    function readBests(raw = storage('get', BEST_KEY)) {
        if (!raw) return;
        try {
            if (raw.length > 512) return;
            const values = JSON.parse(raw);
            if (!values || typeof values !== 'object' || Array.isArray(values)) return;
            for (const mode of Object.keys(Core.DIFFICULTIES)) {
                if (Number.isSafeInteger(values[mode]) && values[mode] >= 0 && values[mode] <= MAX_TIME &&
                    (bestTimes[mode] === undefined || values[mode] < bestTimes[mode])) bestTimes[mode] = values[mode];
            }
        } catch { /* 损坏的纪录不妨碍开始新局。 */ }
    }

    function writeBests() {
        const values = {};
        for (const mode of Object.keys(Core.DIFFICULTIES)) {
            if (bestTimes[mode] !== undefined) values[mode] = bestTimes[mode];
        }
        const raw = JSON.stringify(values);
        if (raw !== storage('get', BEST_KEY)) storage('set', BEST_KEY, raw);
    }

    function recordWin() {
        // 先合并其他标签的新纪录，不能让旧页面覆盖更好成绩或另一难度。
        readBests();
        const value = Math.floor(currentElapsed());
        const previous = bestTimes[game.mode];
        if (previous === undefined || value < previous) {
            bestTimes[game.mode] = value;
            writeBests();
        }
        try {
            window.Arcade?.recordBest?.({value: value / 1000, label: `${(value / 1000).toFixed(1)} 秒`, mode: game.mode, higherIsBetter: false});
        } catch { /* 公共纪录模块异常时，游戏仍可继续。 */ }
    }

    function buildBoard() {
        const fragment = document.createDocumentFragment();
        cells = [];
        focusIndex = 0;
        for (let index = 0; index < game.width * game.height; index++) {
            const cell = document.createElement('button');
            cell.type = 'button';
            cell.className = 'ms-cell';
            cell.dataset.index = index;
            cell.tabIndex = index === 0 ? 0 : -1;
            cells.push(cell);
            fragment.append(cell);
        }
        ui.board.replaceChildren(fragment);
        ui.board.style.setProperty('--columns', game.width);
        ui.board.dataset.mode = game.mode;
        ui.board.setAttribute('aria-label', `${Core.DIFFICULTIES[game.mode].label}扫雷棋盘，${game.height}行${game.width}列`);
        ui['board-scroll'].scrollTop = 0;
        ui['board-scroll'].scrollLeft = 0;
        ui['scroll-hint'].hidden = game.mode === 'easy';
    }

    function renderBoard() {
        const ended = game.status === 'won' || game.status === 'lost';
        cells.forEach((cell, index) => {
            const opened = game.revealed[index];
            const marked = game.flagged[index];
            const mine = ended && game.mines[index];
            const wrong = game.status === 'lost' && marked && !game.mines[index];
            let content = '';
            let label = '未打开';
            cell.className = 'ms-cell';
            cell.dataset.count = opened && !mine ? game.counts[index] : '';
            if (opened) {
                cell.classList.add('is-revealed');
                content = game.counts[index] ? String(game.counts[index]) : '';
                label = game.counts[index] ? `${game.counts[index]}个相邻地雷` : '空白';
            }
            if (marked || (mine && game.status === 'won')) {
                cell.classList.add('is-flagged');
                content = '⚑';
                label = '已插旗';
            }
            if (mine && game.status === 'lost') {
                cell.classList.add('is-mine');
                content = '✹';
                label = '地雷';
            }
            if (index === game.exploded) {
                cell.classList.add('is-exploded');
                label = '踩中的地雷';
            }
            if (wrong) {
                cell.classList.add('is-wrong');
                content = '×';
                label = '错误标旗';
            }
            cell.textContent = content;
            cell.setAttribute('aria-label', `第${Math.floor(index / game.width) + 1}行，第${index % game.width + 1}列，${label}`);
            cell.setAttribute('aria-disabled', String(ended));
        });
        const safeRevealed = game.revealed.reduce((sum, value, index) => sum + Number(value && !game.mines[index]), 0);
        const flags = game.flagged.filter(Boolean).length;
        ui.remaining.textContent = game.status === 'won' ? '0' : String(game.mineCount - flags);
        ui.progress.textContent = `已打开 ${safeRevealed} / ${game.width * game.height - game.mineCount} 个安全格`;
    }

    function renderStatus(note) {
        const ended = game.status === 'won' || game.status === 'lost';
        ui.pause.disabled = game.status !== 'playing';
        ui.pause.textContent = paused ? '继续' : '暂停';
        ui['flag-mode'].disabled = paused || ended;
        ui['flag-mode'].setAttribute('aria-pressed', String(flagMode));
        ui['flag-mode'].textContent = `插旗模式：${flagMode ? '开' : '关'}`;
        ui['pause-cover'].hidden = !paused;
        if (paused) {
            ui['pause-title'].textContent = restoredNotice ? UIcopy.text('已恢复上次的棋盘', '棋盘还在，继续推理')
                : backgroundPause ? UIcopy.text('已自动暂停', '先替你按下暂停') : UIcopy.text('已暂停', '休息一下');
            ui['pause-description'].textContent = restoredNotice ? '已找回经过校验的残局，离开期间没有计时。'
                : backgroundPause ? '离开页面期间不计时，回来后继续。' : '计时已停止，棋盘为你保留。';
        }
        ui.stage.classList.toggle('is-paused', paused);
        ui.board.inert = paused;
        ui.status.dataset.outcome = game.status;
        const best = bestTimes[game.mode];
        ui.best.textContent = best === undefined ? '—' : formatTime(best);
        ui.best.title = best === undefined ? UIcopy.text('当前难度还没有通关纪录。', '完成这一难度，留下第一个纪录。') : `${(best / 1000).toFixed(3)} 秒`;
        if (note) ui.status.textContent = note;
        else if (paused) ui.status.textContent = restoredNotice ? '已恢复上次的残局，点击“继续游戏”接着玩。' : '已暂停，点击“继续游戏”回到棋盘。';
        else if (game.status === 'ready') ui.status.textContent = '点开任意格子开始，第一步和周围一圈都安全。';
        else if (game.status === 'won') ui.status.textContent = `全部安全格已找到！本局 ${formatTime(elapsedMs)}，再挑战一次吧。`;
        else if (game.status === 'lost') ui.status.textContent = '踩到雷了。棋盘已揭晓，重新开始再试一次。';
        else if (flagMode) ui.status.textContent = '插旗模式已开启，点格子标记或取消旗子。';
        else ui.status.textContent = '点击打开格子；数字周围旗数相符时，可点数字快速展开。';
        paintTime();
    }

    function setPaused(value, reason = '') {
        if (game.status !== 'playing' || paused === value) return;
        if (value) {
            stopClock();
            paused = true;
            backgroundPause = reason === 'background';
        } else {
            if (document.hidden) return;
            paused = false;
            restoredNotice = false;
            startClock();
        }
        save();
        renderStatus();
        if (value && ui.board.contains(document.activeElement)) ui.resume.focus({preventScroll: true});
        if (!value) cells[focusIndex]?.focus({preventScroll: true});
    }

    function newGame(mode) {
        stopClock();
        game = Core.createGame(mode);
        elapsedMs = 0;
        paused = false;
        restoredNotice = false;
        flagMode = false;
        ui.difficulty.value = game.mode;
        buildBoard();
        renderBoard();
        renderStatus();
        save();
    }

    function act(index, forceFlag = false) {
        if (paused || document.hidden || !Number.isInteger(index) || index < 0 || index >= cells.length) return;
        const previousStatus = game.status;
        let changed;
        if (forceFlag || flagMode) changed = Core.toggleFlag(game, index);
        else if (game.revealed[index]) changed = Core.chord(game, index);
        else changed = Core.reveal(game, index);
        if (!changed) {
            if (!flagMode && !forceFlag && game.status === 'playing' && game.revealed[index] && game.counts[index] > 0) renderStatus('周围旗子数需等于数字，才能快速展开；请确认旗子的位置。');
            return;
        }
        if (previousStatus === 'ready' && game.status === 'playing') startClock();
        if (game.status === 'won' || game.status === 'lost') {
            stopClock();
            if (game.status === 'won') recordWin();
        }
        renderBoard();
        renderStatus();
        save();
    }

    function indexFrom(event) {
        const cell = event.target.closest('button[data-index]');
        return cell && ui.board.contains(cell) ? Number(cell.dataset.index) : -1;
    }

    // 事件统一注册一次；重开只替换格子，不增加监听器或计时器。
    ui.board.addEventListener('click', event => act(indexFrom(event), event.ctrlKey || event.metaKey));
    ui.board.addEventListener('contextmenu', event => {
        event.preventDefault();
        act(indexFrom(event), true);
    });
    ui.board.addEventListener('focusin', event => {
        const index = indexFrom(event);
        if (index < 0) return;
        cells[focusIndex].tabIndex = -1;
        focusIndex = index;
        cells[index].tabIndex = 0;
    });
    ui.board.addEventListener('keydown', event => {
        if (paused || event.altKey || event.ctrlKey || event.metaKey) return;
        const index = indexFrom(event);
        if (index < 0) return;
        let next = index;
        if (event.key === 'ArrowLeft' && index % game.width > 0) next--;
        if (event.key === 'ArrowRight' && index % game.width < game.width - 1) next++;
        if (event.key === 'ArrowUp' && index >= game.width) next -= game.width;
        if (event.key === 'ArrowDown' && index < cells.length - game.width) next += game.width;
        if (event.key.startsWith('Arrow')) {
            event.preventDefault();
            cells[next].focus({preventScroll: true});
            cells[next].scrollIntoView({block: 'nearest', inline: 'nearest'});
        } else if (event.key.toLowerCase() === 'f') {
            event.preventDefault();
            if (!event.repeat) act(index, true);
        } else if ((event.key === ' ' || event.key === 'Enter') && event.repeat) event.preventDefault();
    });
    ui['flag-mode'].addEventListener('click', () => {
        flagMode = !flagMode;
        renderStatus();
    });
    ui.pause.addEventListener('click', () => setPaused(!paused));
    ui.resume.addEventListener('click', () => setPaused(false));
    ui.restart.addEventListener('click', () => newGame(game.mode));
    ui.difficulty.addEventListener('change', () => newGame(ui.difficulty.value));
    document.addEventListener('keydown', event => {
        if (event.key.toLowerCase() === 'p' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && !event.target.closest('select, input, textarea, [contenteditable="true"]')) {
            event.preventDefault();
            setPaused(!paused);
        }
    });
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) setPaused(true, 'background');
    });
    window.addEventListener('blur', () => setPaused(true, 'background'));
    window.addEventListener('storage', event => {
        if (event.key !== BEST_KEY || !event.newValue) return;
        // 事件携带的值也要合并，避免同时写入时丢失较快纪录。
        readBests(event.newValue);
        readBests();
        writeBests();
        renderStatus();
    });
    window.addEventListener('pagehide', () => {
        if (game.status === 'playing') setPaused(true, 'background');
        stopClock();
        save();
    });

    readBests();
    const raw = storage('get', SAVE_KEY);
    const restored = Core.restore(raw);
    let notice = '';
    if (restored) {
        game = restored.game;
        elapsedMs = restored.elapsedMs;
        paused = game.status === 'playing';
        restoredNotice = paused;
    } else if (raw) {
        storage('remove', SAVE_KEY);
        notice = '上次存档不完整，已为你准备一张新棋盘。';
    }
    ui.difficulty.value = game.mode;
    buildBoard();
    renderBoard();
    document.addEventListener('copy-changed', () => renderStatus());
    renderStatus(notice);
})();
