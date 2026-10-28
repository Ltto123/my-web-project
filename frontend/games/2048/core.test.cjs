"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
    moveBoard, createGame, moveGame, undoGame, continueGame, serializeGame, parseGame,
} = require("./core.js");

const emptyBoard = () => Array.from({ length: 4 }, () => [0, 0, 0, 0]);
const rowBoard = (row) => [row, [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
const snapshot = (board, overrides = {}) => ({
    board, score: 0, won: false, continued: false, over: false, ...overrides,
});
const game = (board, overrides = {}) => ({ ...snapshot(board), undo: null, ...overrides });
const save = (state, undo = null) => JSON.stringify({ version: 1, state, undo });
const sum = (board) => board.flat().reduce((total, value) => total + value, 0);
const occupied = (board) => board.flat().filter(Boolean).length;
const deadBoard = () => [
    [2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2],
];

test("四个相同块在一个回合内只能两两合并", () => {
    const result = moveBoard(rowBoard([2, 2, 2, 2]), "left");
    assert.deepEqual(result.board[0], [4, 4, 0, 0]);
    assert.equal(result.gain, 8);
    assert.equal(result.changed, true);
    assert.deepEqual(result.merged, [0, 1]);
});

test("新合成的块不能在同一回合再次合并", () => {
    assert.deepEqual(moveBoard(rowBoard([2, 2, 4, 0]), "left").board[0], [4, 4, 0, 0]);
    assert.deepEqual(moveBoard(rowBoard([4, 2, 2, 0]), "left").board[0], [4, 4, 0, 0]);
    assert.deepEqual(moveBoard(rowBoard([2, 2, 2, 0]), "right").board[0], [0, 0, 2, 4]);
});

test("合并前压缩空隙，按移动方向优先合并", () => {
    assert.deepEqual(moveBoard(rowBoard([2, 0, 2, 2]), "left").board[0], [4, 2, 0, 0]);
    assert.deepEqual(moveBoard(rowBoard([2, 0, 2, 2]), "right").board[0], [0, 0, 2, 4]);
});

test("上下移动独立处理每一列", () => {
    const board = [[2, 4, 0, 8], [2, 0, 0, 8], [2, 4, 0, 0], [2, 4, 0, 8]];
    const up = moveBoard(board, "up");
    assert.deepEqual(up.board, [[4, 8, 0, 16], [4, 4, 0, 8], [0, 0, 0, 0], [0, 0, 0, 0]]);
    assert.equal(up.gain, 32);
    assert.deepEqual([...up.merged].sort((a, b) => a - b), [0, 1, 3, 4]);
    const down = moveBoard(board, "down");
    assert.deepEqual(down.board, [[0, 0, 0, 0], [0, 0, 0, 0], [4, 4, 0, 8], [4, 8, 0, 16]]);
    assert.equal(down.gain, 32);
    assert.deepEqual([...down.merged].sort((a, b) => a - b), [8, 12, 13, 15]);
});

test("棋盘变换不修改输入且保持数字总和", () => {
    const board = [[2, 2, 4, 4], [0, 2, 0, 2], [8, 0, 8, 16], [0, 0, 0, 0]];
    const before = structuredClone(board);
    for (const direction of ["left", "right", "up", "down"]) {
        const result = moveBoard(board, direction);
        assert.equal(sum(result.board), sum(board));
        assert.deepEqual(board, before);
    }
});

test("空棋盘和已靠边棋盘的移动不产生变化", () => {
    assert.equal(moveBoard(emptyBoard(), "up").changed, false);
    const result = moveBoard(rowBoard([2, 4, 8, 16]), "left");
    assert.equal(result.changed, false);
    assert.equal(result.gain, 0);
    assert.deepEqual(result.merged, []);
});

test("新游戏只产生两个块，随机值支持2和4", () => {
    let calls = 0;
    const values = [0, 0, 0, 0.95];
    const state = createGame(() => values[calls++]);
    assert.equal(calls, 4);
    assert.equal(occupied(state.board), 2);
    assert.deepEqual(state.board.flat().filter(Boolean).sort(), [2, 4]);
    assert.equal(state.score, 0);
    assert.equal(state.undo, null);
    assert.equal(state.won, false);
    assert.equal(state.over, false);
});

test("无效移动不生成块、不消耗随机数、不覆盖撤销状态", () => {
    const undo = snapshot(rowBoard([0, 2, 4, 0]), { score: 4 });
    const state = game(rowBoard([2, 4, 8, 16]), { undo, score: 8 });
    const result = moveGame(state, "left", () => assert.fail("无效移动调用了随机数"));
    assert.equal(result.changed, false);
    assert.equal(result.state, state);
    assert.equal(result.state.undo, undo);
});

test("有效移动恰好生成一块，计分来自合并且保留移动前快照", () => {
    const state = game(rowBoard([2, 2, 4, 0]), { score: 12 });
    const before = structuredClone(state);
    let calls = 0;
    const result = moveGame(state, "left", () => { calls += 1; return 0; });
    assert.equal(result.changed, true);
    assert.equal(calls, 2);
    assert.equal(result.gain, 4);
    assert.equal(result.state.score, 16);
    assert.equal(occupied(result.state.board), 3);
    assert.equal(sum(result.state.board), sum(state.board) + 2);
    assert.deepEqual(result.state.undo, snapshot(before.board, { score: 12 }));
    assert.deepEqual(state, before);
});

test("仅位移也生成新块，但不加分", () => {
    const result = moveGame(game(rowBoard([0, 2, 4, 0]), { score: 20 }), "left", () => 0.99);
    assert.equal(result.changed, true);
    assert.equal(result.gain, 0);
    assert.equal(result.state.score, 20);
    assert.equal(occupied(result.state.board), 3);
    assert.equal(sum(result.state.board), 10);
});

test("达到2048后暂停移动，继续游戏后可继续合并", () => {
    const state = game(rowBoard([1024, 1024, 0, 0]));
    const won = moveGame(state, "left", () => 0).state;
    assert.equal(won.won, true);
    assert.equal(won.continued, false);
    assert.equal(won.score, 2048);
    const blocked = moveGame(won, "right", () => assert.fail("胜利提示期间仍生成新块"));
    assert.equal(blocked.changed, false);
    assert.equal(blocked.state, won);
    const continued = continueGame(won);
    assert.equal(continued.continued, true);
    assert.deepEqual(continued.undo, won.undo);
    assert.equal(moveGame(continued, "right", () => 0).changed, true);
});

test("未获胜时继续操作不会提前开启继续模式", () => {
    const state = game(rowBoard([2, 4, 0, 0]));
    const result = continueGame(state);
    assert.equal(result.continued, false);
    assert.deepEqual(result.board, state.board);
});

test("满盘无相邻相同数字时失败，满盘仍可合并时不失败", () => {
    const dead = parseGame(save(snapshot(deadBoard())));
    assert.ok(dead);
    assert.equal(dead.over, true);
    const blocked = moveGame(dead, "left", () => assert.fail("失败后仍生成新块"));
    assert.equal(blocked.changed, false);
    const mergeable = deadBoard();
    mergeable[0][0] = 4;
    const live = parseGame(save(snapshot(mergeable, { over: true })));
    assert.equal(live.over, false);
    assert.equal(moveGame(live, "left", () => 0).changed, true);
});

test("生成新块后立即识别失败", () => {
    const board = [[0, 4, 8, 16], [2, 4, 8, 16], [4, 8, 16, 32], [8, 16, 32, 64]];
    const result = moveGame(game(board), "left", () => 0);
    assert.equal(result.changed, true);
    assert.equal(occupied(result.state.board), 16);
    assert.equal(result.state.over, true);
    const restored = undoGame(result.state);
    assert.equal(restored.over, false);
    assert.deepEqual(restored.board, board);
});

test("撤销还原生成前棋盘、分数和胜利状态，且只能撤销一次", () => {
    const state = game(rowBoard([1024, 1024, 0, 0]), { score: 100 });
    const moved = moveGame(state, "left", () => 0).state;
    const restored = undoGame(moved);
    assert.deepEqual(restored, state);
    assert.equal(restored.undo, null);
    assert.deepEqual(undoGame(restored), restored);
});

test("每次有效移动只保留最近一步，不建立无限撤销链", () => {
    const first = moveGame(game(rowBoard([2, 2, 0, 0])), "left", () => 0).state;
    const second = moveGame(first, "right", () => 0).state;
    assert.equal(Object.hasOwn(second.undo, "undo"), false);
    assert.deepEqual(undoGame(second).board, first.board);
    assert.equal(undoGame(second).score, first.score);
});

test("序列化与解析保留残局和单步撤销", () => {
    const state = moveGame(game(rowBoard([2, 2, 4, 0]), { score: 12 }), "left", () => 0).state;
    const raw = serializeGame(state);
    assert.equal(typeof raw, "string");
    assert.ok(raw.length <= 8192);
    assert.deepEqual(parseGame(raw), state);
    assert.deepEqual(undoGame(parseGame(raw)), game(rowBoard([2, 2, 4, 0]), { score: 12 }));
});

test("恢复存档时从棋盘重新判断胜利与失败", () => {
    const won = parseGame(save(snapshot(rowBoard([2048, 2, 0, 0]), { won: false })));
    assert.equal(won.won, true);
    assert.equal(won.over, false);
    const ordinary = parseGame(save(snapshot(rowBoard([2, 4, 0, 0]), { won: true, over: true })));
    assert.equal(ordinary.won, false);
    assert.equal(ordinary.over, false);
});

test("继续游戏状态在保存恢复后保留", () => {
    const state = game(rowBoard([2048, 2, 0, 0]), { won: true, continued: true, score: 2048 });
    assert.deepEqual(parseGame(serializeGame(state)), state);
});

test("拒绝损坏JSON、错误版本、超长和错误顶层类型", () => {
    for (const raw of [null, undefined, 3, {}, "", "{", "null", "[]", "true", "x".repeat(8193), JSON.stringify({ version: 2, state: snapshot(rowBoard([2, 0, 0, 0])), undo: null })]) {
        assert.equal(parseGame(raw), null, `应拒绝 ${String(raw).slice(0, 80)}`);
    }
});

test("拒绝非4×4存档与全空棋盘", () => {
    const wrongBoards = [[], emptyBoard().slice(0, 3), [...emptyBoard(), [0, 0, 0, 0]], [[2, 0, 0], ...emptyBoard().slice(1)], [[2, 0, 0, 0, 0], ...emptyBoard().slice(1)], emptyBoard(), "2222"];
    for (const board of wrongBoards) assert.equal(parseGame(save(snapshot(board))), null);
});

test("拒绝负数、非二次幂、浮点数、字符串及超限块", () => {
    for (const value of [-2, 1, 3, 2.5, "2", null, true, 2 ** 31]) {
        assert.equal(parseGame(save(snapshot(rowBoard([value, 2, 0, 0])))), null, `应拒绝数字 ${String(value)}`);
    }
    assert.ok(parseGame(save(snapshot(rowBoard([2 ** 30, 2, 0, 0])))));
});

test("拒绝非法分数和非法继续状态", () => {
    for (const score of [-1, 1.5, "0", null, 1e12 + 1, Number.MAX_SAFE_INTEGER]) {
        assert.equal(parseGame(save(snapshot(rowBoard([2, 0, 0, 0]), { score }))), null);
    }
    for (const continued of [0, 1, "false", null]) {
        assert.equal(parseGame(save(snapshot(rowBoard([2, 0, 0, 0]), { continued }))), null);
    }
});

test("拒绝损坏撤销快照和嵌套撤销链", () => {
    const current = snapshot(rowBoard([4, 2, 0, 0]), { score: 4 });
    assert.equal(parseGame(save(current, snapshot([[2, 2, 0, 0]]))), null);
    assert.equal(parseGame(save(current, { ...snapshot(rowBoard([2, 2, 0, 0])), undo: snapshot(rowBoard([2, 0, 0, 0])) })), null);
    assert.equal(parseGame(save({ ...current, undo: snapshot(rowBoard([2, 2, 0, 0])) })), null);
});

test("人为构造的极限存档不会通过移动写出不可恢复的数字", () => {
    const extremes = [
        game(rowBoard([2, 2, 0, 0]), { score: 1e12 }),
        game(rowBoard([2 ** 30, 2 ** 30, 0, 0]), { won: true, continued: true }),
    ];
    for (const state of extremes) {
        const result = moveGame(state, "left", () => assert.fail("超过数字上限时不应生成块"));
        assert.equal(result.changed, false);
        assert.equal(result.reason, "limit");
        assert.deepEqual(parseGame(serializeGame(result.state)), state);
    }
});
