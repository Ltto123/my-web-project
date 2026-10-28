"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Core = require("./core.js");

function running() {
    const state = Core.createGame();
    Core.start(state);
    return state;
}

function top(state) {
    return state.layers[state.layers.length - 1];
}

function land(state, offset = 0) {
    state.moving.x = top(state).x + offset;
    return Core.drop(state);
}

function close(actual, expected, tolerance = 1e-8) {
    assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

function validSnapshot() {
    const state = running();
    land(state, 20);
    Core.advance(state, 0.1);
    return JSON.parse(Core.serialize(state));
}

test("new game is independent and cannot drop before start", () => {
    const state = Core.createGame();
    assert.equal(state.status, "ready");
    assert.equal(state.score, 0);
    assert.equal(state.streak, 0);
    assert.deepEqual(state.layers, [{ x: 0, width: 200, level: 0 }]);
    assert.equal(state.moving.width, 200);
    assert.equal(state.travel, 160);
    assert.equal(Core.drop(state).kind, "ignored");
    state.layers[0].width = 80;
    assert.equal(Core.createGame().layers[0].width, 200);
});

for (const offset of [-40, 40]) {
    test(`cut ${offset < 0 ? "left" : "right"} keeps the overlap and reports the lost fragment`, () => {
        const state = running();
        const result = land(state, offset);
        assert.equal(result.kind, "cut");
        assert.equal(state.score, 1);
        assert.equal(state.streak, 0);
        close(top(state).width, 160);
        close(top(state).x, offset / 2);
        assert.equal(top(state).level, 1);
        close(result.offcut.width, 40);
        close(result.offcut.x, Math.sign(offset) * 120);
        assert.equal(result.offcut.level, 1);
        assert.equal(result.restored, 0);
        assert.equal(state.moving.width, 160);
    });
}

for (const offset of [-200, 200, -230, 230]) {
    test(`offset ${offset} with no positive overlap ends the run`, () => {
        const state = running();
        const result = land(state, offset);
        assert.equal(result.kind, "miss");
        assert.equal(state.status, "gameover");
        assert.equal(state.score, 0);
        assert.equal(state.layers.length, 1);
        assert.equal(result.offcut.width, 200);
        assert.equal(Core.drop(state).kind, "ignored");
        Core.resume(state);
        assert.equal(state.status, "gameover");
    });
}

test("any positive overlap survives, including a very narrow sliver", () => {
    const state = running();
    const result = land(state, 199.99);
    assert.equal(result.kind, "cut");
    assert.equal(state.status, "running");
    close(top(state).width, 0.01);
});

test("perfect tolerance snaps without cutting", () => {
    const state = running();
    const result = land(state, 3);
    assert.equal(result.kind, "perfect");
    assert.equal(result.offcut, null);
    assert.equal(state.streak, 1);
    close(top(state).x, 0);
    close(top(state).width, 200);
});

test("narrow blocks have a proportional perfect tolerance", () => {
    const state = running();
    land(state, 190);
    assert.equal(top(state).width, 10);
    assert.equal(land(state, 0.5).kind, "perfect");
    assert.equal(top(state).width, 10);
    assert.equal(land(state, 0.7).kind, "cut");
    close(top(state).width, 9.3);
    assert.equal(state.streak, 0);
});

test("third consecutive perfect restores a little width and a cut resets the streak", () => {
    const state = running();
    land(state, 40);
    assert.equal(top(state).width, 160);
    assert.equal(land(state).restored, 0);
    assert.equal(land(state).restored, 0);
    assert.equal(land(state).restored, 3);
    assert.equal(top(state).width, 163);
    assert.equal(land(state).restored, 3);
    assert.equal(top(state).width, 166);
    land(state, 10);
    assert.equal(state.streak, 0);
    assert.equal(land(state).restored, 0);
});

test("width restoration never exceeds the starting platform", () => {
    const state = running();
    land(state, 5);
    for (let i = 0; i < 30; i += 1) {
        const result = land(state);
        assert.ok(result.restored >= 0 && result.restored <= 3);
        assert.ok(top(state).width <= 200);
    }
    assert.equal(top(state).width, 200);
});

test("speed increases by score and has a hard ceiling", () => {
    assert.equal(Core.speedFor(0), 112);
    assert.equal(Core.speedFor(10), 152);
    assert.equal(Core.speedFor(34), 248);
    assert.equal(Core.speedFor(35), 250);
    assert.equal(Core.speedFor(100000), 250);
});

test("motion is elapsed-time based through multiple boundary reflections", () => {
    const coarse = running();
    const fine = running();
    const medium = running();
    Core.advance(coarse, 13.125);
    for (let i = 0; i < 1575; i += 1) Core.advance(fine, 1 / 120);
    for (let i = 0; i < 525; i += 1) Core.advance(medium, 1 / 40);
    close(coarse.moving.x, fine.moving.x, 1e-6);
    close(coarse.moving.x, medium.moving.x, 1e-6);
    assert.equal(coarse.moving.direction, fine.moving.direction);
    assert.equal(coarse.moving.direction, medium.moving.direction);
    assert.ok(Math.abs(coarse.moving.x - top(coarse).x) <= 160);
});

test("pause freezes motion and scoring, resume preserves the current run", () => {
    const state = running();
    Core.advance(state, 0.2);
    Core.pause(state);
    assert.equal(state.status, "paused");
    const before = JSON.stringify(state);
    Core.advance(state, 10);
    assert.equal(Core.drop(state).kind, "ignored");
    assert.equal(JSON.stringify(state), before);
    Core.resume(state);
    assert.equal(state.status, "running");
    Core.advance(state, 0.1);
    assert.notEqual(state.moving.x, JSON.parse(before).moving.x);
    assert.equal(state.score, 0);
});

test("long runs and repeated fresh games do not accumulate hidden layers", () => {
    for (let run = 0; run < 8; run += 1) {
        const state = running();
        for (let i = 0; i < 1000; i += 1) {
            land(state);
            assert.ok(state.layers.length <= 20);
        }
        assert.equal(state.score, 1000);
        assert.equal(top(state).level, 1000);
        assert.equal(state.layers[0].level, 981);
        assert.ok(Core.serialize(state).length <= 12000);
    }
});

test("saved active or paused games restore paused with matching geometry", () => {
    const state = running();
    land(state, -35);
    land(state);
    Core.advance(state, 0.45);
    for (const pauseFirst of [false, true]) {
        if (pauseFirst) Core.pause(state);
        const restored = Core.restore(Core.serialize(state));
        assert.ok(restored);
        assert.equal(restored.status, "paused");
        assert.equal(restored.score, state.score);
        assert.equal(restored.streak, state.streak);
        assert.deepEqual(restored.layers, state.layers);
        assert.deepEqual(restored.moving, state.moving);
        assert.equal(restored.travel, 160);
        Core.resume(restored);
        assert.equal(land(restored).kind, "perfect");
    }
});

test("fresh and finished games are not resumed as an unfinished run", () => {
    assert.equal(Core.serialize(Core.createGame()), null);
    const state = running();
    land(state, 200);
    assert.equal(Core.serialize(state), null);
});

for (const raw of [null, undefined, "", "{", "null", "[]", "42", "{}", "x".repeat(12001)]) {
    test(`damaged snapshot is ignored: ${String(raw).slice(0, 20)}`, () => {
        assert.equal(Core.restore(raw), null);
    });
}

const corruptions = {
    "unsupported version": (s) => { s.version = 999; },
    "inactive status": (s) => { s.status = "gameover"; },
    "changed travel distance": (s) => { s.travel = 100000; },
    "negative score": (s) => { s.score = -1; },
    "fractional score": (s) => { s.score = 1.5; },
    "string score": (s) => { s.score = "1"; },
    "oversized score": (s) => { s.score = 1000000001; },
    "negative streak": (s) => { s.streak = -1; },
    "fractional streak": (s) => { s.streak = 0.5; },
    "streak greater than score": (s) => { s.streak = s.score + 1; },
    "missing layers": (s) => { delete s.layers; },
    "empty layers": (s) => { s.layers = []; },
    "too many layers": (s) => { s.layers = Array.from({ length: 21 }, () => s.layers[0]); },
    "zero width": (s) => { s.layers[0].width = 0; },
    "oversized width": (s) => { s.layers[0].width = 201; },
    "nonfinite width": (s) => { s.layers[0].width = Infinity; },
    "nonfinite coordinate": (s) => { s.layers[0].x = NaN; },
    "oversized coordinate": (s) => { s.layers[0].x = 1000000001; },
    "negative level": (s) => { s.layers[0].level = -1; },
    "fractional level": (s) => { s.layers[0].level = 0.5; },
    "nonsequential levels": (s) => { s.layers[0].level = s.layers[1].level; },
    "final level different from score": (s) => { s.layers.at(-1).level += 1; },
    "missing moving block": (s) => { delete s.moving; },
    "mismatched moving width": (s) => { s.moving.width -= 1; },
    "invalid direction": (s) => { s.moving.direction = 0; },
    "moving outside range": (s) => { s.moving.x = s.layers.at(-1).x + 160.1; },
};

for (const [label, corrupt] of Object.entries(corruptions)) {
    test(`rejects snapshot with ${label}`, () => {
        const data = validSnapshot();
        corrupt(data);
        assert.equal(Core.restore(JSON.stringify(data)), null);
    });
}
