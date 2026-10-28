"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { SnakeGame, SPEEDS } = require("../core.js");

function fixture(overrides = {}) {
  return {
    v: 1,
    size: 4,
    mode: "classic",
    speed: "normal",
    body: [6, 5, 4],
    direction: "right",
    queue: [],
    food: 15,
    score: 0,
    status: "paused",
    ...overrides,
  };
}

function restored(overrides = {}) {
  const game = SnakeGame.restore(fixture(overrides), { size: 4, random: () => 0 });
  assert.ok(game, "合法残局必须可恢复");
  game.start();
  return game;
}

test("三档速度有固定且递增的移动频率", () => {
  assert.deepEqual(SPEEDS, { slow: 180, normal: 120, fast: 80 });
});

test("初始状态为三个互不重叠格、朝右、尚未开始", () => {
  const game = new SnakeGame({ size: 20, mode: "classic", speed: "normal", random: () => 0 });
  assert.equal(game.status, "ready");
  assert.equal(game.body.length, 3);
  assert.equal(new Set(game.body).size, 3);
  assert.equal(game.direction, "right");
  assert.equal(game.score, 0);
  assert.equal(game.queue.length, 0);
  assert.ok(!game.body.includes(game.food));
});

test("未开始与暂停时 step 不移动，也不积累方向输入", () => {
  const game = new SnakeGame({ size: 20, random: () => 0 });
  const body = [...game.body];
  assert.equal(game.step(), "idle");
  assert.equal(game.turn("up"), false);
  assert.deepEqual(game.body, body);
  game.start();
  game.turn("up");
  game.pause();
  assert.equal(game.status, "paused");
  assert.deepEqual(game.queue, []);
  assert.equal(game.step(), "idle");
  assert.equal(game.turn("down"), false);
  assert.deepEqual(game.body, body);
  game.start();
  assert.equal(game.status, "running");
  assert.equal(game.step(), "move");
  assert.equal(game.body[0], body[0] + 1);
});

test("180 度反转、重复方向和未知输入不会进入转向队列", () => {
  const game = restored();
  assert.equal(game.turn("left"), false);
  assert.equal(game.turn("right"), false);
  assert.equal(game.turn("diagonal"), false);
  assert.equal(game.turn(null), false);
  assert.deepEqual(game.queue, []);
  assert.equal(game.turn("up"), true);
  assert.equal(game.turn("down"), false);
  assert.equal(game.turn("up"), false);
  assert.deepEqual(game.queue, ["up"]);
});

test("同 tick 的右→上→左逐步执行，不在一格内直接反转", () => {
  const game = restored();
  assert.equal(game.turn("up"), true);
  assert.equal(game.turn("left"), true);
  assert.equal(game.turn("down"), false, "队列最多保留两次转向");
  assert.equal(game.step(), "move");
  assert.equal(game.body[0], 2);
  assert.equal(game.direction, "up");
  assert.deepEqual(game.queue, ["left"]);
  assert.equal(game.step(), "move");
  assert.equal(game.body[0], 1);
  assert.equal(game.direction, "left");
  assert.equal(game.status, "running");
});

test("经典模式撞墙失败且失败后无法继续移动或重新 start", () => {
  const game = restored({ body: [0, 1, 2], direction: "left" });
  const before = [...game.body];
  assert.equal(game.step(), "lost");
  assert.equal(game.reason, "wall");
  assert.equal(game.status, "lost");
  assert.deepEqual(game.body, before);
  assert.equal(game.step(), "idle");
  game.start();
  assert.equal(game.status, "lost");
});

test("穿墙模式左右边界连接", () => {
  const game = restored({ mode: "wrap", body: [0, 1, 2], direction: "left" });
  assert.equal(game.step(), "move");
  assert.equal(game.body[0], 3);
  assert.equal(game.status, "running");
});

test("穿墙模式上下边界连接", () => {
  const game = restored({ mode: "wrap", body: [1, 5, 9], direction: "up" });
  assert.equal(game.step(), "move");
  assert.equal(game.body[0], 13);
});

test("可进入本 tick 即将移走的尾巴格", () => {
  const game = restored({ body: [5, 4, 0, 1], score: 1 });
  game.turn("up");
  assert.equal(game.step(), "move");
  assert.deepEqual(game.body, [1, 5, 4, 0]);
  assert.equal(game.score, 1);
  assert.equal(game.status, "running");
});

test("撞到非尾部蛇身失败", () => {
  const game = restored({ body: [5, 4, 0, 1, 2, 6, 10], score: 4 });
  assert.equal(game.step(), "lost");
  assert.equal(game.reason, "self");
  assert.equal(game.status, "lost");
});

test("吃食物保留原尾巴、加一分，新食物不在蛇身", () => {
  const game = restored({ food: 7 });
  assert.equal(game.step(), "eat");
  assert.deepEqual(game.body, [7, 6, 5, 4]);
  assert.equal(game.score, 1);
  assert.ok(Number.isInteger(game.food));
  assert.ok(game.food >= 0 && game.food < 16);
  assert.ok(!game.body.includes(game.food));
});

