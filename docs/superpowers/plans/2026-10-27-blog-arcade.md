# 博客小游戏实验室实施计划

> 用户已批准六款游戏，并明确要求在六个独立聊天中制作。本聊天负责公共入口和集成，各游戏聊天在同一个本地项目内工作，只修改自己负责的目录，不提交或部署。

**Goal:** 在个人博客增加可独立打开、支持电脑与手机的六款单人休闲游戏。

**Architecture:** `/lab` 是入口；每款游戏使用 `frontend/games/<slug>/index.html` 和同目录资源。现有 FastAPI 静态文件服务提供游戏文件。游戏逻辑与存档在浏览器运行，无新增账号、数据库表或服务器评分接口。

**Tech Stack:** 现有原生 HTML/CSS/JS；鹈鹕骑行复用本地 Three.js 项目的资源与玩法。新增文件保持 CRLF，英文与数字 Times New Roman、中文宋体。

## 资源硬约束（用户补充：服务器仅 2 核 2 GB）

所有游戏计算、计时、碰撞、存档与个人纪录在访客浏览器完成，服务器仅提供静态文件。禁止新增游戏后端进程、游戏数据库表、排行榜接口、WebSocket、定时网络轮询或服务器端渲染。入口不得预加载六个游戏的代码和资源，访问具体游戏时才加载。离开页面、切后台和暂停时停止无用动画/计时；重开不得叠加监听器或循环。3D 游戏复用几何体/材质与对象池，限制像素比和活动对象数，移动端降低阴影及特效；避免每帧分配对象。游戏资源使用现有本地依赖，依赖/构建不在服务器执行。纪录与存档有尺寸上限并对损坏数据容错。交付应报告静态资源体积及暂停/恢复、反复重开检查结果，不能将客户端内存误称服务器内存。

## 文件所有权

| 聊天 | 独占目录 | 游戏入口 |
| --- | --- | --- |
| 01 扫雷 | `frontend/games/minesweeper/` | `/games/minesweeper/index.html` |
| 02 鹈鹕骑行 | `frontend/games/pelican/` | `/games/pelican/index.html` |
| 03 2048 | `frontend/games/2048/` | `/games/2048/index.html` |
| 04 贪吃蛇 | `frontend/games/snake/` | `/games/snake/index.html` |
| 05 打砖块 | `frontend/games/breakout/` | `/games/breakout/index.html` |
| 06 叠高塔 | `frontend/games/stack/` | `/games/stack/index.html` |

根聊天独占 `frontend/LAB.html`、`frontend/lab.css`、`frontend/lab.js`、`frontend/arcade.css`、`frontend/arcade.js`、`frontend/common.js` 的公共导航、现有页面导航与 `backend/main.py` 的 `/lab` 路由。游戏测试与自己的交付说明写在各自目录；不要修改根 package.json、共享文档、其他游戏或 Git 状态。

## 页面接入约定

每个游戏页面必须可以独立打开。样式、脚本均用相对路径：

```html
<link rel="stylesheet" href="../../arcade.css?v=20261027">
<link rel="stylesheet" href="game.css">
<body class="arcade-game" data-game="minesweeper">
  <a href="../../lab">返回实验室</a>
  <!-- 游戏自己的界面 -->
  <script src="../../arcade.js?v=20261027"></script>
  <script src="game.js"></script>
</body>
```

游戏 slug 替换为所属目录名。公共样式提供 `.arcade-shell`、`.arcade-topbar`、`.arcade-brand`、`.arcade-kicker`、`.arcade-title`、`.arcade-description`、`.arcade-panel`、`.arcade-button`、`.arcade-button--primary`、`.arcade-stat`、`.arcade-help` 类；页面可以按自己的玩法布局。颜色使用 `--arcade-bg`、`--arcade-surface`、`--arcade-ink`、`--arcade-muted`、`--arcade-line`、`--arcade-accent`、`--arcade-accent-soft`、`--arcade-warm`、`--arcade-danger`，游戏自有颜色也声明为 CSS 变量。

