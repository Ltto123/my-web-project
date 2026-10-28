'use strict';
// 本地 Node 检查：只测纯物理核心，不包含浏览器绘制、网络或服务器负载。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { performance } = require('node:perf_hooks');
const { gzipSync } = require('node:zlib');
const { createHash } = require('node:crypto');
const { Game, MAX_BALLS, MAX_DROPS } = require('../core.js');

const gameDirectory = path.resolve(__dirname, '..');
const frontendDirectory = path.resolve(gameDirectory, '../..');
const ownNames = ['index.html', 'game.css', 'core.js', 'storage.js', 'game.js'];
const sharedNames = ['arcade.css', 'arcade.js', 'favicon.svg'];

function resource(directory, name) {
    const contents = fs.readFileSync(path.join(directory, name));
    return {
        file: path.relative(frontendDirectory, path.join(directory, name)).replaceAll('\\', '/'),
        bytes: contents.length,
        gzipBytes: gzipSync(contents, { level: 9 }).length,
        sha256: createHash('sha256').update(contents).digest('hex')
    };
}
function resourceGroup(files) {
    return {
        files,
        totalBytes: files.reduce((total, file) => total + file.bytes, 0),
        totalGzipBytes: files.reduce((total, file) => total + file.gzipBytes, 0)
    };
}

const own = resourceGroup(ownNames.map(name => resource(gameDirectory, name)));
const shared = resourceGroup(sharedNames.map(name => resource(frontendDirectory, name)));
const sourcePaths = ownNames.map(name => path.join(gameDirectory, name))
    .concat(['arcade.js', 'arcade.css'].map(name => path.join(frontendDirectory, name)));
