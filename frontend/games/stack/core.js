/* 纯规则模块：不接触 DOM、网络或存储。 */
(function (root, factory) {
    const api = factory();
    if (typeof module === "object" && module.exports) module.exports = api;
    else root.StackCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
    "use strict";
    const WIDTH = 200;
    const TRAVEL = 160;
    const MAX_LAYERS = 20;
    const LIMIT = 1e9;
    const last = (state) => state.layers[state.layers.length - 1];
    const speedFor = (score) => Math.min(250, 112 + score * 4);
    function nextBlock(state) {
        const top = last(state);
        const direction = state.score % 2 === 0 ? 1 : -1;
        state.moving = { x: top.x - TRAVEL * direction, width: top.width, direction };
    }
    function createGame() {
        const state = { status: "ready", score: 0, streak: 0, travel: TRAVEL,
            layers: [{ x: 0, width: WIDTH, level: 0 }] };
        nextBlock(state);
        return state;
    }
    function start(state) { if (state.status === "ready") state.status = "running"; }
    function pause(state) { if (state.status === "running") state.status = "paused"; }
    function resume(state) { if (state.status === "paused") state.status = "running"; }
    function advance(state, seconds) {
        if (state.status !== "running" || !Number.isFinite(seconds) || seconds <= 0) return;
        const low = last(state).x - TRAVEL;
        const span = TRAVEL * 2;
        const moving = state.moving;
        // 三角波解析反射，跨多个边界也不会随帧率改变速度。
        let phase = moving.direction === 1 ? moving.x - low : span * 2 - (moving.x - low);
        phase = (phase + speedFor(state.score) * seconds) % (span * 2);
        moving.x = low + (phase < span ? phase : span * 2 - phase);
        moving.direction = phase < span ? 1 : -1;
    }
    function drop(state) {
        if (state.status !== "running") return { kind: "ignored", restored: 0, offcut: null };
        const top = last(state);
        const moving = state.moving;
        const offset = moving.x - top.x;
        const width = top.width - Math.abs(offset);
        const level = state.score + 1;
        if (width <= 0) {
            state.status = "gameover";
            return { kind: "miss", restored: 0, offcut: { x: moving.x, width: moving.width, level } };
        }
        let placed;
        let offcut = null;
        let restored = 0;
        const perfect = Math.abs(offset) <= Math.min(3, top.width * 0.06);
        if (perfect) {
            state.streak += 1;
            restored = state.streak >= 3 ? Math.min(3, WIDTH - top.width) : 0;
            placed = { x: top.x, width: top.width + restored, level };
        } else {
            state.streak = 0;
            placed = { x: top.x + offset / 2, width, level };
            offcut = { x: moving.x + Math.sign(offset) * width / 2, width: Math.abs(offset), level };
        }
        state.score += 1;
        state.layers.push(placed);
        if (state.layers.length > MAX_LAYERS) state.layers.shift();
        nextBlock(state);
        return { kind: perfect ? "perfect" : "cut", restored, offcut };
    }
    function serialize(state) {
        if (state.status !== "running" && state.status !== "paused") return null;
        return JSON.stringify({ version: 1, status: state.status, score: state.score,
            streak: state.streak, layers: state.layers, moving: state.moving, travel: TRAVEL });
    }
    function restore(raw) {
        if (typeof raw !== "string" || raw.length > 12000) return null;
        try {
            const data = JSON.parse(raw);
            const integer = (value) => Number.isInteger(value) && value >= 0 && value <= LIMIT;
            const coordinate = (value) => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= LIMIT;
            const validWidth = (value) => typeof value === "number" && Number.isFinite(value) && value > 0 && value <= WIDTH;
            if (!data || data.version !== 1 || !["running", "paused"].includes(data.status) || data.travel !== TRAVEL ||
                !integer(data.score) || !integer(data.streak) || data.streak > data.score ||
                !Array.isArray(data.layers) || data.layers.length !== Math.min(MAX_LAYERS, data.score + 1)) return null;
            for (let i = 0; i < data.layers.length; i += 1) {
                const layer = data.layers[i];
                if (!layer || !coordinate(layer.x) || !validWidth(layer.width) || !integer(layer.level) ||
                    layer.level !== data.score - data.layers.length + 1 + i) return null;
            }
            const top = last(data);
            const moving = data.moving;
            if (!moving || !coordinate(moving.x) || moving.width !== top.width ||
                ![-1, 1].includes(moving.direction) || Math.abs(moving.x - top.x) > TRAVEL + 1e-7) return null;
            return { status: "paused", score: data.score, streak: data.streak, travel: TRAVEL,
                layers: data.layers.map(({ x, width, level }) => ({ x, width, level })),
                moving: { x: moving.x, width: moving.width, direction: moving.direction } };
        } catch (_) { return null; }
    }
    return Object.freeze({ createGame, start, pause, resume, advance, drop, serialize, restore, speedFor });
});