游戏存档使用 `ltto.arcade.<slug>.*` 命名空间并捕获存储异常。公共脚本自动记录最近访问的游戏；一局完成后可发布纪录：

```javascript
window.Arcade?.recordBest({
  value: 1280,
  label: "1,280 分",
  mode: "classic",
  higherIsBetter: true
});
```

扫雷按难度分别存储用时，`higherIsBetter: false`；不同模式的分数不能互相比较。公共脚本不是游戏运行的前置条件，调用保持可选。

## 六款游戏的验收范围

- [x] 扫雷：三档难度，首击安全，展开空白区、插旗、数字快速展开，胜负判断，手机插旗模式，暂停与最佳用时，保存合法残局。测试邻雷计数、首击、越界、胜负和恢复。
- [x] 鹈鹕骑行：参考 `C:/Users/dudu1/Documents/ChatGPT/杂任务/pelican-ride`，保留 3D 三车道与海岸美术、原有 1.2 km 轻松模式，增加无尽挑战、受控提速、高低障碍与风险奖励。障碍路线必须可达，包含移动端、暂停、失焦自动暂停、静音、最佳纪录。原参考项目只读，不修改。
- [x] 2048：正确的一回合一次合并、有效移动后才生成方块、胜利与继续游戏、失败识别、撤销一步、键盘与滑动、自动存档、最佳分数。测试连续相同数字、无效移动与损坏存档。
- [x] 贪吃蛇：经典撞墙与穿墙模式，三档速度，键盘与手机方向键，避免同一帧连续转向造成反向撞身，食物不生在蛇身、满盘胜利、暂停、失焦自动暂停、模式独立纪录。
- [x] 打砖块：短关卡，挡板反弹控制，加宽、多球、慢速道具，防高速穿透与死循环，明确生命数与过关流程，拖动/键盘控制、暂停、静音、失焦自动暂停、最佳纪录。
- [x] 叠高塔：移动方块点击/空格落下，切掉未重合区域，零重合失败，连续完美奖励，逐步提速但有上限，手机操作、暂停、静音、失焦自动暂停、最佳纪录。

## 公共入口与集成

- [x] 建立公共样式和只负责最近游玩/纪录的容错存储模块；用 Node 内建测试验证损坏存储、模式隔离和较优纪录比较。
- [x] 创建 `/lab` 路由及游戏入口页：一款主打与五款列表，分类筛选、最近玩过、个人纪录、清晰的游玩入口。
- [x] 全站五个现有页面的顶部与底部增加实验室入口；保留原有鉴权和主题逻辑。
- [x] 本地验证游戏资源路径、键盘与手机尺寸、控制台报错、暂停与重开、公共入口回跳及存档。
- [x] 至少两位独立审查者从正确性与性能/安全/边界角度尝试找问题，修复后复验。
- [ ] 本地完成后由用户决定是否远程部署；云端端到端验证和清理安排在批准部署之后。不得宣称尚未执行的云端测试已通过。

## 2026-10-28 本地交付验证

六个独立聊天均已完成本地开发与收尾。公共存储与原公共逻辑16项测试通过；实际FastAPI应用14个路由/资源请求全部200；既有五页导航13组尺寸验证通过。六款游戏的核心与浏览器验证记录保留在各自目录的交付说明。手机验证为Chromium触控仿真，未验证实体手机或Safari。

增量、全量与Docker读取相同的小游戏QA排除规则。4项新增归档测试及12项原部署回归通过；源码、运行资源和Three.js许可证保留，测试截图和报告不进入发布包。游戏运行文件约1.61MB（未压缩），不含公共入口；只有鹈鹕使用Three.js，其余为轻量DOM/Canvas。入口本身约67KB，无游戏预加载或API轮询。

已完成公共存储、入口集成与发布过滤的独立对抗审查，发现问题均已修复并定点复验。未新增游戏后端进程、数据库或服务器计算；未执行远程部署、云端端到端测试或Git提交。云端测试与清理需在用户批准部署后进行。
