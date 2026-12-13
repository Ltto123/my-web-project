(() => {
    "use strict";
    const Core = window.Game2048;
    if (!Core) return;
    const SAVE_KEY = "ltto.arcade.2048.save";
    const BEST_KEY = "ltto.arcade.2048.best";
    const byId = (id) => document.getElementById(id);
    const board = byId("board");
    const overlay = byId("overlay");
    const dialog = byId("restart-dialog");
    const resumeButton = byId("resume-button");
    const continueButton = byId("continue-button");
    const pauseButton = byId("pause-button");
    const undoButton = byId("undo-button");
    const status = byId("game-status");
    const directions = [...document.querySelectorAll("[data-direction]")];
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let storageAvailable = true;
    let gesture = null;
    let publishedBest = -1;

    function readStorage(key) {
        try { return window.localStorage.getItem(key); }
        catch (_) { storageAvailable = false; return null; }
    }
    function writeStorage(key, value) {
        try { window.localStorage.setItem(key, value); }
        catch (_) { storageAvailable = false; }
    }
    function parseBest(value) {
        if (typeof value !== "string" || value.length > 13 || !/^\d+$/.test(value)) return 0;
        const number = Number(value);
        return Number.isSafeInteger(number) && number <= 1e12 ? number : 0;
    }

    const raw = readStorage(SAVE_KEY);
    const restored = Core.parseGame(raw);
    let state = restored || Core.createGame();
    let paused = Boolean(restored && !state.over && !(state.won && !state.continued));
    let pauseReason = restored ? "已恢复上次的棋盘，想好后再出发。" : "下一步，等你回来。";
    let best = Math.max(parseBest(readStorage(BEST_KEY)), state.score);
    const tiles = [];
    // 格子只创建一次；移动、撤销和重开都复用这16个节点。
    for (let row = 0; row < 4; row += 1) {
        const rowElement = document.createElement("div");
        rowElement.className = "board-row";
        rowElement.setAttribute("role", "row");
        for (let col = 0; col < 4; col += 1) {
            const tile = document.createElement("div");
            tile.className = "tile";
            tile.setAttribute("role", "gridcell");
            rowElement.append(tile);
            tiles.push(tile);
        }
        board.append(rowElement);
    }

    function save() {
        // 其他标签页可能刚刷新了纪录，旧页面不能写回较低分数。
        best = Math.max(best, state.score, parseBest(readStorage(BEST_KEY)));
        writeStorage(SAVE_KEY, Core.serializeGame(state));
        writeStorage(BEST_KEY, String(best));
        byId("storage-status").textContent = storageAvailable
            ? "残局与最佳分数仅保存在当前浏览器。"
            : "浏览器暂时无法保存。仍可游玩，离开后本局可能丢失。";
    }

    function publishBest() {
        if (best <= publishedBest) return;
        try {
            if (typeof window.Arcade?.recordBest === "function") {
                window.Arcade.recordBest({ value: best, label: `${best.toLocaleString("zh-CN")} 分`, mode: "classic", higherIsBetter: true });
                publishedBest = best;
            }
        } catch (_) { /* 公共纪录不可用时，独立游戏仍正常运行。 */ }
    }

    function stopAnimations() {
        for (const tile of tiles) tile.classList.remove("is-merged", "is-spawned");
    }

    let lastMessage;
    function render(message, effect) {
        lastMessage = message;
        stopAnimations();
        state.board.flat().forEach((value, index) => {
            const tile = tiles[index];
            const digits = String(value).length;
            tile.textContent = value || "";
            tile.dataset.value = String(value);
            tile.dataset.digits = digits > 6 ? "many" : String(digits);
            tile.dataset.large = String(value > 2048);
            tile.setAttribute("aria-label", `第${Math.floor(index / 4) + 1}行，第${index % 4 + 1}列：${value || "空"}`);
        });
        byId("score").textContent = String(state.score);
        byId("best").textContent = String(best);
        const victory = state.won && !state.continued;
        const blocked = paused || state.over || victory;
        overlay.hidden = !blocked;
        resumeButton.hidden = !paused || victory || state.over;
        continueButton.hidden = !victory;
        undoButton.disabled = !state.undo || paused;
        pauseButton.disabled = state.over || victory;
        pauseButton.textContent = paused ? "继续" : "暂停";
        pauseButton.setAttribute("aria-pressed", String(paused));
        directions.forEach((button) => { button.disabled = blocked; });
        board.setAttribute("aria-disabled", String(blocked));
        if (victory) {
            byId("overlay-mark").textContent = "2048";
            byId("overlay-title").textContent = "合成了，2048！";
            byId("overlay-description").textContent = "目标达成。继续挑战更大的数字吧。";
            status.textContent = `已达成2048，当前${state.score}分。可继续挑战或撤销一步。`;
        } else if (state.over) {
            byId("overlay-mark").textContent = "· · ·";
            byId("overlay-title").textContent = UIcopy.text('没有可移动的格子，本局结束', '没有可移动的格子了');
            byId("overlay-description").textContent = state.undo ? UIcopy.text('可以撤销一步或重新开始。', '这局到这里。可以撤销一步，再找条路。') : UIcopy.text('请点「重新开始」。', '这局到这里。重新开始，再试一次吧。');
            status.textContent = `本局结束，共${state.score}分。`;
        } else if (paused) {
            byId("overlay-mark").textContent = "Ⅱ";
            byId("overlay-title").textContent = "已暂停";
            byId("overlay-description").textContent = UIcopy.text('点击「继续游戏」或按 P 恢复棋盘。', pauseReason);
            status.textContent = "已暂停，点击继续游戏或按 P。";
        } else if (message) status.textContent = typeof message === 'function' ? message() : message;
        if (effect && !blocked && !reducedMotion.matches && !document.hidden) {
            // 一次短CSS动画，不开启逐帧循环或清理定时器。
            void board.offsetWidth;
            effect.merged.forEach((index) => tiles[index].classList.add("is-merged"));
            if (effect.spawned !== null) tiles[effect.spawned].classList.add("is-spawned");
        }
    }

    function focusBoard() { board.focus({ preventScroll: true }); }
    function move(direction) {
        if (paused || document.hidden || dialog.open) return;
        const result = Core.moveGame(state, direction);
        if (!result.changed) {
            lastMessage = null;
            if (result.reason === "limit") {
                status.textContent = "这份存档已达到数字上限，请重新开始。";
                return;
            }
            if (!state.over && !(state.won && !state.continued)) status.textContent = "这个方向移不动，试试另一个方向。";
            return;
        }
        state = result.state;
        best = Math.max(best, state.score);
        save();
        publishBest();
        render(result.gain ? `合并 +${result.gain} 分，当前 ${state.score} 分。` : () => UIcopy.text('移动成功。', '已移动，想一想下一步。'), result);
    }

    function undo() {
        if (paused || !state.undo || dialog.open || document.hidden) return;
        state = Core.undoGame(state);
        save();
        render("已撤销一步，分数与棋盘一起还原。个人最佳保留。");
        focusBoard();
    }

    function setPaused(value, reason = "下一步，等你回来。") {
        gesture = null;
        if (state.over || (state.won && !state.continued)) { stopAnimations(); return; }
        paused = value;
        pauseReason = reason;
        render(value ? "" : "继续这一局。方向键或滑动，开始合并。");
        if (!value) focusBoard();
    }

    undoButton.addEventListener("click", undo);
    pauseButton.addEventListener("click", () => setPaused(!paused));
    resumeButton.addEventListener("click", () => setPaused(false));
    continueButton.addEventListener("click", () => {
        state = Core.continueGame(state);
        paused = false;
        save();
        render(() => UIcopy.text('继续合并，挑战更高分数。', '2048 之后，还有更多可能。继续挑战！'));
        focusBoard();
    });
    directions.forEach((button) => button.addEventListener("click", () => move(button.dataset.direction)));
    byId("restart-button").addEventListener("click", () => {
        gesture = null;
        stopAnimations();
        dialog.showModal();
    });
    byId("cancel-restart").addEventListener("click", () => dialog.close());
    byId("confirm-restart").addEventListener("click", () => {
        dialog.close();
        state = Core.createGame();
        paused = false;
        save();
        render("新的一局。方向键或滑动，开始合并。");
        focusBoard();
    });
    const keyDirections = { ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", a: "left", d: "right", w: "up", s: "down" };
    document.addEventListener("keydown", (event) => {
        if (dialog.open || event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
            event.target.closest("input, textarea, select, [contenteditable='true']")) return;
        const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
        if (!(key in keyDirections) && key !== "p" && key !== "u") return;
        event.preventDefault();
        if (event.repeat || document.hidden) return;
        if (key in keyDirections) move(keyDirections[key]);
        else if (key === "p") setPaused(!paused);
        else undo();
    });

    board.addEventListener("pointerdown", (event) => {
        if (!event.isPrimary) { gesture = null; return; }
        if (event.button !== 0 || paused || state.over || dialog.open || (state.won && !state.continued)) return;
        gesture = { x: event.clientX, y: event.clientY, id: event.pointerId };
        board.setPointerCapture(event.pointerId);
    });
    board.addEventListener("pointerup", (event) => {
        if (!gesture || event.pointerId !== gesture.id) return;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        gesture = null;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
        move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up"));
    });
    board.addEventListener("pointercancel", () => { gesture = null; });
    board.addEventListener("lostpointercapture", () => { gesture = null; });
    board.addEventListener("animationend", (event) => event.target.classList.remove("is-spawned", "is-merged"));
    window.addEventListener("blur", () => setPaused(true, "页面已失去焦点，棋盘留在这里等你。"));
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) setPaused(true, "切换页面时已自动暂停。准备好了再继续。");
    });
    window.addEventListener("pagehide", () => { gesture = null; stopAnimations(); });
    window.addEventListener("storage", (event) => {
        if (event.key !== BEST_KEY) return;
        best = Math.max(best, parseBest(event.newValue));
        byId("best").textContent = String(best);
    });
    reducedMotion.addEventListener("change", stopAnimations);

    save();
    publishBest();
    document.addEventListener('copy-changed', () => render(lastMessage));
    render(raw && !restored ? "上次存档无法读取，已为你开始新的一局。" : "方向键或滑动，开始合并。");
})();