const disallowed = /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|setInterval)\s*\(/;
for (const filename of sourcePaths) {
    const source = fs.readFileSync(filename, 'utf8');
    assert.ok(!disallowed.test(source), '不应包含网络调用或定时轮询：' + filename);
    if (filename.endsWith('.html') || filename.endsWith('.css')) {
        assert.ok(!/(?:src|href)\s*=\s*["']https?:|@import\s|url\(\s*["']?https?:/i.test(source),
            '不应加载外部资源：' + filename);
    }
}

const levelSizes = [];
for (let level = 0; level < 4; level++) {
    const game = new Game();
    game.level = level; game.loadLevel();
    levelSizes.push(game.bricks.length);
}
assert.deepEqual(levelSizes, [24, 28, 32, 32]);
assert.equal(MAX_BALLS, 3);
assert.equal(MAX_DROPS, 5);

const POOL_SIZE = 2048, SAMPLE_COUNT = 64, WARMUP_COUNT = 8;
const DT = 1 / 120, SPEED = 385;
const fixture = Array.from({ length: POOL_SIZE }, () => {
    const game = new Game();
    game.level = 2; game.loadLevel(); game.launch();
    return game;
});
const initialBallPool = fixture[0].balls;
const initialDropPool = fixture[0].drops;
const initialBrickPool = fixture[0].bricks;
const originalBalls = initialBallPool.slice();
const originalDrops = initialDropPool.slice();
const originalBricks = initialBrickPool.slice();
const ballColumns = [1, 3, 6];
const vx = SPEED * 0.25, vy = -Math.sqrt(SPEED * SPEED - vx * vx);

// 每批计时前复位：每一步均有 32 活砖、3 活球、5 掉落道具；三球各撞一块砖。
// 复位、断言与文件 I/O 均在计时段之外，避免失败/过关后的空 step 污染数据。
function prepareFixture() {
    for (const game of fixture) {
        assert.equal(game.status, 'playing');
        game.score = 0;
        game.effects.wide = 0; game.effects.slow = 0;
        for (const brick of game.bricks) brick.active = true;
        for (let i = 0; i < MAX_BALLS; i++) {
            const ball = game.balls[i];
            ball.x = 22 + ballColumns[i] * 55 + 25.5;
            ball.y = 195;
            ball.vx = i === 1 ? -vx : vx;
            ball.vy = vy;
            ball.active = true;
        }
        for (let i = 0; i < MAX_DROPS; i++) {
            const drop = game.drops[i];
            drop.active = true; drop.x = 48 + i * 80; drop.y = 350;
        }
    }
}
function verifyFixture() {
    for (const game of fixture) {
        assert.equal(game.status, 'playing');
        assert.equal(game.score, 30);
        assert.equal(game.balls.length, MAX_BALLS);
        assert.equal(game.drops.length, MAX_DROPS);
        for (const ball of game.balls) {
            assert.equal(ball.active, true);
            assert.ok(Number.isFinite(ball.x) && Number.isFinite(ball.y) && ball.vy > 0);
            assert.ok(Math.abs(Math.hypot(ball.vx, ball.vy) - SPEED) < 0.000001);
        }
    }
}

const samples = [];
let simulatedSeconds = 0;
for (let sample = -WARMUP_COUNT; sample < SAMPLE_COUNT; sample++) {
    prepareFixture();
    const started = performance.now();
    for (const game of fixture) game.step(DT);
    const elapsed = performance.now() - started;
    verifyFixture();
    if (sample >= 0) { samples.push(elapsed); simulatedSeconds += POOL_SIZE * DT; }
}
assert.equal(fixture[0].balls, initialBallPool);
assert.equal(fixture[0].drops, initialDropPool);
assert.equal(fixture[0].bricks, initialBrickPool);
for (let i = 0; i < MAX_BALLS; i++) assert.equal(fixture[0].balls[i], originalBalls[i]);
for (let i = 0; i < MAX_DROPS; i++) assert.equal(fixture[0].drops[i], originalDrops[i]);
for (let i = 0; i < 32; i++) assert.equal(fixture[0].bricks[i], originalBricks[i]);

const sorted = samples.slice().sort((a, b) => a - b);
const totalMs = samples.reduce((sum, value) => sum + value, 0);
const measuredSteps = POOL_SIZE * SAMPLE_COUNT;
const round = value => Number(value.toFixed(6));
const report = {
    environment: { node: process.version, platform: process.platform, architecture: process.arch, cpu: os.cpus()[0]?.model || 'unavailable' },
    scope: '桌面 Node 纯物理核心合成基准；不包含 Canvas、DOM、音频、手机硬件或服务器 CPU。不得据此声称实际设备帧率。',
    resources: {
        own, shared,
        firstLoadBytesIncludingShared: own.totalBytes + shared.totalBytes,
        firstLoadGzipBytesIncludingShared: own.totalGzipBytes + shared.totalGzipBytes,
        notes: '仅实际引用的 8 份运行资源；排除测试、截图、说明。gzip 是逐文件 level 9 测量，不代表服务器已启用压缩。'
    },
    limits: {
        ballPool: MAX_BALLS, dropPool: MAX_DROPS, bricksPerLevel: levelSizes,
        maximumNormalSpeed: SPEED, fixedSimulationHz: 120,
        objectPoolIdentityUnchanged: true,
        sourceNetworkOrIntervalCallsFound: false,
        externalHtmlCssResourcesFound: false
    },
    physics: {
        activeBallsAtEveryStep: 3, activeBricksAtEveryStep: 32, activeDropsAtEveryStep: 5,
        expectedBrickHitsPerStep: 3,
        fixedStepSeconds: DT,
        warmupSteps: POOL_SIZE * WARMUP_COUNT,
        measuredSteps, sampleCount: SAMPLE_COUNT, stepsPerSample: POOL_SIZE,
        simulatedSeconds: round(simulatedSeconds),
        totalMeasuredMs: round(totalMs),
        meanMsPerStep: round(totalMs / measuredSteps),
        medianBatchMs: round((sorted[31] + sorted[32]) / 2),
        medianBatchMsPerStep: round((sorted[31] + sorted[32]) / 2 / POOL_SIZE),
        p95BatchMsPerStep: round(sorted[Math.ceil(sorted.length * 0.95) - 1] / POOL_SIZE),
        batchesMs: samples.map(round),
        notes: '每批先复位并验证固定工作量，计时仅包围 step 循环；三球每步各撞一砖。不是整局游玩或极端速度最坏情况测试。'
    }
};
fs.writeFileSync(path.join(__dirname, 'performance-results.json'), (JSON.stringify(report, null, 2) + '\n').replace(/\r?\n/g, '\r\n'));
console.log(JSON.stringify({
    ownRuntimeBytes: own.totalBytes, ownRuntimeGzipBytes: own.totalGzipBytes,
    sharedRuntimeBytes: shared.totalBytes, sharedRuntimeGzipBytes: shared.totalGzipBytes,
    firstLoadBytes: report.resources.firstLoadBytesIncludingShared,
    measuredSteps, meanMsPerStep: report.physics.meanMsPerStep,
    medianMsPerStep: report.physics.medianBatchMsPerStep,
    p95MsPerStep: report.physics.p95BatchMsPerStep,
    checks: 'all fixed-workload, finite-coordinate, normal-speed, pool-identity and source-network checks passed'
}, null, 2));