test("食物生成可覆盖空格端点且不落在蛇身", () => {
  for (const random of [0, 0.0001, 0.25, 0.5, 0.75, 0.999999]) {
    const game = new SnakeGame({ size: 20, random: () => random });
    assert.ok(Number.isInteger(game.food));
    assert.ok(game.food >= 0 && game.food < 400);
    assert.ok(!game.body.includes(game.food));
  }
});

test("仅一个空格时吃下最后食物立即满盘胜利", () => {
  const game = restored({
    body: [1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12],
    direction: "left",
    food: 0,
    score: 12,
  });
  assert.equal(game.step(), "won");
  assert.equal(game.status, "won");
  assert.equal(game.body.length, 16);
  assert.equal(new Set(game.body).size, 16);
  assert.equal(game.score, 13);
  assert.equal(game.food, null);
  assert.equal(game.step(), "idle");
  game.start();
  assert.equal(game.status, "won");
});

test("运行中存档往返恢复为暂停且蛇身与分数保持一致", () => {
  const game = restored({ food: 7, mode: "wrap", speed: "fast" });
  game.step();
  const data = JSON.parse(JSON.stringify(game.snapshot()));
  const copy = SnakeGame.restore(data, { size: 4, random: () => 0.5 });
  assert.ok(copy);
  assert.equal(copy.status, "paused");
  assert.equal(copy.mode, "wrap");
  assert.equal(copy.speed, "fast");
  assert.deepEqual(copy.body, game.body);
  assert.equal(copy.score, game.score);
  assert.equal(copy.food, game.food);
  assert.equal(copy.step(), "idle");
});

test("穿墙接缝的合法蛇身可恢复", () => {
  const game = restored({ mode: "wrap", body: [0, 3, 2] });
  assert.equal(game.body[0], 0);
  assert.equal(game.step(), "move");
  assert.equal(game.body[0], 1);
});

test("恢复清空过期转向队列，继续后沿实际头方向前进", () => {
  const data = fixture({ status: "running", queue: ["up", "left"] });
  const game = SnakeGame.restore(data, { size: 4, random: () => 0 });
  assert.ok(game);
  assert.equal(game.status, "paused");
  assert.deepEqual(game.queue, []);
  game.start();
  assert.equal(game.step(), "move");
  assert.equal(game.body[0], 7);
  assert.equal(game.direction, "right");
});

test("实际 20×20 棋盘满盘胜利固定为 397 分且占用格全部正确", () => {
  const body = [];
  for (let y = 0; y < 20; y++) {
    for (let column = 0; column < 20; column++) {
      const x = y % 2 === 0 ? column : 19 - column;
      const cell = y * 20 + x;
      if (cell !== 0) body.push(cell);
    }
  }
  const game = SnakeGame.restore(fixture({
    size: 20, body, direction: "left", food: 0, score: 396,
  }), { size: 20, random: () => 0 });
  assert.ok(game);
  game.start();
  assert.equal(game.step(), "won");
  assert.equal(game.body.length, 400);
  assert.equal(game.score, 397);
  assert.equal(game.food, null);
  assert.ok(game.occupied.every(value => value === 1));
});

test("snapshot 与恢复不能共享调用方的蛇身数组", () => {
  const game = restored();
  const data = game.snapshot();
  data.body[0] = 15;
  assert.equal(game.body[0], 6);
  const input = fixture();
  const copy = SnakeGame.restore(input, { size: 4 });
  input.body[0] = 15;
  assert.equal(copy.body[0], 6);
});

const invalidSnapshots = [
  ["空值", null],
  ["数组", []],
  ["字符串", "{}"],
  ["未知版本", fixture({ v: 2 })],
  ["不符棋盘尺寸", fixture({ size: 20 })],
  ["未知模式", fixture({ mode: "other" })],
  ["未知速度", fixture({ speed: "turbo" })],
  ["未知状态", fixture({ status: "unknown" })],
  ["未知方向", fixture({ direction: "north" })],
  ["重复蛇身", fixture({ body: [6, 5, 5] })],
  ["负坐标", fixture({ body: [6, 5, -1] })],
  ["越界坐标", fixture({ body: [6, 5, 16] })],
  ["小数坐标", fixture({ body: [6, 5, 4.5] })],
  ["断开的蛇身", fixture({ body: [6, 5, 0] })],
  ["经典模式不应跨墙连身", fixture({ body: [0, 3, 2] })],
  ["错误头方向", fixture({ direction: "left" })],
  ["食物落在蛇身", fixture({ food: 5 })],
  ["负食物坐标", fixture({ food: -1 })],
  ["越界食物坐标", fixture({ food: 16 })],
  ["非满盘缺少食物", fixture({ food: null })],
  ["多余分数", fixture({ score: 1000 })],
  ["负分数", fixture({ score: -1 })],
  ["蛇身太短", fixture({ body: [6, 5] })],
  ["蛇身大于棋盘", fixture({ body: Array(100000).fill(0) })],
  ["队列超过上限", fixture({ queue: ["up", "left", "down"] })],
  ["队列反转", fixture({ queue: ["left"] })],
  ["队列第二步反转", fixture({ queue: ["up", "down"] })],
  ["队列无效方向", fixture({ queue: ["north"] })],
];

for (const [name, data] of invalidSnapshots) {
  test(`损坏存档被安全拒绝：${name}`, () => {
    assert.equal(SnakeGame.restore(data, { size: 4 }), null);
  });
}
