'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Game, WIDTH, HEIGHT, MAX_BALLS, MAX_DROPS } = require('../core.js');

function field() {
    const game = new Game();
    game.launch();
    game.bricks = [{ x: 8, y: 8, w: 20, h: 12, active: true, drop: null }];
    for (const ball of game.balls) ball.active = false;
    return game;
}
function ballAt(game, index, values = {}) {
    Object.assign(game.balls[index], { x: 240, y: 400, vx: 30, vy: -300, r: 6, active: true }, values);
    return game.balls[index];
}
function safeTicks(game, count) {
    for (let i = 0; i < count; i++) {
        ballAt(game, 0);
        game.step(0.05);
    }
}
function digest(game) {
    return JSON.stringify({ status: game.status, time: game.time, score: game.score,
        lives: game.lives, balls: game.balls, effects: game.effects });
}

test('新局有三条生命、固定大小对象池与可用砖块', () => {
    const game = new Game();
    assert.equal(WIDTH, 480);
    assert.equal(HEIGHT, 640);
    assert.equal(MAX_BALLS, 3);
    assert.equal(MAX_DROPS, 5);
    assert.equal(game.status, 'ready');
    assert.equal(game.lives, 3);
    assert.equal(game.score, 0);
    assert.equal(game.level, 0);
    assert.equal(game.balls.length, MAX_BALLS);
    assert.equal(game.drops.length, MAX_DROPS);
    assert.ok(game.bricks.some(brick => brick.active));
});

test('待发球状态不会推进模拟', () => {
    const game = new Game();
    const before = digest(game);
    game.step(0.05);
    assert.equal(digest(game), before);
    game.launch();
    assert.equal(game.status, 'playing');
    game.step(0.01);
    assert.ok(game.time > 0);
});

test('挡板移动受左右边界约束，宽板也不会越界', () => {
    const game = new Game();
    game.movePaddle(-999);
    assert.ok(game.paddle.x >= game.paddle.w / 2);
    game.movePaddle(999);
    assert.ok(game.paddle.x <= WIDTH - game.paddle.w / 2);
    game.applyPower('wide');
    game.movePaddle(999);
    assert.ok(game.paddle.x <= WIDTH - game.paddle.w / 2);
});

test('高速向上运动仍击中薄砖，不穿透', () => {
    const game = field();
    game.bricks.push({ x: 200, y: 200, w: 80, h: 12, active: true, drop: null });
    const ball = ballAt(game, 0, { y: 400, vx: 0, vy: -6000 });
    game.step(0.05);
    assert.equal(game.bricks[1].active, false);
    assert.equal(game.score, 10);
    assert.ok(ball.vy > 0);
});

test('高速向下运动仍击中挡板，不穿透', () => {
    const game = field();
    const ball = ballAt(game, 0, { y: 450, vx: 0, vy: 6000 });
    game.step(0.03);
    assert.ok(ball.vy < 0);
    assert.equal(game.lives, 3);
    assert.equal(game.status, 'playing');
});

test('同一帧的多颗球不会重复计算同一砖分数', () => {
    const game = field();
    game.bricks.push({ x: 200, y: 200, w: 80, h: 20, active: true, drop: null });
    ballAt(game, 0, { y: 250, vx: 0, vy: -1000 });
    ballAt(game, 1, { y: 250, vx: 0, vy: -1000 });
    game.step(0.05);
    assert.equal(game.score, 10);
    assert.equal(game.bricks[1].active, false);
});

test('擦近砖块但没有接触时不应计分', () => {
    const game = field();
    game.bricks.push({ x: 200, y: 200, w: 80, h: 20, active: true, drop: null });
    ballAt(game, 0, { x: 190, y: 250, vx: 0, vy: -1000 });
    game.step(0.05);
    assert.equal(game.score, 0);
    assert.equal(game.bricks[1].active, true);
});

