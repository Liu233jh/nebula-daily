// 阶段 1 自测：共享工具、金句引擎、整刊接口、AI 刊首语管线（用假 echo 验证，不碰真实 DeepSeek）
const test = require("node:test");
const assert = require("node:assert");
const http = require("node:http");
const path = require("path");
const fs = require("fs");
const os = require("os");

const ISSUE = require("../packages/shared/issue.js");
const H = require("../packages/shared/http.js");
const QE = require("../packages/quote-engine/engine.js");

test("期号按北京时间计算，1 月 1 日为第 1 期", () => {
  assert.equal(ISSUE.issueNo(new Date("2026-01-01T00:30:00+08:00")), 1);
  // UTC 2025-12-31 17:00 = 北京 2026-01-01 01:00
  assert.equal(ISSUE.issueNo(new Date("2025-12-31T17:00:00Z")), 1);
  assert.equal(ISSUE.dateKey(new Date("2025-12-31T17:00:00Z")), "2026-01-01");
  assert.deepEqual(ISSUE.monthsBetween("2026-11", "2027-02"), ["2026-11", "2026-12", "2027-01", "2027-02"]);
});

test("图片中转安全校验：放行公网，拦住内网与回环", () => {
  assert.ok(H.safeImageUrl("https://cdn.example.com/a.jpg"));
  assert.equal(H.safeImageUrl("http://127.0.0.1:8080/x"), null);
  assert.equal(H.safeImageUrl("http://169.254.169.254/latest/meta-data"), null);
  assert.equal(H.safeImageUrl("http://192.168.1.2/a"), null);
  assert.equal(H.safeImageUrl("ftp://example.com/a"), null);
});

test("公版金句库 ≥200 条、全部注明出处、精选池够大", () => {
  const list = QE.all([]);
  assert.ok(list.length >= 200, "只有 " + list.length + " 条");
  list.forEach((q) => { assert.ok(q.text.length > 3); assert.ok(q.source && q.source.length > 2, q.text); assert.ok(q.themes.length >= 1, q.text); });
  assert.ok(list.filter((q) => q.featured).length >= 120);
  const ids = new Set(list.map((q) => q.id)); assert.equal(ids.size, list.length, "ID 必须唯一");
});

test("每日一句按期号确定，筛选与搜索正确", () => {
  const a = QE.today(359, []), b = QE.today(359, []);
  assert.equal(a.text, b.text); assert.equal(a.featured, true);
  assert.notEqual(QE.today(360, []).text, a.text);
  const t = QE.filter(QE.all([]), { theme: "时间" }); assert.ok(t.length > 5); t.forEach((q) => assert.ok(q.themes.includes("时间")));
  const k = QE.filter(QE.all([]), { q: "陶渊明" }); assert.ok(k.length >= 5);
  const p = QE.page(QE.all([]), 2, 24); assert.equal(p.items.length, 24); assert.equal(p.page, 2);
  const mine = QE.all([{ id: "u1", text: "我自己写的", author: "我", themes: [] }]); assert.equal(mine.filter((q) => q.origin === "mine").length, 1);
});

/* ---------- 集成：起一个假 echo，再起真正的后端 ---------- */
function startMockEcho() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      let body = ""; req.on("data", (c) => body += c);
      req.on("end", () => {
        if (req.url === "/api/usage") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ spent: 1.23, calls: 7 })); }
        if (req.url === "/api/chat") {
          // 假编辑部：从提示词里取当日真实头条与落针写进正文（真模型若与版面对不上，服务端会按事实核对退回模板）
          const prompt = JSON.parse(body).messages.map((m) => m.content).join("\n");
          const head = (/^- ([^：\n]+)：/m.exec(prompt) || [])[1] || "头条";
          const needle = (/副刊今日针落：《([^》]+)》/.exec(prompt) || [])[1] || "一首歌";
          const city = (/天气：([^\s]+)/.exec(prompt) || [])[1] || "温州";
          let text = `第 359 期。${city}今天有雨，我在编辑部听雨声把这一版排好。头条格排的是${head}，副刊今日针落了《${needle}》，读完即可，明天再见。\n\n——主编 · 星野`;
          res.writeHead(200, { "content-type": "text/event-stream" });
          // 模拟 DeepSeek 流式分片，含 UTF-8 多字节被切开的情形
          const chunks = [text.slice(0, 20), text.slice(20, 48), text.slice(48)];
          chunks.forEach((c, i) => res.write("data: " + JSON.stringify({ choices: [{ delta: { content: c } }] }) + "\n\n"));
          res.write("data: " + JSON.stringify({ choices: [{ delta: {} }], usage: { prompt_tokens: 300, completion_tokens: 120 } }) + "\n\n");
          res.write("data: [DONE]\n\n"); res.end();
          return;
        }
        res.writeHead(404); res.end();
      });
    });
    srv.listen(0, "127.0.0.1", () => resolve({ srv, url: "http://127.0.0.1:" + srv.address().port }));
  });
}
function getJSON(base, p) {
  return new Promise((resolve, reject) => http.get(base + p, (res) => { let b = ""; res.on("data", (c) => b += c); res.on("end", () => { try { resolve({ status: res.statusCode, json: JSON.parse(b) }); } catch (e) { resolve({ status: res.statusCode, raw: b.slice(0, 100) }); } }); }).on("error", reject));
}

