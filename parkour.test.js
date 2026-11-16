const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// 逻辑内联在 parkour.html 的 <script id="logic"> 里，这里把它取出来执行
const html = fs.readFileSync(path.join(__dirname, "parkour.html"), "utf8");
const m = html.match(/<script id="logic">([\s\S]*?)<\/script>/);
assert.ok(m, '找不到 <script id="logic">');
const L = new Function(m[1] + "; return ParkourLogic;")();

const DT = 1 / 60;

function seq(...vals) {
  let i = 0;
  return () => vals[i++ % vals.length];
}

// 固定障碍、关闭自动生成的世界。jumpAt：按下跳跃的帧号列表。
// 返回 { dead, cause, world }
function run(obstacles, jumpAt = [], frames = 240, speed = 300) {
  const w = L.makeWorld();
  w.spawn = false;
  w.distance = (speed - 260) / 0.02; // 让 speedAt 得到想要的速度
  w.obstacles = obstacles.map((o) => ({ ...o }));
  const presses = new Set(jumpAt);
  for (let f = 0; f < frames && !w.dead; f++) {
    if (presses.has(f)) L.jump(w.player);
    L.step(w, DT, () => 0.5);
  }
  return { dead: w.dead, cause: w.cause, world: w };
}

// 穷举起跳帧：是否存在某个单跳时机能通过
function singleJumpPasses(obstacles, speed) {
  for (let f = 0; f < 150; f++) if (!run(obstacles, [f], 240, speed).dead) return true;
  return false;
}
// 穷举两次起跳帧（第二跳在第一跳之后 1~40 帧）
function doubleJumpPasses(obstacles, speed) {
  for (let f = 0; f < 150; f++) for (let d = 1; d <= 40; d++) if (!run(obstacles, [f, f + d], 240, speed).dead) return true;
  return false;
}

test("rectsOverlap: 重叠与相离", () => {
  assert.ok(L.rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }));
  assert.ok(!L.rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }));
});

test("jump: 最多二段跳，落地后重置", () => {
  const w = L.makeWorld();
  w.spawn = false;
  const p = w.player;
  assert.ok(L.jump(p));
  assert.ok(L.jump(p));
  assert.ok(!L.jump(p));
  for (let i = 0; i < 200; i++) L.step(w, DT);
  assert.ok(L.onGround(p));
  assert.equal(p.jumps, 0);
  assert.ok(L.jump(p));
});

test("block: 站着撞上，单跳能越过最高的 65px 方块", () => {
  const block = { type: "block", x: 400, y: L.GROUND_Y - 65, w: 47, h: 65 };
  assert.equal(run([block]).cause, "block");
  assert.ok(singleJumpPasses([block], 300));
});

test("air: 站着能从下面过，跳起来会撞", () => {
  const air = L.GEN.air(seq(0.5), 300).obstacles[0];
  assert.ok(!run([air]).dead);
  const w = L.makeWorld();
  w.player.y = L.GROUND_Y - 60;
  air.x = w.player.x;
  assert.ok(L.hits(w.player, air));
});

test("wall: 150px 高，单跳任何时机都撞，二段跳能过", () => {
  const wall = L.GEN.wall(seq(0.5), 400).obstacles[0];
  assert.equal(wall.h, 150);
  assert.ok(!singleJumpPasses([wall], 300), "单跳不应能过高墙");
  assert.ok(doubleJumpPasses([wall], 300), "二段跳应能过高墙");
});

test("pit: 不跳会掉进去死；窄坑单跳能过", () => {
  const pit = L.GEN.pit(seq(0.9, 0.5), 400, 300); // rng>=0.4 -> 窄坑
  assert.ok(!pit.needsDouble);
  assert.equal(run(pit.obstacles).cause, "pit");
  assert.ok(singleJumpPasses(pit.obstacles, 300));
});

test("pit: 宽坑单跳任何时机都掉下去，二段跳能过（各速度）", () => {
  for (const speed of [260, 440, 620]) {
    const pit = L.GEN.pit(seq(0.1, 0.5), 400, speed); // rng<0.4 -> 宽坑
    assert.ok(pit.needsDouble);
    assert.ok(!singleJumpPasses(pit.obstacles, speed), `speed=${speed} 单跳不应能过宽坑`);
    assert.ok(doubleJumpPasses(pit.obstacles, speed), `speed=${speed} 二段跳应能过宽坑`);
  }
});

test("pit: 掉进坑后不能再起跳", () => {
  const pit = L.GEN.pit(seq(0.1), 60, 300).obstacles;
  const w = L.makeWorld();
  w.spawn = false;
  w.obstacles = pit;
  for (let i = 0; i < 5; i++) L.step(w, DT);
  assert.ok(w.player.y > L.GROUND_Y);
  assert.ok(!L.jump(w.player));
});

test("cluster: 2~3 个矮块，单跳能整体跨过（各速度）", () => {
  for (const speed of [260, 440, 620]) {
    for (const r of [0.1, 0.9]) {
      const c = L.GEN.cluster(seq(r, 0.5), 400, speed);
      assert.ok(c.obstacles.length >= 2 && c.obstacles.length <= 3);
      assert.ok(singleJumpPasses(c.obstacles, speed), `speed=${speed} n=${c.obstacles.length}`);
    }
  }
});

