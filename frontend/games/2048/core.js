(function (root, factory) {
    "use strict";
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.Game2048 = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";

    const SIZE = 4;
    const MAX_SAVE_LENGTH = 8192;
    const MAX_TILE = 2 ** 30;
    const MAX_SCORE = 1e12;
    const cloneBoard = (board) => board.map((row) => row.slice());
    const emptyBoard = () => Array.from({ length: SIZE }, () => [0, 0, 0, 0]);
    const hasWon = (board) => board.some((row) => row.some((value) => value >= 2048));

    function isOver(board) {
        for (let row = 0; row < SIZE; row += 1) {
            for (let col = 0; col < SIZE; col += 1) {
                const value = board[row][col];
                if (!value || (row < 3 && value === board[row + 1][col]) ||
                    (col < 3 && value === board[row][col + 1])) return false;
            }
        }
        return true;
    }

    function snapshot(state) {
        return {
            board: cloneBoard(state.board), score: state.score,
            won: state.won, continued: state.continued, over: state.over,
        };
    }

    function moveBoard(board, direction) {
        if (!["left", "right", "up", "down"].includes(direction)) {
            throw new RangeError("未知移动方向");
        }
        const next = emptyBoard();
        const merged = [];
        let gain = 0;
        const vertical = direction === "up" || direction === "down";
        const reverse = direction === "right" || direction === "down";
        for (let line = 0; line < SIZE; line += 1) {
            const cells = Array.from({ length: SIZE }, (_, offset) => {
                const position = reverse ? SIZE - 1 - offset : offset;
                return vertical ? [position, line] : [line, position];
            });
            const values = cells.map(([row, col]) => board[row][col]).filter(Boolean);
            let output = 0;
            for (let input = 0; input < values.length; input += 1) {
                let value = values[input];
                const [row, col] = cells[output++];
                // 跳过被合并的下一块，新块不再参与本回合合并。
                if (value === values[input + 1]) {
                    value *= 2;
                    input += 1;
                    gain += value;
                    merged.push(row * SIZE + col);
                }
                next[row][col] = value;
            }
        }
        const changed = board.some((row, r) => row.some((value, c) => value !== next[r][c]));
        return { board: next, gain, changed, merged };
    }

    function spawn(board, random) {
        const empty = [];
        for (let i = 0; i < 16; i += 1) {
            if (board[Math.floor(i / SIZE)][i % SIZE] === 0) empty.push(i);
        }
        if (!empty.length) return null;
        const index = empty[Math.floor(random() * empty.length)];
        board[Math.floor(index / SIZE)][index % SIZE] = random() < 0.9 ? 2 : 4;
        return index;
    }

    function createGame(random = Math.random) {
        const board = emptyBoard();
        spawn(board, random);
        spawn(board, random);
        return { board, score: 0, won: false, continued: false, over: false, undo: null };
    }

    function moveGame(state, direction, random = Math.random) {
        const unchanged = { state, changed: false, spawned: null, merged: [], gain: 0 };
        if (state.over || (state.won && !state.continued)) return unchanged;
        const result = moveBoard(state.board, direction);
        if (!result.changed) return unchanged;
        // 人为改写的极限存档不能继续生成超出校验范围的结果。
        if (state.score + result.gain > MAX_SCORE || result.board.some((row) => row.some((tile) => tile > MAX_TILE))) {
            return { ...unchanged, reason: "limit" };
        }
        const spawned = spawn(result.board, random);
        const next = {
            board: result.board, score: state.score + result.gain,
            won: hasWon(result.board), continued: state.continued,
            over: isOver(result.board), undo: snapshot(state),
        };
        return { state: next, changed: true, spawned, merged: result.merged, gain: result.gain };
    }

    function undoGame(state) {
        return state.undo ? { ...snapshot(state.undo), undo: null } : state;
    }

    function continueGame(state) {
        return state.won ? { ...state, continued: true } : state;
    }

    function serializeGame(state) {
        return JSON.stringify({ version: 1, state: snapshot(state), undo: state.undo ? snapshot(state.undo) : null });
    }

    function validSnapshot(value) {
        if (!value || typeof value !== "object" || Array.isArray(value) ||
            Object.hasOwn(value, "undo") || !Array.isArray(value.board) || value.board.length !== SIZE ||
            !Number.isSafeInteger(value.score) || value.score < 0 || value.score > MAX_SCORE ||
            typeof value.continued !== "boolean") return null;
        let occupied = false;
        for (const row of value.board) {
            if (!Array.isArray(row) || row.length !== SIZE) return null;
            for (const tile of row) {
                if (!Number.isSafeInteger(tile) || tile < 0 || tile > MAX_TILE ||
                    (tile !== 0 && (tile < 2 || !Number.isInteger(Math.log2(tile))))) return null;
                if (tile) occupied = true;
            }
        }
        if (!occupied) return null;
        const won = hasWon(value.board);
        return {
            board: cloneBoard(value.board), score: value.score, won,
            continued: won && value.continued, over: isOver(value.board),
        };
    }

    function parseGame(raw) {
        if (typeof raw !== "string" || raw.length > MAX_SAVE_LENGTH) return null;
        try {
            const value = JSON.parse(raw);
            if (!value || value.version !== 1) return null;
            const state = validSnapshot(value.state);
            if (!state || (value.undo !== null && !validSnapshot(value.undo))) return null;
            return { ...state, undo: value.undo === null ? null : validSnapshot(value.undo) };
        } catch (_) {
            return null;
        }
    }

    return { moveBoard, createGame, moveGame, undoGame, continueGame, serializeGame, parseGame };
});