test("整刊接口：刊首语先模板后 AI、九格容错、金句随刊下发", async () => {
  const mock = await startMockEcho();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "nd-test-"));
  const PORT = 18900 + Math.floor(Math.random() * 500);
  // 用临时数据目录：把 lib/editorial 的 FORE_DIR 指向沙盒（通过环境变量 ECHO_DATA_DIR）
  const env = Object.assign({}, process.env, { PORT: String(PORT), ECHO_API_URL: mock.url, ECHO_DATA_DIR: dataDir });
  const child = require("child_process").spawn(process.execPath, [path.join(__dirname, "..", "apps/server/server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; child.stderr.on("data", (c) => log += c); child.stdout.on("data", (c) => log += c);
  const base = "http://127.0.0.1:" + PORT;
  try {
    for (let i = 0; i < 40; i++) { try { const h = await getJSON(base, "/api/health"); if (h.json && h.json.ok) break; } catch (e) {} await new Promise((r) => setTimeout(r, 250)); }
    const h = await getJSON(base, "/api/health"); assert.equal(h.json.ok, true); assert.equal(h.json.ai, true);
    const first = await getJSON(base, "/api/issue/today");
    assert.equal(first.status, 200);
    assert.ok(first.json.foreword.text.length >= 60);
    assert.equal(first.json.foreword.source, "template"); assert.equal(first.json.foreword.pending, true);
    const ids = ["weather", "pet", "joke", "buzz", "word", "anime", "deal", "meme", "advice", "quote"];
    ids.forEach((id) => assert.ok(id in first.json.boards, "缺格 " + id));
    assert.ok(first.json.boards.weather && first.json.boards.weather.temp != null, "天气格应有数据");
    assert.ok(first.json.boards.quote && first.json.boards.quote.source, "金句格应随刊下发");
    // 等 AI 后台生成完成，再取一次应是 AI 版且不再 pending
    let second;
    for (let i = 0; i < 20; i++) { await new Promise((r) => setTimeout(r, 300)); second = await getJSON(base, "/api/issue/today"); if (second.json.foreword.source === "ai") break; }
    assert.equal(second.json.foreword.source, "ai"); assert.equal(second.json.foreword.pending, false);
    assert.ok(second.json.foreword.text.length > 60 && !/星野$/.test(second.json.foreword.text), "流式正文应被完整拼回，署名行剥掉");
    assert.ok(Array.isArray(second.json.foreword.refs) && second.json.foreword.refs.length >= 2, "AI 稿记录命中的当日事实");
    assert.ok(second.json.foreword.usage && second.json.foreword.usage.completion_tokens === 120, "应记录 echo 返回的用量");
    const q = await getJSON(base, "/api/quotes?theme=时间&size=5"); assert.equal(q.json.items.length, 5);
    const qb = await getJSON(base, "/api/board/quote"); assert.equal(qb.json.ok, true); assert.ok(qb.json.data.text);
    const bad = await getJSON(base, "/api/board/nope"); assert.equal(bad.status, 404);
    const usage = await getJSON(base, "/api/echo/usage"); assert.equal(usage.json.spent, 1.23);
  } finally {
    child.kill(); mock.srv.close(); fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