test('挡板左侧击球向左反弹，右侧击球向右反弹', () => {
    for (const sign of [-1, 1]) {
        const game = field();
        const ball = ballAt(game, 0, { x: game.paddle.x + sign * 30,
            y: game.paddle.y - 25, vx: 0, vy: 500 });
        game.step(0.05);
        assert.ok(ball.vy < 0);
        assert.ok(ball.vx * sign > 0);
        assert.ok(Math.abs(ball.vy) / Math.hypot(ball.vx, ball.vy) >= 0.3 - 1e-9);
    }
});

test('近乎水平的球被纠正为具有有效纵向运动', () => {
    const game = field();
    const ball = ballAt(game, 0, { vx: 310, vy: 0 });
    game.step(0.05);
    assert.ok(Math.abs(ball.vy) / Math.hypot(ball.vx, ball.vy) >= 0.3 - 1e-9);
});

test('剩余其他球时，单颗球掉落不扣生命', () => {
    const game = field();
    ballAt(game, 0, { y: HEIGHT + 20, vy: 300 });
    ballAt(game, 1);
    game.step(0.01);
    assert.equal(game.lives, 3);
    assert.equal(game.status, 'playing');
    assert.equal(game.balls[0].active, false);
    assert.equal(game.balls[1].active, true);
});

test('三颗球同帧全部掉落仅扣一命，并清理效果与道具', () => {
    const game = field();
    game.applyPower('wide');
    game.applyPower('slow');
    Object.assign(game.drops[0], { active: true, x: 10, y: 100, kind: 'wide' });
    for (let i = 0; i < MAX_BALLS; i++) ballAt(game, i, { y: HEIGHT + 20, vy: 300 });
    game.step(0.01);
    assert.equal(game.lives, 2);
    assert.equal(game.status, 'ready');
    assert.equal(game.paddle.w, 84);
    assert.equal(game.effects.wide, 0);
    assert.equal(game.effects.slow, 0);
    assert.equal(game.drops.filter(drop => drop.active).length, 0);
});

test('生命耗尽进入失败，后续帧不会继续推进', () => {
    const game = field();
    game.lives = 1;
    ballAt(game, 0, { y: HEIGHT + 20, vy: 300 });
    game.step(0.01);
    assert.equal(game.status, 'lost');
    assert.equal(game.lives, 0);
    const before = digest(game);
    game.step(0.05);
    assert.equal(digest(game), before);
});

test('多球重复拾取始终不超过三颗球', () => {
    const game = field();
    ballAt(game, 0);
    for (let i = 0; i < 100; i++) game.applyPower('multi');
    assert.equal(game.balls.filter(ball => ball.active).length, MAX_BALLS);
    assert.equal(game.balls.length, MAX_BALLS);
    assert.equal(game.drops.length, MAX_DROPS);
    for (const ball of game.balls) assert.ok(Number.isFinite(ball.vx) && Number.isFinite(ball.vy));
});

test('加宽与慢速重复拾取刷新时长，不会叠加无限持续', () => {
    const game = field();
    ballAt(game, 0);
    game.applyPower('wide');
    game.applyPower('slow');
    safeTicks(game, 20);
    assert.ok(game.effects.wide < 10);
    assert.ok(game.effects.slow < 8);
    game.applyPower('wide');
    game.applyPower('slow');
    assert.equal(game.effects.wide, 10);
    assert.equal(game.effects.slow, 8);
    assert.ok(game.paddle.w > 84);
    safeTicks(game, 201);
    assert.equal(game.effects.wide, 0);
    assert.equal(game.effects.slow, 0);
    assert.equal(game.paddle.w, 84);
});

test('慢速仅缩放运动距离，不破坏原速度或叠加减速', () => {
    const normal = field();
    const slow = field();
    const normalBall = ballAt(normal, 0, { x: 240, y: 400, vx: 100, vy: -300 });
    const slowBall = ballAt(slow, 0, { x: 240, y: 400, vx: 100, vy: -300 });
    slow.applyPower('slow');
    slow.applyPower('slow');
    normal.step(0.02);
    slow.step(0.02);
    assert.ok(Math.abs((400 - slowBall.y) / (400 - normalBall.y) - 0.65) < 1e-9);
    assert.equal(slowBall.vx, normalBall.vx);
    assert.equal(slowBall.vy, normalBall.vy);
});

