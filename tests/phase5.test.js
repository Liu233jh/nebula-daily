// 验收 3 · 后端补齐（轻方案）：本机偏好回流可验证 · 刊首语事实核对 · LLM 通道与等待模式 · Cloudflare Worker 接口契约
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { pathToFileURL } = require("url");

const ROOT = path.join(__dirname, "..");

/* ---------- 1. localStorage 偏好回流（apps/web/assets/js/pref.js）---------- */
function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}
test.before(() => { global.window = { localStorage: fakeStorage() }; });
const pref = require("../apps/web/assets/js/pref.js");

test("本机权重：收藏 +2、停留 +1、跳过 −1 且不为负；顺序按权重重排", () => {
  pref.clear();
  assert.equal(pref.order({ anime: {}, word: {} }), null, "没有记录时不重排");
  pref.track("clip", "anime"); pref.track("dwell", "anime"); pref.track("skip", "anime");
  pref.track("clip", "word");
  const w = pref.weights();
  assert.deepEqual(w, { anime: 2, word: 2 }, "anime：收藏 2 + 停留 1 − 跳过 1 = 2");
  assert.deepEqual(pref.order({ anime: {}, word: {}, joke: {}, needle: {}, quote: {} }), ["anime", "word", "joke"], "needle/quote 不参与，未记录栏目顺延");
  pref.track("skip", "word"); pref.track("skip", "word");
  assert.equal(pref.weights().word, 0, "权重下限为 0");
  assert.equal(pref.events().length, 6, "事件流水保留");
  const merged = pref.merge({ word: 9, joke: 1 });
  assert.equal(merged.word, 9); assert.equal(merged.anime, 2, "合并逐栏目取较大值");
});

/* ---------- 2. 刊首语：OpenAI 兼容通道 + 事实核对 + 等待模式 ---------- */
let mode = "grounded", hits = 0, promptSeen = null;
const fakeLLM = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    hits++;
    promptSeen = JSON.parse(b);
    const text = mode === "grounded"
      ? "第 1 期。温州今天小雨，11°，把这一版当屋檐。头条格排的是《はじめの一歩》，副刊落在《夜勤》。金句栏留了一句陆游。读完即可止，明天再见。"
      : "今天天气不错，心情也很好。愿你拥有美好的一天，记得喝水，按时吃饭，保持微笑，生活总会变好，我们明天见，加油，再坚持一下，一切都会过去的，晚安。";
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content: "**" + text + "**\n\n——主编 · 星野" } }], usage: { total_tokens: 120 } }));
  });
});
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "nd-echo-"));

let ED;
test.before(async () => {
  await new Promise((r) => fakeLLM.listen(0, "127.0.0.1", r));
  process.env.LLM_API_URL = "http://127.0.0.1:" + fakeLLM.address().port + "/v1";
  process.env.LLM_API_KEY = "test-key"; process.env.LLM_MODEL = "fake-model";
  process.env.ECHO_DATA_DIR = DATA_DIR;
  ED = require("../apps/server/lib/editorial.js"); // 通道配置在模块加载时读取，所以放在环境变量之后
});
test.after(() => { fakeLLM.close(); fs.rmSync(DATA_DIR, { recursive: true, force: true }); });

const ctx = { info: { no: 1, date: "2026-12-25", wd: "五" }, weather: { city: "温州", desc: "小雨", temp: 11 }, items: { anime: { title: "はじめの一歩", summary: "Step 1" }, word: { word: "luminous" } }, needle: { name: "夜勤" }, quote: { text: "纸上得来终觉浅", author: "陆游" } };

