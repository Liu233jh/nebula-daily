// 阶段 2 闭环：注册 → 登录 → 同步剪报 + 回流事件 → 偏好权重 → 整刊栏目顺序变化 → 心情/胶囊 → 退出后 401
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const ROOT = path.join(__dirname, "..");
let server, base, cookie = "";

async function api(method, p, body, extraCookie) {
  const r = await fetch(base + p, { method, headers: Object.assign({ "Content-Type": "application/json" }, (cookie || extraCookie) ? { Cookie: extraCookie || cookie } : {}), body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie"); if (set && !extraCookie) cookie = set.split(";")[0];
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, j };
}

test.before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nd-users-"));
  const port = 18600 + Math.floor(Math.random() * 300);
  base = "http://127.0.0.1:" + port;
  server = spawn(process.execPath, [path.join(ROOT, "apps/server/server.js")], { env: Object.assign({}, process.env, { PORT: String(port), ND_DATA_DIR: dir, ECHO_DATA_DIR: path.join(dir, "echo") }), stdio: ["ignore", "pipe", "pipe"] });
  for (let i = 0; i < 60; i++) { try { const r = await fetch(base + "/api/health"); if (r.ok) { const h = await r.json(); assert.equal(h.user, true, "用户层应已加载"); return; } } catch (e) {} await new Promise((r) => setTimeout(r, 200)); }
  throw new Error("服务没起来");
});
test.after(() => server && server.kill());

test("未登录访问受保护接口 → 401", async () => {
  const r = await api("GET", "/api/clips");
  assert.equal(r.status, 401);
});

test("注册：昵称太短被拒；合法注册返回用户并种下会话 cookie", async () => {
  const bad = await api("POST", "/api/auth/register", { name: "x", pass: "123456" });
  assert.equal(bad.status, 400);
  const r = await api("POST", "/api/auth/register", { name: "测试读者", pass: "secret-1" });
  assert.equal(r.status, 201);
  assert.equal(r.j.user.name, "测试读者");
  assert.match(cookie, /^nd_session=/);
  const me = await api("GET", "/api/auth/me");
  assert.equal(me.j.user.id, r.j.user.id);
});

test("登录态下整刊默认顺序 = 原顺序；同步 3 条剪报 + 收藏回流后权重与顺序变化", async () => {
  const before = await api("GET", "/api/issue/today");
  assert.equal(before.status, 200);
  assert.equal(before.j.personal, true);
  const ids = Object.keys(before.j.boards).filter((k) => !["needle", "quote"].includes(k));
  assert.ok(!before.j.order, "没有偏好时不该重排");

  const items = [1, 2, 3].map((i) => ({ id: "pet-" + i, label: "今日萌宠", board: "pet", text: "第 " + i + " 条", at: "2026-12-25 10:0" + i }));
  const sync = await api("POST", "/api/clips/sync", { items });
  assert.equal(sync.j.added, 3);
  // 再同步一次：只增不覆盖，不重复
  const again = await api("POST", "/api/clips/sync", { items });
  assert.equal(again.j.added, 0);
  assert.equal(again.j.count, 3);

  for (let i = 0; i < 3; i++) await api("POST", "/api/events", { type: "clip", board: "pet", issue: 359 });
  await api("POST", "/api/events", { type: "dwell", board: "anime", issue: 359 });
  const ev = await api("POST", "/api/events", { type: "clip", board: "pet" });
  assert.equal(ev.j.prefs.pet, 6 + 2); // 剪报同步不计权重；收藏回流 4 次 ×2
  assert.equal(ev.j.prefs.anime, 1);

  const after = await api("GET", "/api/issue/today");
  assert.equal(after.j.order[0], "pet", "收藏最多的栏目应排到最前");
  assert.equal(after.j.order[1], "anime");
  assert.deepEqual(after.j.order.slice().sort(), ids.slice().sort(), "重排不丢栏目");
  assert.equal(after.j.foreword.editor, "星野");
  const mem = await api("GET", "/api/memory");
  assert.equal(mem.j.memory.length, 3);
});

test("删除一条云端剪报后计数减少", async () => {
  const r = await api("DELETE", "/api/clips/pet-2");
  assert.equal(r.j.count, 2);
  const c = await api("GET", "/api/clips/count");
  assert.equal(c.j.count, 2);
});

test("我的金句：新增后出现在金句库并进入每日一句候选", async () => {
  const r = await api("POST", "/api/quotes/mine", { text: "今天也把这一版读完了。", author: "测试读者", source: "手记" });
  assert.equal(r.status, 201);
  const q = await api("GET", "/api/quotes?scope=mine");
  assert.equal(q.j.items.length, 1);
  assert.equal(q.j.items[0].origin, "mine");
  const d = await api("DELETE", "/api/quotes/mine/" + r.j.item.id);
  assert.equal(d.j.items.length, 0);
});

test("编辑人格切换：毒舌派生效；非法人格被拒", async () => {
  const bad = await api("POST", "/api/persona", { persona: "nobody" });
  assert.equal(bad.status, 400);
  const r = await api("POST", "/api/persona", { persona: "witty" });
  assert.match(r.j.persona.style, /毒舌/);
  const me = await api("GET", "/api/auth/me");
  assert.equal(me.j.user.persona, "witty");
});

test("心情：同一天只留最后一条；时光胶囊：30 天后到期", async () => {
  await api("POST", "/api/mood", { score: 2, text: "有点困" });
  const m = await api("POST", "/api/mood", { score: 4, text: "读完好多了" });
  assert.equal(m.j.today.score, 4);
  const list = await api("GET", "/api/mood");
  assert.equal(list.j.items.length, 1);
  const cap = await api("POST", "/api/capsules", { text: "30 天后的你，记得看这一版。", days: 30 });
  assert.equal(cap.status, 201);
  const cs = await api("GET", "/api/capsules");
  assert.equal(cs.j.pending.length, 1);
  assert.equal(cs.j.due.length, 0);
});

test("退出登录后受保护接口回到 401", async () => {
  const out = await api("POST", "/api/auth/logout");
  assert.equal(out.status, 200);
  const me = await api("GET", "/api/auth/me");
  assert.equal(me.j.user, null);
  const r = await api("GET", "/api/clips");
  assert.equal(r.status, 401);
});