test('暂停冻结球、游戏时间及效果，恢复回到此前状态', () => {
    const game = field();
    ballAt(game, 0);
    game.applyPower('wide');
    game.applyPower('slow');
    game.pause();
    assert.equal(game.status, 'paused');
    const before = digest(game);
    for (let i = 0; i < 20; i++) game.step(0.05);
    assert.equal(digest(game), before);
    game.resume();
    assert.equal(game.status, 'playing');
    game.step(0.02);
    assert.ok(game.time > 0);
    assert.ok(game.effects.wide < 10);
});

test('暂停待发球界面后恢复仍需手动发球', () => {
    const game = new Game();
    game.pause();
    assert.equal(game.status, 'paused');
    game.resume();
    assert.equal(game.status, 'ready');
});

test('清关一次奖励100分，按顺序进入四关后获胜', () => {
    const game = new Game();
    for (let level = 0; level < 4; level++) {
        assert.equal(game.level, level);
        assert.equal(game.status, 'ready');
        game.launch();
        game.bricks = [{ x: 200, y: 150, w: 80, h: 20, active: true, drop: null }];
        for (const ball of game.balls) ball.active = false;
        ballAt(game, 0, { y: 200, vx: 0, vy: -1000 });
        game.applyPower('wide');
        game.step(0.05);
        assert.equal(game.score, (level + 1) * 110);
        assert.equal(game.status, level === 3 ? 'won' : 'level-cleared');
        assert.equal(game.effects.wide, 0);
        assert.equal(game.drops.filter(drop => drop.active).length, 0);
        const score = game.score;
        game.step(0.05);
        assert.equal(game.score, score);
        if (level < 3) game.nextLevel();
    }
    game.nextLevel();
    assert.equal(game.status, 'won');
    assert.equal(game.level, 3);
});

test('反复重开完整复位，不增大对象池', () => {
    const game = field();
    for (let i = 0; i < 50; i++) {
        game.score = 999;
        game.lives = 1;
        game.level = 2;
        game.applyPower('wide');
        game.applyPower('slow');
        game.applyPower('multi');
        game.restart();
        assert.equal(game.score, 0);
        assert.equal(game.lives, 3);
        assert.equal(game.level, 0);
        assert.equal(game.status, 'ready');
        assert.equal(game.time, 0);
        assert.equal(game.effects.wide, 0);
        assert.equal(game.effects.slow, 0);
        assert.equal(game.paddle.w, 84);
        assert.equal(game.balls.length, MAX_BALLS);
        assert.equal(game.drops.length, MAX_DROPS);
    }
});

test('非法或非正帧时长不会污染状态，长帧被截断到50毫秒', () => {
    const game = field();
    ballAt(game, 0);
    const before = digest(game);
    for (const dt of [NaN, Infinity, -Infinity, -0.1, 0, undefined, '0.02']) game.step(dt);
    assert.equal(digest(game), before);
    game.step(10);
    assert.ok(Math.abs(game.time - 0.05) < 1e-9);
    assert.ok(Number.isFinite(game.balls[0].x) && Number.isFinite(game.balls[0].y));
});

test('球碰到挡板的真实圆角时也应反弹，不会漏接', () => {
    for (const sign of [-1, 1]) {
        const game = field();
        const ball = ballAt(game, 0, { x: 240 + sign * 47, y: 570, vx: 0, vy: 310 });
        for (let i = 0; i < 10; i++) game.step(1 / 120);
        assert.ok(ball.vy < 0, '圆角接触后应向上弹起');
        assert.equal(game.lives, 3);
    }
});

test('球从挡板圆角之外经过时不凭空接住', () => {
    const game = field();
    const ball = ballAt(game, 0, { x: 289, y: 570, vx: 0, vy: 310 });
    for (let i = 0; i < 10; i++) game.step(1 / 120);
    assert.ok(ball.vy > 0);
});