test("bird: 任意相位到达时，站着、单跳、二段跳至少有一种能过", () => {
  for (let k = 0; k < 12; k++) {
    const phase = (k / 12) * Math.PI * 2;
    const bird = L.GEN.bird(seq(phase / (Math.PI * 2)), 500, 300).obstacles;
    const ok = !run(bird, [], 240, 300).dead || singleJumpPasses(bird, 300) || doubleJumpPasses(bird, 300);
    assert.ok(ok, `phase=${phase.toFixed(2)} 无解`);
  }
});

test("bird: 有的相位必须跳，有的相位乱跳会撞（不是摆设）", () => {
  let mustJump = false, punishesJump = false;
  for (let k = 0; k < 12; k++) {
    const bird = L.GEN.bird(seq(k / 12), 500, 300).obstacles;
    const standOk = !run(bird, [], 240, 300).dead;
    if (!standOk) mustJump = true;
    else for (let f = 0; f < 150; f++) if (run(bird, [f], 240, 300).cause === "bird") { punishesJump = true; break; }
  }
  assert.ok(mustJump, "应有必须跳的相位");
  assert.ok(punishesJump, "应有站着能过、跳了会撞的相位");
});

test("spike: 预警出现时玩家至少还有 0.9s 到达；0.4s 后弹出；站着会撞、跳能过", () => {
  const spike = L.GEN.spike(seq(0.5), 700).obstacles[0];
  const w = L.makeWorld();
  w.spawn = false;
  w.distance = (620 - 260) / 0.02; // 最高速下检查
  w.obstacles = [spike];
  let warnFrame = -1, upFrame = -1;
  for (let f = 0; f < 200 && !w.dead; f++) {
    L.step(w, DT);
    if (spike.state === "warn" && warnFrame < 0) {
      warnFrame = f;
      const eta = (spike.x - (w.player.x + w.player.w)) / w.speed;
      assert.ok(eta >= 0.85 && eta <= 0.95, `eta=${eta}`);
    }
    if (spike.state === "up" && upFrame < 0) upFrame = f;
  }
  assert.ok(warnFrame >= 0 && upFrame >= 0);
  assert.ok(Math.abs((upFrame - warnFrame) * DT - L.SPIKE_WARN_T) < 2 * DT);
  assert.equal(w.cause, "spike");
  assert.ok(singleJumpPasses([L.GEN.spike(seq(0.5), 700).obstacles[0]], 620));
});

test("spike: 弹出前没有碰撞盒", () => {
  const spike = L.GEN.spike(seq(0.5), 80).obstacles[0];
  const p = L.makePlayer();
  assert.ok(!L.hits(p, spike));
  spike.state = "warn";
  assert.ok(!L.hits(p, spike));
  spike.state = "up";
  assert.ok(L.hits(p, spike));
});

test("解锁: 前 100m 只有 block/air，500m 后全部解锁", () => {
  assert.deepEqual([...new Set(L.availableTypes(999))].sort(), ["air", "block"]);
  assert.deepEqual([...new Set(L.availableTypes(5000))].sort(), ["air", "bird", "block", "cluster", "pit", "spike", "wall"]);
});

test("speedAt: 递增且有上限", () => {
  assert.ok(L.speedAt(1000) > L.speedAt(0));
  assert.equal(L.speedAt(1e9), 620);
});

test("nextGap: 至少 0.9 倍速度；需要二段跳的障碍后多留 0.7s", () => {
  assert.ok(L.nextGap(() => 0, 300) >= 300 * 0.9);
  assert.ok(L.nextGap(() => 0.5, 600) > L.nextGap(() => 0.5, 300));
  assert.equal(L.nextGap(() => 0, 300, true) - L.nextGap(() => 0, 300, false), 210);
});

test("step: 间隔从前一个障碍的后沿算起", () => {
  const w = L.makeWorld();
  w.untilSpawn = 0;
  L.step(w, DT, seq(0.99, 0.5, 0.5, 0.5)); // 距离 0 时类型表 [block,block,air]，0.99 -> air(w=40)
  assert.equal(w.obstacles[0].type, "air");
  // untilSpawn = 宽度 40 + gap(rng=0.5) = 40 + speed*(0.9+0.45)
  const expected = 40 + w.speed * 1.35;
  assert.ok(Math.abs(w.untilSpawn - expected) < 1e-6, `${w.untilSpawn} vs ${expected}`);
});

test("bird: 生成点按自身速度后移，鸟到达玩家时不会追上前面的障碍", () => {
  const speed = 300;
  const g = L.GEN.bird(seq(0.5), 820, speed);
  const bird = g.obstacles[0];
  assert.ok(bird.x > 820);
  assert.equal(g.width, bird.x - 820 + bird.w);
  // 鸟飞到玩家前沿（x=114）时，一个从 820 以地面速度滚动的参照点应该也刚好到达那里附近
  const t = (bird.x - 114) / (speed + bird.vx);
  const ref = 820 - speed * t;
  assert.ok(Math.abs(ref - 114) < 3, `ref=${ref}`);
});
