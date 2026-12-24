// 阶段 4：往期落盘与列表、站点统计、双人合刊（两位用户配对后共同星点）
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs"); const os = require("os"); const path = require("path"); const { spawn } = require("child_process");
const ROOT = path.join(__dirname, "..");
let server, base = "", cookies = {};

async function api(who, method, p, body) {
  const r = await fetch(base + p, { method, headers: Object.assign({ "Content-Type": "application/json" }, cookies[who] ? { Cookie: cookies[who] } : {}), body: body ? JSON.stringify(body) : undefined });
  const set = r.headers.get("set-cookie"); if (set && who) cookies[who] = set.split(";")[0];
  let j = null; try { j = await r.json(); } catch (e) {}
  return { status: r.status, j };
}
test.before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "nd-p4-"));
  const port = 18900 + Math.floor(Math.random() * 90);
  base = "http://127.0.0.1:" + port;
  server = spawn(process.execPath, [path.join(ROOT, "apps/server/server.js")], { env: Object.assign({}, process.env, { PORT: String(port), ND_DATA_DIR: dir, ECHO_DATA_DIR: path.join(dir, "echo") }), stdio: ["ignore", "pipe", "pipe"] });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(base + "/api/health")).ok) return; } catch (e) {} await new Promise((r) => setTimeout(r, 200)); }
  throw new Error("服务没起来");
});
test.after(() => server && server.kill());

test("未登录取整刊 → 公共版落盘；往期列表与统计能看到今天这一期", async () => {
  const t = await api("", "GET", "/api/issue/today");
  assert.equal(t.status, 200);
  const a = await api("", "GET", "/api/archive");
  assert.ok(a.j.items.some((x) => x.issue.no === t.j.issue.no), "往期里应有今天");
  const it = a.j.items.find((x) => x.issue.no === t.j.issue.no);
  assert.ok(it.foreword && it.foreword.text.length > 10); assert.ok(it.items && Object.keys(it.items).length >= 8, "九格摘要应落盘");
  assert.equal(it.order, undefined, "个性化顺序不进档案");
  const s = await api("", "GET", "/api/stats");
  assert.ok(s.j.issues >= 1);
});

test("双人合刊：A 生成邀请码，B 加入，共同栏目 = 两人都收藏过的栏目", async () => {
  await api("A", "POST", "/api/auth/register", { name: "读者甲", pass: "secret-1" });
  await api("B", "POST", "/api/auth/register", { name: "读者乙", pass: "secret-2" });
  const inv = await api("A", "POST", "/api/duo/invite", {});
  assert.equal(inv.status, 200); assert.match(inv.j.code, /^[0-9A-F]{6}$/);
  const again = await api("A", "POST", "/api/duo/invite", {});
  assert.equal(again.j.code, inv.j.code, "重复生成返回同一个码");
  const bad = await api("B", "POST", "/api/duo/join", { code: "ZZZZZZ" });
  assert.equal(bad.status, 404);
  await api("A", "POST", "/api/clips/sync", { items: [{ id: "a-pet", label: "今日萌宠", board: "pet", text: "x" }, { id: "a-wx", label: "今日天气", board: "weather", text: "y" }] });
  await api("B", "POST", "/api/clips/sync", { items: [{ id: "b-pet", label: "今日萌宠", board: "pet", text: "z" }] });
  const join = await api("B", "POST", "/api/duo/join", { code: inv.j.code });
  assert.equal(join.status, 200);
  const d = await api("A", "GET", "/api/duo");
  assert.equal(d.j.paired, true); assert.equal(d.j.other.name, "读者乙");
  assert.deepEqual(d.j.common, ["pet"]); assert.deepEqual(d.j.mine.sort(), ["pet", "weather"]); assert.deepEqual(d.j.theirs, ["pet"]);
  const third = await api("C", "POST", "/api/auth/register", { name: "读者丙", pass: "secret-3" });
  const reused = await api("C", "POST", "/api/duo/join", { code: inv.j.code });
  assert.equal(reused.status, 400, "邀请码只能用一次");
});