test("提示词里带的是当日真实栏目；AI 稿命中当日事实才采用，并记录命中项", async () => {
  assert.equal(ED.configured(), true);
  mode = "grounded"; hits = 0;
  const r = await ED.getForeword(ctx, "t-grounded", { wait: true });
  assert.equal(hits, 1);
  assert.ok(promptSeen.messages[1].content.includes("はじめの一歩") && promptSeen.messages[1].content.includes("夜勤") && promptSeen.messages[1].content.includes("温州 小雨 11"), "提示词必须包含当日头条、落针与天气");
  assert.equal(r.source, "ai");
  assert.ok(r.refs.some((x) => x.tag === "anime.title") && r.refs.some((x) => x.tag === "needle"), "记录命中的事实标签");
  assert.ok(!/\*\*|主编 · 星野/.test(r.text), "署名与 markdown 记号被剥掉");

  mode = "ungrounded";
  const r2 = await ED.getForeword(ctx, "t-ungrounded", { wait: true });
  assert.equal(r2.source, "template", "与版面对不上的 AI 稿不采用");
  assert.ok(r2.text.includes("はじめの一歩") && r2.text.includes("温州"), "模板刊首语同样基于当日数据：" + r2.text);
  assert.equal(fs.readFileSync(path.join(DATA_DIR, "forewords", "t-grounded-2026-12-25.json"), "utf8").includes('"refs"'), true, "命中事实随刊首语落盘");
});

/* ---------- 3. Cloudflare Worker：接口契约与 Node 版一致 ---------- */
async function workerFetch(cookie, env) {
  const mod = await import(pathToFileURL(path.join(ROOT, "apps/worker/worker.js")).href).catch(() => null);
  assert.ok(mod, "worker 以 ESM 加载");
  return (method, p, body) => mod.default.fetch(new Request("https://nd.example.workers.dev" + p, { method, headers: Object.assign({ cookie }, body ? { "Content-Type": "application/json" } : {}), body: body ? JSON.stringify(body) : undefined }), env);
}
test("Worker：未登录 401；回流事件累计权重；memory / clips / sync 可用", async () => {
  const kv = new Map();
  const env = { ND_USERS: { get: async (k) => kv.get(k) || null, put: async (k, v) => kv.set(k, v) } };
  const f = await workerFetch("", env);
  assert.equal((await f("GET", "/api/health")).status, 200);
  assert.equal((await f("GET", "/api/memory")).status, 401, "没有 nd_session 一律 401");
  const g = await workerFetch("nd_session=u1", env);
  await g("POST", "/api/events", { type: "clip", board: "anime" });
  await g("POST", "/api/events", { type: "dwell", board: "anime" });
  await g("POST", "/api/events", { type: "skip", board: "anime" });
  assert.equal((await g("POST", "/api/events", { type: "unknown", board: "anime" })).status, 400);
  const mem = await (await g("GET", "/api/memory")).json();
  assert.deepEqual(mem.prefs, { anime: 2 }, "权重表与 Node 版一致：2 + 1 − 1");
  await g("POST", "/api/clips/sync", { items: [{ id: "a1", label: "番剧", text: "x" }] });
  await g("POST", "/api/clips/sync", { items: [{ id: "a1", label: "番剧", text: "x" }, { id: "a2", label: "单词", text: "y" }] });
  const clips = await (await g("GET", "/api/clips")).json();
  assert.equal(clips.count, 2, "按 id 去重");
  assert.equal((await (await g("DELETE", "/api/clips/a1")).json()).count, 1);
  assert.equal((await g("GET", "/api/nope")).status, 501, "未实现接口明确 501");
});

test("未配置模型时，复用当日归档的 AI 刊首语", async () => {
  const fs2 = require("fs"), os2 = require("os"), path2 = require("path");
  const dir = fs2.mkdtempSync(path2.join(os2.tmpdir(), "nd-arch-"));
  process.env.ECHO_DATA_DIR = path2.join(dir, "data");
  delete process.env.LLM_API_URL; delete process.env.LLM_API_KEY;
  delete require.cache[require.resolve("../apps/server/lib/editorial.js")];
  const E2 = require("../apps/server/lib/editorial.js");
  // 把仓库里真实的当日归档当作样例；没有归档（仓库还没跑过工作流）时退回模板
  const arch = path2.join(ROOT, "snapshots", "2026-12-25.json");
  if (!fs2.existsSync(arch)) { const r = await E2.getForeword({ info: { no: 1, date: "2001-01-01", wd: "一" }, items: {} }, "x", { noAI: true }); assert.equal(r.source, "template"); return; }
  const r = await E2.getForeword({ info: { no: 359, date: "2026-12-25", wd: "五" }, items: {} }, "x", { noAI: true });
  assert.equal(r.source, "ai"); assert.equal(r.fromArchive, true); assert.ok(r.refs && r.refs.length >= 2);
  assert.equal(E2.configured(), false);
  fs2.rmSync(dir, { recursive: true, force: true });
});
