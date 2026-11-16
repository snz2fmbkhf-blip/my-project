const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// 逻辑内联在 parkour.html 的 <script id="logic"> 里，这里把它取出来执行
const html = fs.readFileSync(path.join(__dirname, "parkour.html"), "utf8");
const m = html.match(/<script id="logic">([\s\S]*?)<\/script>/);
assert.ok(m, "找不到 <script id=\"logic\">");
const L = new Function(m[1] + "; return ParkourLogic;")();

function seq(...vals) {
  let i = 0;
  return () => vals[i++ % vals.length];
}

test("rectsOverlap: 重叠与相离", () => {
  assert.ok(L.rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }));
  assert.ok(!L.rectsOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 0, w: 10, h: 10 }));
});

test("jump: 最多二段跳，落地后重置", () => {
  const p = L.makePlayer();
  assert.ok(L.jump(p));
  assert.ok(L.jump(p));
  assert.ok(!L.jump(p));
  for (let i = 0; i < 200; i++) L.stepPlayer(p, 1 / 60);
  assert.ok(L.onGround(p));
  assert.equal(p.jumps, 0);
  assert.ok(L.jump(p));
});

test("stepPlayer: 单跳能越过最高的地面障碍", () => {
  const p = L.makePlayer();
  const tallestTop = L.GROUND_Y - 65;
  L.jump(p);
  let highestFeet = p.y;
  for (let i = 0; i < 120; i++) {
    L.stepPlayer(p, 1 / 60);
    highestFeet = Math.min(highestFeet, p.y);
  }
  assert.ok(highestFeet < tallestTop - 10, `最高脚底 y=${highestFeet}`); // 脚底高过障碍顶并留有余量
});

test("hits: 站在地面撞地面障碍；跳起后越过", () => {
  const p = L.makePlayer();
  const ob = { x: p.x, y: L.GROUND_Y - 40, w: 30, h: 40 };
  assert.ok(L.hits(p, ob));
  p.y = L.GROUND_Y - 80; // 在空中
  assert.ok(!L.hits(p, ob));
});

test("hits: 空中障碍站着能过、跳起会撞", () => {
  const air = L.makeObstacle(seq(0.9), 80); // rng>=0.65 -> air
  assert.equal(air.type, "air");
  const p = L.makePlayer();
  assert.ok(!L.hits(p, air));
  p.y = L.GROUND_Y - 60;
  assert.ok(L.hits(p, air));
});

test("makeObstacle: 地面障碍高度在 36~65", () => {
  for (const r of [0, 0.5, 0.99]) {
    const ob = L.makeObstacle(seq(0.1, r, r), 500);
    assert.equal(ob.type, "ground");
    assert.ok(ob.h >= 36 && ob.h <= 65, `h=${ob.h}`);
    assert.equal(ob.y + ob.h, L.GROUND_Y);
  }
});

test("speedAt: 递增且有上限", () => {
  assert.ok(L.speedAt(1000) > L.speedAt(0));
  assert.equal(L.speedAt(1e9), 720);
});

test("nextGap: 间隔随速度增长，起步时至少 0.85 倍速度", () => {
  assert.ok(L.nextGap(() => 0, 300) >= 300 * 0.85);
  assert.ok(L.nextGap(() => 0.5, 600) > L.nextGap(() => 0.5, 300));
});

test("nextGap: 满速时的时间间隔比起步时短 15%，且仍大于单跳滞空时间", () => {
  const timeGap = (speed) => L.nextGap(() => 0, speed) / speed;
  assert.ok(Math.abs(timeGap(720) / timeGap(300) - 0.85) < 1e-9);
  assert.ok(timeGap(720) > 0.69); // 单跳滞空约 0.69s，间隔必须留出落地再起跳的余地
});
