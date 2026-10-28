(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MinesweeperCore = api;
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const DIFFICULTIES = Object.freeze({
        easy: Object.freeze({ width: 9, height: 9, mines: 10, label: '初级' }),
        medium: Object.freeze({ width: 16, height: 16, mines: 40, label: '中级' }),
        hard: Object.freeze({ width: 30, height: 16, mines: 99, label: '高级' })
    });
    const MAX_ELAPSED_MS = 7 * 24 * 60 * 60 * 1000;
    const MAX_SAVE_LENGTH = 12000;

    function createGame(mode = 'easy') {
        if (!Object.hasOwn(DIFFICULTIES, mode)) mode = 'easy';
        const preset = DIFFICULTIES[mode];
        const size = preset.width * preset.height;
        return {
            mode, width: preset.width, height: preset.height, mineCount: preset.mines,
            status: 'ready', mines: Array(size).fill(false), revealed: Array(size).fill(false),
            flagged: Array(size).fill(false), counts: Array(size).fill(0), first: null, exploded: null
        };
    }

    function validIndex(index, size) {
        return Number.isInteger(index) && index >= 0 && index < size;
    }

    function neighbors(index, width, height) {
        if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
            width * height > 480 || !validIndex(index, width * height)) return [];
        const result = [];
        const row = Math.floor(index / width);
        const column = index % width;
        for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
                if (dx === 0 && dy === 0) continue;
                const y = row + dy;
                const x = column + dx;
                if (x >= 0 && x < width && y >= 0 && y < height) result.push(y * width + x);
            }
        }
        return result;
    }

    function countNeighbors(game) {
        game.counts.fill(0);
        for (let index = 0; index < game.mines.length; index++) {
            if (!game.mines[index]) continue;
            for (const next of neighbors(index, game.width, game.height)) game.counts[next]++;
        }
    }

    function plantMines(game, first, rng) {
        // 首击及其八邻域留空；从剩余位置无放回抽取，数量固定。
        const excluded = new Set([first, ...neighbors(first, game.width, game.height)]);
        const candidates = [];
        for (let index = 0; index < game.mines.length; index++) {
            if (!excluded.has(index)) candidates.push(index);
        }
        for (let offset = 0; offset < game.mineCount; offset++) {
            let sample = rng();
            if (!Number.isFinite(sample) || sample < 0 || sample >= 1) sample = Math.random();
            const selected = offset + Math.floor(sample * (candidates.length - offset));
            [candidates[offset], candidates[selected]] = [candidates[selected], candidates[offset]];
            game.mines[candidates[offset]] = true;
        }
        game.first = first;
        game.status = 'playing';
        countNeighbors(game);
    }

    function canPlay(game, index) {
        return game && (game.status === 'ready' || game.status === 'playing') &&
            validIndex(index, game.width * game.height);
    }

    function markWin(game) {
        if (game.status !== 'playing') return;
        for (let index = 0; index < game.mines.length; index++) {
            if (!game.mines[index] && !game.revealed[index]) return;
        }
        game.status = 'won';
    }

    function openCells(game, starts) {
        // 队列每格最多入队一次，避免递归和大空白区重复扩张。
        const queued = new Uint8Array(game.mines.length);
        const pending = [];
        for (const index of starts) {
            if (!queued[index]) {
                queued[index] = 1;
                pending.push(index);
            }
        }
        let changed = false;
        for (let cursor = 0; cursor < pending.length; cursor++) {
            const index = pending[cursor];
            if (game.revealed[index] || game.flagged[index]) continue;
            game.revealed[index] = true;
            changed = true;
            if (game.mines[index]) {
                game.exploded = index;
                game.status = 'lost';
                return true;
            }
            if (game.counts[index] !== 0) continue;
            for (const next of neighbors(index, game.width, game.height)) {
                if (!queued[next] && !game.revealed[next] && !game.flagged[next]) {
                    queued[next] = 1;
                    pending.push(next);
                }
            }
        }
        if (changed) markWin(game);
        return changed;
    }

    function reveal(game, index, rng = Math.random) {
        if (!canPlay(game, index) || game.revealed[index] || game.flagged[index]) return false;
        if (game.status === 'ready') plantMines(game, index, rng);
        return openCells(game, [index]);
    }

    function toggleFlag(game, index) {
        if (!canPlay(game, index) || game.revealed[index]) return false;
        game.flagged[index] = !game.flagged[index];
        return true;
    }

    function chord(game, index) {
        if (!canPlay(game, index) || game.status !== 'playing' ||
            !game.revealed[index] || game.counts[index] === 0) return false;
        const nearby = neighbors(index, game.width, game.height);
        if (nearby.filter(next => game.flagged[next]).length !== game.counts[index]) return false;
        return openCells(game, nearby);
    }

    function indices(values) {
        const result = [];
        for (let index = 0; index < values.length; index++) {
            if (values[index]) result.push(index);
        }
        return result;
    }

    function validElapsed(value) {
        return Number.isInteger(value) && value >= 0 && value <= MAX_ELAPSED_MS;
    }

    function serialize(game, elapsedMs) {
        if (!game || !validElapsed(elapsedMs) ||
            (game.status !== 'ready' && game.status !== 'playing')) return null;
        try {
            const raw = JSON.stringify({
                v: 1, mode: game.mode, status: game.status, first: game.first,
                mines: indices(game.mines), revealed: indices(game.revealed),
                flags: indices(game.flagged), elapsedMs
            });
            return raw.length <= MAX_SAVE_LENGTH ? raw : null;
        } catch (_) {
            return null;
        }
    }

    function decodeIndices(values, size) {
        if (!Array.isArray(values) || values.length > size) return null;
        const result = Array(size).fill(false);
        for (const index of values) {
            if (!validIndex(index, size) || result[index]) return null;
            result[index] = true;
        }
        return result;
    }

    function restore(raw) {
        if (typeof raw !== 'string' || raw.length > MAX_SAVE_LENGTH) return null;
        try {
            const saved = JSON.parse(raw);
            if (!saved || Array.isArray(saved) || typeof saved !== 'object' || saved.v !== 1 ||
                typeof saved.mode !== 'string' || !Object.hasOwn(DIFFICULTIES, saved.mode) ||
                (saved.status !== 'ready' && saved.status !== 'playing') || !validElapsed(saved.elapsedMs)) return null;
            const game = createGame(saved.mode);
            const size = game.mines.length;
            const mines = decodeIndices(saved.mines, size);
            const revealed = decodeIndices(saved.revealed, size);
            const flagged = decodeIndices(saved.flags, size);
            if (!mines || !revealed || !flagged) return null;
            for (let index = 0; index < size; index++) {
                if (revealed[index] && (mines[index] || flagged[index])) return null;
            }
            if (saved.status === 'ready') {
                if (saved.mines.length || saved.revealed.length || saved.first !== null || saved.elapsedMs !== 0) return null;
            } else {
                if (saved.mines.length !== game.mineCount || saved.revealed.length === 0 ||
                    saved.revealed.length >= size - game.mineCount || !validIndex(saved.first, size) ||
                    !revealed[saved.first] || mines[saved.first]) return null;
                // 首击邻域无雷；提前插旗的安全格允许尚未展开。
                if (neighbors(saved.first, game.width, game.height).some(index => mines[index])) return null;
            }
            game.status = saved.status;
            game.first = saved.first;
            game.mines = mines;
            game.revealed = revealed;
            game.flagged = flagged;
            countNeighbors(game);
            return { game, elapsedMs: saved.elapsedMs };
        } catch (_) {
            return null;
        }
    }

    return { DIFFICULTIES, MAX_ELAPSED_MS, createGame, neighbors, reveal, toggleFlag, chord, serialize, restore };
}));
