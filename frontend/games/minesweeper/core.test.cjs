'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
let core = {};
try { core = require('./core.js'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }

test('core exposes a fresh board factory', () => {
    assert.equal(typeof core.createGame, 'function');
    const game = core.createGame();
    assert.equal(game.mode, 'easy');
    assert.equal(game.status, 'ready');
    assert.equal(game.mines.length, 81);
    assert.equal(game.mines.filter(Boolean).length, 0);
});

function random(seed = 1) {
    return () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}
function adjacent(index, width, height) {
    const row = Math.floor(index / width);
    const column = index % width;
    const result = [];
    for (let r = Math.max(0, row - 1); r <= Math.min(height - 1, row + 1); r++) {
        for (let c = Math.max(0, column - 1); c <= Math.min(width - 1, column + 1); c++) {
            const next = r * width + c;
            if (next !== index) result.push(next);
        }
    }
    return result;
}
function fixture() {
    const game = core.createGame();
    for (const index of [0, 2, 10, 18, 20, 35, 50, 57, 65, 80]) game.mines[index] = true;
    game.counts = game.mines.map((_, index) => adjacent(index, 9, 9).filter(next => game.mines[next]).length);
    game.status = 'playing';
    game.first = 40;
    return game;
}
function inProgress() {
    const game = core.createGame();
    core.reveal(game, 40, random(248));
    assert.equal(game.status, 'playing');
    return game;
}

test('three presets have independent bounded arrays; invalid modes safely default', () => {
    for (const [mode, width, height, mines] of [['easy', 9, 9, 10], ['medium', 16, 16, 40], ['hard', 30, 16, 99]]) {
        const game = core.createGame(mode);
        assert.equal(game.width, width);
        assert.equal(game.height, height);
        assert.equal(game.mineCount, mines);
        assert.equal(game.revealed.length, width * height);
        game.revealed[0] = true;
        assert.equal(game.flagged[0], false);
        assert.equal(core.createGame(mode).revealed[0], false);
    }
    assert.equal(core.createGame('__proto__').mode, 'easy');
    assert.equal(core.createGame('unknown').mode, 'easy');
});

test('neighbors never wrap across rows, include self, or accept invalid indices', () => {
    assert.equal(typeof core.neighbors, 'function');
    assert.deepEqual(core.neighbors(0, 9, 9), [1, 9, 10]);
    assert.deepEqual(core.neighbors(8, 9, 9), [7, 16, 17]);
    assert.deepEqual(core.neighbors(80, 9, 9), [70, 71, 79]);
    assert.equal(core.neighbors(40, 9, 9).length, 8);
    for (const index of [-1, 81, 2.5, NaN, Infinity, '3', null]) assert.deepEqual(core.neighbors(index, 9, 9), []);
    assert.deepEqual(core.neighbors(0, 0, 9), []);
});

test('first click and its neighborhood are safe for every difficulty and position', () => {
    assert.equal(typeof core.reveal, 'function');
    for (const mode of ['easy', 'medium', 'hard']) {
        const preset = core.DIFFICULTIES[mode];
        const total = preset.width * preset.height;
        for (const first of [0, preset.width - 1, total - preset.width, total - 1, Math.floor(total / 2)]) {
            for (let seed = 1; seed <= 20; seed++) {
                const game = core.createGame(mode);
                assert.equal(core.reveal(game, first, random(seed)), true);
                assert.equal(game.mines.filter(Boolean).length, preset.mines);
                assert.equal(game.first, first);
                assert.equal(game.revealed[first], true);
                assert.equal(game.counts[first], 0);
                for (const index of [first, ...adjacent(first, game.width, game.height)]) {
                    assert.equal(game.mines[index], false);
                    assert.equal(game.revealed[index], true);
                }
                game.counts.forEach((count, index) => {
                    assert.equal(count, adjacent(index, game.width, game.height).filter(next => game.mines[next]).length);
                });
            }
        }
    }
});

test('invalid reveals and flagged first clicks do not seed the board', () => {
    assert.equal(typeof core.toggleFlag, 'function');
    const game = core.createGame();
    for (const index of [-1, 81, 0.5, NaN, '0']) assert.equal(core.reveal(game, index), false);
    core.toggleFlag(game, 0);
    assert.equal(core.reveal(game, 0), false);
    assert.equal(game.status, 'ready');
    assert.equal(game.mines.filter(Boolean).length, 0);
    assert.equal(core.toggleFlag(game, 0), true);
    assert.equal(core.reveal(game, 0, random()), true);
});

test('flood fill reveals precisely the connected zeros and their numbered border, skipping flags', () => {
    const game = fixture();
    game.flagged[61] = true;
    const expected = new Set();
    const work = [62];
    while (work.length) {
        const index = work.pop();
        if (expected.has(index) || game.flagged[index]) continue;
        expected.add(index);
        if (game.counts[index] === 0) work.push(...adjacent(index, 9, 9));
    }
    assert.equal(core.reveal(game, 62), true);
    assert.deepEqual(game.revealed.flatMap((value, index) => value ? [index] : []), [...expected].sort((a, b) => a - b));
    assert.equal(game.revealed[61], false);
    assert.equal(game.status, 'playing');
});

test('flags toggle only on covered cells and accept invalid inputs without mutation', () => {
    const game = fixture();
    core.reveal(game, 11);
    assert.equal(core.toggleFlag(game, 11), false);
    assert.equal(core.toggleFlag(game, 1), true);
    assert.equal(game.flagged[1], true);
    assert.equal(core.reveal(game, 1), false);
    assert.equal(core.toggleFlag(game, 1), true);
    for (const index of [-1, 81, NaN, '1']) assert.equal(core.toggleFlag(game, index), false);
});

test('number chording needs an exact flag count and opens all other neighbors', () => {
    assert.equal(typeof core.chord, 'function');
    const game = fixture();
    core.reveal(game, 11);
    assert.equal(core.chord(game, 11), false);
    for (const index of [2, 10, 20]) core.toggleFlag(game, index);
    assert.equal(core.chord(game, 11), true);
    for (const index of adjacent(11, 9, 9)) assert.equal(game.revealed[index], !game.mines[index]);
    assert.equal(core.chord(game, 11), false);
    assert.equal(core.chord(game, 4), false);
    assert.equal(core.chord(game, -1), false);
});

test('incorrect flags during chording reveal an unflagged mine and lose', () => {
    const game = fixture();
    core.reveal(game, 11);
    for (const index of [1, 3, 12]) core.toggleFlag(game, index);
    assert.equal(core.chord(game, 11), true);
    assert.equal(game.status, 'lost');
    assert.equal(game.mines[game.exploded], true);
    assert.equal(game.revealed[game.exploded], true);
});

test('revealing a mine loses and all later board operations are inert', () => {
    const game = fixture();
    assert.equal(core.reveal(game, 0), true);
    assert.equal(game.status, 'lost');
    assert.equal(game.exploded, 0);
    const saved = JSON.stringify(game);
    assert.equal(core.reveal(game, 5), false);
    assert.equal(core.toggleFlag(game, 1), false);
    assert.equal(core.chord(game, 1), false);
    assert.equal(JSON.stringify(game), saved);
});

test('winning requires every safe cell, does not require flags, and is terminal', () => {
    const game = fixture();
    for (let index = 0; index < game.mines.length; index++) {
        if (!game.mines[index]) core.reveal(game, index);
    }
    assert.equal(game.status, 'won');
    assert.equal(game.revealed.filter(Boolean).length, 71);
    assert.equal(game.flagged.filter(Boolean).length, 0);
    assert.equal(core.reveal(game, 0), false);
    assert.equal(core.toggleFlag(game, 0), false);
    assert.equal(core.chord(game, 11), false);
});

test('ready and playing snapshots round-trip without aliasing, and counts are recomputed', () => {
    assert.equal(typeof core.serialize, 'function');
    assert.equal(typeof core.restore, 'function');
    const ready = core.createGame('hard');
    core.toggleFlag(ready, 12);
    const loadedReady = core.restore(core.serialize(ready, 0));
    assert.deepEqual(loadedReady, { game: ready, elapsedMs: 0 });
    const game = inProgress();
    const snapshot = JSON.parse(core.serialize(game, 12345));
    snapshot.counts = Array(81).fill(999);
    const restored = core.restore(JSON.stringify(snapshot));
    assert.deepEqual(restored, { game, elapsedMs: 12345 });
    restored.game.mines[0] = !restored.game.mines[0];
    assert.notDeepEqual(restored.game.mines, game.mines);
});

test('pre-first-click flags in safe neighborhood remain legal during restoration', () => {
    const game = core.createGame();
    core.toggleFlag(game, 1);
    core.reveal(game, 0, random(17));
    assert.equal(game.flagged[1], true);
    assert.equal(game.revealed[1], false);
    assert.deepEqual(core.restore(core.serialize(game, 51)), { game, elapsedMs: 51 });
});

test('restoration rejects malformed, oversized, foreign-mode and structurally invalid snapshots', () => {
    const base = JSON.parse(core.serialize(inProgress(), 12345));
    for (const raw of [null, undefined, 15, {}, '', '{', 'null', '[]', 'x'.repeat(12001)]) assert.equal(core.restore(raw), null);
    const cases = [
        data => { data.v = 99; },
        data => { data.mode = '__proto__'; },
        data => { data.mode = 'custom'; },
        data => { data.status = 'won'; },
        data => { data.status = 'lost'; },
        data => { data.mines = data.mines.slice(1); },
        data => { data.mines[0] = data.mines[1]; },
        data => { data.mines[0] = 81; },
        data => { data.mines[0] = -1; },
        data => { data.mines[0] = '0'; },
        data => { data.revealed.push(data.revealed[0]); },
        data => { data.revealed.push(data.mines[0]); },
        data => { data.revealed = []; },
        data => { data.flags = [data.revealed[0]]; },
        data => { data.flags = [0, 0]; },
        data => { data.flags = 'none'; },
        data => { data.first = data.mines[0]; },
        data => { data.first = null; },
        data => { data.first = 0.5; },
        data => { data.elapsedMs = -1; },
        data => { data.elapsedMs = 1.5; },
        data => { data.elapsedMs = '1'; },
        data => { data.elapsedMs = null; },
        data => { data.elapsedMs = 604800001; },
        data => { data.revealed = Array.from({ length: 81 }, (_, i) => i).filter(i => !data.mines.includes(i)); }
    ];
    cases.forEach((mutate, index) => {
        const data = structuredClone(base);
        mutate(data);
        assert.equal(core.restore(JSON.stringify(data)), null, `invalid case ${index}`);
    });
});

test('ready snapshots may have flags but never seeded mines, revealed cells, first index or time', () => {
    const base = JSON.parse(core.serialize(core.createGame(), 0));
    const cases = [
        data => { data.mines = [0]; },
        data => { data.revealed = [0]; },
        data => { data.first = 0; },
        data => { data.elapsedMs = 1; }
    ];
    for (const mutate of cases) {
        const data = structuredClone(base);
        mutate(data);
        assert.equal(core.restore(JSON.stringify(data)), null);
    }
});

test('snapshot time upper bound is inclusive and terminal games never restore', () => {
    const game = inProgress();
    assert.equal(core.restore(core.serialize(game, 604800000)).elapsedMs, 604800000);
    assert.equal(core.serialize(game, Infinity), null);
    assert.equal(core.serialize(game, -1), null);
    assert.equal(core.serialize(game, 604800001), null);
    core.reveal(game, game.mines.indexOf(true));
    assert.equal(core.serialize(game, 42), null);
});

test('random action sequences preserve board invariants and resume every live state', () => {
    for (const mode of ['easy', 'medium', 'hard']) {
        for (let seed = 1; seed <= 50; seed++) {
            const rng = random(seed * 107);
            const game = core.createGame(mode);
            for (let step = 0; step < 100; step++) {
                const index = Math.floor(rng() * game.mines.length);
                const action = Math.floor(rng() * 3);
                if (action === 0) core.toggleFlag(game, index);
                else if (action === 1) core.reveal(game, index, rng);
                else core.chord(game, index);
                assert.equal(game.revealed.some((value, i) => value && game.flagged[i]), false);
                if (game.status === 'lost' || game.status === 'won') {
                    assert.equal(core.serialize(game, step), null);
                    break;
                }
                const elapsedMs = game.status === 'ready' ? 0 : step;
                assert.deepEqual(core.restore(core.serialize(game, elapsedMs)), { game, elapsedMs });
            }
        }
    }
});

test('browser export works without CommonJS or DOM globals', () => {
    const fs = require('node:fs');
    const vm = require('node:vm');
    const sandbox = {};
    vm.runInNewContext(fs.readFileSync(require.resolve('./core.js'), 'utf8'), sandbox);
    assert.equal(typeof sandbox.MinesweeperCore.createGame, 'function');
    assert.equal(sandbox.MinesweeperCore.createGame('hard').mines.length, 480);
});
