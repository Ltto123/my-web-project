async (page) => {
    const base = "http://127.0.0.1:8264/games/2048/index.html";
    const key = "ltto.arcade.2048.save";
    const assert = (value, message) => { if (!value) throw new Error(message); };
    const passed = [];
    const saved = () => page.evaluate((name) => JSON.parse(localStorage.getItem(name)), key);
    const seed = async (board, score = 0, continued = false) => {
        await page.evaluate(({ name, board, score, continued }) => {
            localStorage.setItem(name, JSON.stringify({ version: 1, state: {
                board, score, won: false, continued, over: false,
            }, undo: null }));
        }, { name: key, board, score, continued });
        await page.reload();
        const resume = page.locator("#resume-button");
        if (await resume.isVisible()) await resume.click();
    };

    await page.goto(base);
    assert(await page.locator("#board").count() === 1, "2048 棋盘应存在");
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    assert(await page.locator(".tile").count() === 16, "固定16个格子");
    const rowHeights = await page.locator(".board-row").evaluateAll((rows) => rows.map((row) => row.getBoundingClientRect().height));
    assert(Math.max(...rowHeights) - Math.min(...rowHeights) < 1, "棋盘四行应等高，不随数字跳动");
    passed.push("初始盘面");

    await seed([[2, 2, 2, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
    await page.keyboard.press("ArrowLeft");
    let data = await saved();
    assert(data.state.score === 8, "合并得分8");
    assert(data.state.board[0][0] === 4 && data.state.board[0][1] === 4, "一回合不能连锁合并");
    await page.locator("#undo-button").click();
    data = await saved();
    assert(JSON.stringify(data.state.board[0]) === "[2,2,2,2]" && data.state.score === 0, "撤销须回到生成前");
    assert(await page.locator("#undo-button").isDisabled(), "只能撤销一次");
    passed.push("键盘合并与撤销");

    await seed([[2, 4, 8, 16], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
    const beforeInvalid = JSON.stringify(await saved());
    await page.keyboard.press("ArrowLeft");
    assert(JSON.stringify(await saved()) === beforeInvalid, "无效移动不能生成");
    passed.push("无效移动");

    await seed([[1024, 1024, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 100);
    await page.keyboard.press("ArrowLeft");
    assert(await page.locator("#continue-button").isVisible(), "2048后可继续");
    const victory = JSON.stringify(await saved());
    await page.keyboard.press("ArrowRight");
    assert(JSON.stringify(await saved()) === victory, "胜利提示时不接受移动");
    await page.locator("#continue-button").click();
    await page.keyboard.press("ArrowRight");
    assert((await saved()).state.continued, "继续状态应保存");
    passed.push("胜利与继续");

    await page.locator("#pause-button").click();
    const paused = JSON.stringify(await saved());
    await page.keyboard.press("ArrowLeft");
    assert(JSON.stringify(await saved()) === paused, "暂停时不能移动");
    await page.locator("#resume-button").click();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    assert(await page.locator("#resume-button").isVisible(), "失焦应暂停");
    await page.locator("#resume-button").click();
    await page.reload();
    assert(await page.locator("#resume-button").isVisible(), "刷新后恢复残局并等待继续");
    assert((await saved()).state.continued, "刷新保留继续状态");
    passed.push("暂停、失焦与刷新恢复");

    await seed([[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]]);
    assert((await page.locator("#overlay-title").innerText()).includes("没有可移动"), "死盘提示");
    passed.push("失败识别");

    await page.locator("#restart-button").click();
    await page.locator("#cancel-restart").click();
    assert((await saved()).state.board.flat().filter(Boolean).length === 16, "取消重开保留局面");
    await page.locator("#restart-button").click();
    await page.locator("#confirm-restart").click();
    assert((await saved()).state.board.flat().filter(Boolean).length === 2, "重开两块");
    assert(Number(await page.locator("#best").innerText()) >= 2148, "重开保留最佳");
    passed.push("重开确认与最佳保留");

    await page.evaluate(() => localStorage.setItem("ltto.arcade.2048.best", "50000"));
    await page.locator("#restart-button").click();
    await page.locator("#confirm-restart").click();
    assert(await page.evaluate(() => localStorage.getItem("ltto.arcade.2048.best")) === "50000", "旧页面不能降低其他标签页最佳");
    assert(await page.locator("#best").innerText() === "50000", "最佳显示应同步");
    passed.push("多标签页最佳不倒退");

    await seed([[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 1e12);
    const limitSave = JSON.stringify(await saved());
    await page.keyboard.press("ArrowLeft");
    assert((await page.locator("#game-status").innerText()).includes("数字上限"), "极端存档应显示数字上限");
    assert(JSON.stringify(await saved()) === limitSave, "超限移动不能写出坏存档");
    passed.push("极端存档保护");

    await page.evaluate((name) => localStorage.setItem(name, "{broken"), key);
    await page.reload();
    assert((await saved()).state.board.flat().filter(Boolean).length === 2, "损坏存档恢复新局");
    passed.push("损坏存档");

    await page.setViewportSize({ width: 375, height: 812 });
    await seed([[0, 2, 4, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "手机宽度不能溢出");
    const box = await page.locator("#board").boundingBox();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.5);
    await page.mouse.up();
    assert((await saved()).state.board[0][0] === 2, "横向滑动移动");
    passed.push("手机尺寸与指针滑动");

    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.keyboard.press("ArrowRight");
    assert(await page.evaluate(() => document.getAnimations().length === 0), "减少动效模式没有动画");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    passed.push("减少动效");
    return passed;
}
