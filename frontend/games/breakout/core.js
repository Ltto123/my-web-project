(function (root, factory) {
    'use strict';
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.BreakoutCore = api;
}(typeof globalThis === 'object' ? globalThis : this, function () {
    'use strict';
    const WIDTH = 480, HEIGHT = 640, MAX_BALLS = 3, MAX_DROPS = 5;
    const EPS = 0.0001;
    const LAYOUTS = [
        ['11111111', '11111111', '11111111'],
        ['01111110', '11111111', '11111111', '01111110'],
        ['11111111', '11111111', '11111111', '11111111'],
        ['10111101', '11100111', '11111111', '11100111', '10111101']
    ];
    const LEVEL_NAMES = ['初次回响', '穿过留白', '层层递进', '最后一束光'];
    const POWERS = ['wide', 'multi', 'slow'];
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

    class Game {
        constructor() {
            this.balls = Array.from({ length: MAX_BALLS }, () => ({ x: 0, y: 0, vx: 0, vy: 0, r: 6, active: false }));
            this.drops = Array.from({ length: MAX_DROPS }, () => ({ x: 0, y: 0, kind: 'wide', active: false }));
            this.paddle = { x: WIDTH / 2, y: 590, w: 84, h: 12 };
            this.effects = { wide: 0, slow: 0 };
            this.hit = { t: 0, nx: 0, ny: 0, kind: '', brick: null };
            this.restart();
        }

        restart() {
            this.score = 0;
            this.lives = 3;
            this.level = 0;
            this.time = 0;
            this.signals = 0;
            this.beforePause = 'ready';
            this.loadLevel();
        }

        loadLevel() {
            this.bricks = [];
            let index = 0;
            for (let row = 0; row < LAYOUTS[this.level].length; row++) {
                for (let column = 0; column < 8; column++) {
                    if (LAYOUTS[this.level][row][column] !== '1') continue;
                    this.bricks.push({ x: 22 + column * 55, y: 76 + row * 30, w: 51, h: 22,
                        active: true, row, drop: index % 4 === 1 ? POWERS[Math.floor(index / 4) % 3] : null });
                    index++;
                }
            }
            this.prepareServe();
        }

        clearEffects() {
            this.effects.wide = 0;
            this.effects.slow = 0;
            this.paddle.w = 84;
            for (const drop of this.drops) drop.active = false;
        }

        prepareServe() {
            this.clearEffects();
            this.status = 'ready';
            this.paddle.x = WIDTH / 2;
            for (const ball of this.balls) ball.active = false;
            const ball = this.balls[0];
            ball.active = true;
            ball.x = this.paddle.x;
            ball.y = this.paddle.y - ball.r - 2;
            ball.vx = 0;
            ball.vy = 0;
        }

        movePaddle(x) {
            if (!Number.isFinite(x) || (this.status !== 'ready' && this.status !== 'playing')) return;
            this.paddle.x = clamp(x, this.paddle.w / 2 + 2, WIDTH - this.paddle.w / 2 - 2);
            if (this.status === 'ready') this.balls[0].x = this.paddle.x;
        }

        launch() {
            if (this.status !== 'ready') return;
            const speed = 310 + this.level * 25;
            this.balls[0].vx = speed * 0.27;
            this.balls[0].vy = -speed * Math.sqrt(1 - 0.27 * 0.27);
            this.status = 'playing';
        }

        pause() {
            if (this.status !== 'playing' && this.status !== 'ready') return;
            this.beforePause = this.status;
            this.status = 'paused';
        }

        resume() {
            if (this.status === 'paused') this.status = this.beforePause;
        }

        nextLevel() {
            if (this.status !== 'level-cleared' || this.level >= LAYOUTS.length - 1) return;
            this.level++;
            this.loadLevel();
        }

        applyPower(kind) {
            if (this.status !== 'playing' && this.status !== 'ready') return;
            if (kind === 'wide') {
                this.effects.wide = 10;
                this.paddle.w = 126;
                this.movePaddle(this.paddle.x);
            } else if (kind === 'slow') {
                this.effects.slow = 8;
            } else if (kind === 'multi' && this.status === 'playing') {
                const source = this.balls.find(ball => ball.active);
                if (!source) return;
                let direction = 1;
                for (const ball of this.balls) {
                    if (ball.active) continue;
                    const angle = direction * 0.42;
                    ball.active = true;
                    ball.x = source.x;
                    ball.y = source.y;
                    ball.vx = source.vx * Math.cos(angle) - source.vy * Math.sin(angle);
                    ball.vy = source.vx * Math.sin(angle) + source.vy * Math.cos(angle);
                    this.preventHorizontal(ball);
                    direction = -direction;
                }
            }
        }

        preventHorizontal(ball) {
            const speed = Math.hypot(ball.vx, ball.vy);
            if (speed < 1) { ball.vx = 70; ball.vy = -300; return; }
            if (Math.abs(ball.vy) < speed * 0.3) {
                ball.vy = (ball.vy > 0 ? 1 : -1) * speed * 0.3;
                ball.vx = (ball.vx < 0 ? -1 : 1) * speed * Math.sqrt(0.91);
            }
        }

        candidate(t, nx, ny, kind, brick) {
            if (t >= -EPS && t < this.hit.t) {
                this.hit.t = Math.max(0, t);
                this.hit.nx = nx;
                this.hit.ny = ny;
                this.hit.kind = kind;
                this.hit.brick = brick;
            }
        }

        // 圆心扫掠：先做扩展包围盒排除，再测试四条边及圆角，避免擦角误判。
        sweepBrick(ball, dx, dy, brick) {
            const r = ball.r, left = brick.x, right = left + brick.w;
            const top = brick.y, bottom = top + brick.h;
            if (Math.max(ball.x, ball.x + dx) < left - r || Math.min(ball.x, ball.x + dx) > right + r ||
                Math.max(ball.y, ball.y + dy) < top - r || Math.min(ball.y, ball.y + dy) > bottom + r) return;
            let t, coordinate;
            if (dx > 0) {
                t = (left - r - ball.x) / dx; coordinate = ball.y + dy * t;
                if (coordinate >= top && coordinate <= bottom) this.candidate(t, -1, 0, 'brick', brick);
            } else if (dx < 0) {
                t = (right + r - ball.x) / dx; coordinate = ball.y + dy * t;
                if (coordinate >= top && coordinate <= bottom) this.candidate(t, 1, 0, 'brick', brick);
            }
            if (dy > 0) {
                t = (top - r - ball.y) / dy; coordinate = ball.x + dx * t;
                if (coordinate >= left && coordinate <= right) this.candidate(t, 0, -1, 'brick', brick);
            } else if (dy < 0) {
                t = (bottom + r - ball.y) / dy; coordinate = ball.x + dx * t;
                if (coordinate >= left && coordinate <= right) this.candidate(t, 0, 1, 'brick', brick);
            }
            const a = dx * dx + dy * dy;
            if (a < EPS) return;
            for (let corner = 0; corner < 4; corner++) {
                const cx = corner % 2 ? right : left, cy = corner > 1 ? bottom : top;
                const ox = ball.x - cx, oy = ball.y - cy;
                const b = 2 * (ox * dx + oy * dy), c = ox * ox + oy * oy - r * r;
                const discriminant = b * b - 4 * a * c;
                if (discriminant < 0) continue;
                t = (-b - Math.sqrt(discriminant)) / (2 * a);
                if (t < -EPS || t >= this.hit.t) continue;
                const nx = (ox + dx * t) / r, ny = (oy + dy * t) / r;
                if ((corner % 2 ? nx >= 0 : nx <= 0) && (corner > 1 ? ny >= 0 : ny <= 0) && dx * nx + dy * ny < -EPS) {
                    this.candidate(t, nx, ny, 'brick', brick);
                }
            }
        }

        moveBall(ball, dt) {
            if (ball.y >= HEIGHT + ball.r) { ball.active = false; return; }
            this.preventHorizontal(ball);
            let remaining = dt;
            // 有界迭代；极端速度达到上限时舍弃剩余时间，绝不让球穿过障碍。
            for (let count = 0; count < 12 && remaining > 0.000001; count++) {
                const scale = this.effects.slow > 0 ? 0.65 : 1;
                const dx = ball.vx * remaining * scale, dy = ball.vy * remaining * scale;
                this.hit.t = 1 + EPS;
                this.hit.kind = '';
                this.hit.brick = null;
                if (dx < 0) this.candidate((ball.r - ball.x) / dx, 1, 0, 'wall', null);
                if (dx > 0) this.candidate((WIDTH - ball.r - ball.x) / dx, -1, 0, 'wall', null);
                if (dy < 0) this.candidate((ball.r - ball.y) / dy, 0, 1, 'wall', null);
                if (dy > 0) {
                    this.candidate((HEIGHT + ball.r - ball.y) / dy, 0, 0, 'out', null);
                    this.sweepPaddle(ball, dx, dy);
                }
                for (const brick of this.bricks) if (brick.active) this.sweepBrick(ball, dx, dy, brick);
                if (!this.hit.kind || this.hit.t > 1) { ball.x += dx; ball.y += dy; break; }
                ball.x += dx * this.hit.t;
                ball.y += dy * this.hit.t;
                if (this.hit.kind === 'out') { ball.active = false; break; }
                if (this.hit.kind === 'paddle') {
                    const speed = Math.hypot(ball.vx, ball.vy);
                    const offset = clamp((ball.x - this.paddle.x) / (this.paddle.w / 2), -1, 1);
                    let angle = offset * 1.12;
                    if (Math.abs(angle) < 0.12) angle = (ball.vx < 0 ? -1 : 1) * 0.12;
                    ball.vx = speed * Math.sin(angle);
                    ball.vy = -speed * Math.cos(angle);
                    this.signals |= 2;
                } else {
                    const dot = ball.vx * this.hit.nx + ball.vy * this.hit.ny;
                    ball.vx -= 2 * dot * this.hit.nx;
                    ball.vy -= 2 * dot * this.hit.ny;
                    if (this.hit.kind === 'brick') {
                        const brick = this.hit.brick;
                        brick.active = false;
                        this.score += 10;
                        this.signals |= 1;
                        if (brick.drop) {
                            const drop = this.drops.find(item => !item.active);
                            if (drop) { drop.active = true; drop.x = brick.x + brick.w / 2; drop.y = brick.y + brick.h; drop.kind = brick.drop; }
                        }
                    }
                }
                this.preventHorizontal(ball);
                ball.x += this.hit.nx * EPS * 2;
                ball.y += this.hit.ny * EPS * 2;
                remaining *= 1 - this.hit.t;
            }
        }

        sweepPaddle(ball, dx, dy) {
            const left = this.paddle.x - this.paddle.w / 2, right = this.paddle.x + this.paddle.w / 2;
            const top = this.paddle.y, r = ball.r;
            let t = (top - r - ball.y) / dy;
            const atX = ball.x + dx * t;
            if (atX >= left && atX <= right) this.candidate(t, 0, -1, 'paddle', null);
            if (ball.y > top || ball.y + dy < top - r) return;
            const a = dx * dx + dy * dy;
            for (let side = -1; side <= 1; side += 2) {
                const cx = side < 0 ? left : right, ox = ball.x - cx, oy = ball.y - top;
                const b = 2 * (ox * dx + oy * dy), c = ox * ox + oy * oy - r * r;
                const discriminant = b * b - 4 * a * c;
                if (discriminant < 0) continue;
                t = (-b - Math.sqrt(discriminant)) / (2 * a);
                const nx = (ox + dx * t) / r, ny = (oy + dy * t) / r;
                if (nx * side >= 0 && ny <= 0 && dx * nx + dy * ny < -EPS) this.candidate(t, nx, ny, 'paddle', null);
            }
        }

        step(dt) {
            if (this.status !== 'playing' || !Number.isFinite(dt) || dt <= 0) return;
            dt = Math.min(dt, 0.05);
            this.time += dt;
            this.signals = 0;
            this.effects.wide = Math.max(0, this.effects.wide - dt);
            this.effects.slow = Math.max(0, this.effects.slow - dt);
            if (this.effects.wide === 0) this.paddle.w = 84;
            for (const ball of this.balls) if (ball.active) this.moveBall(ball, dt);
            if (!this.bricks.some(brick => brick.active)) {
                this.score += 100;
                this.clearEffects();
                for (const ball of this.balls) ball.active = false;
                this.status = this.level === LAYOUTS.length - 1 ? 'won' : 'level-cleared';
                return;
            }
            if (!this.balls.some(ball => ball.active)) {
                this.lives--;
                this.clearEffects();
                if (this.lives <= 0) this.status = 'lost';
                else this.prepareServe();
                return;
            }
            for (const drop of this.drops) {
                if (!drop.active) continue;
                const oldY = drop.y;
                drop.y += 112 * dt;
                if (oldY <= this.paddle.y + this.paddle.h + 10 && drop.y >= this.paddle.y - 10 &&
                    Math.abs(drop.x - this.paddle.x) <= this.paddle.w / 2 + 10) {
                    drop.active = false;
                    this.applyPower(drop.kind);
                    this.signals |= 4;
                } else if (drop.y > HEIGHT + 12) drop.active = false;
            }
        }
    }
    return { Game, WIDTH, HEIGHT, MAX_BALLS, MAX_DROPS, LEVEL_NAMES };
}));
