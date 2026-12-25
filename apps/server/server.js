#!/usr/bin/env node
/**
 * 星日报 · 后端入口（Node ≥ 20，零第三方依赖，沿用今日盲盒 server.js 的写法）
 *
 * 一个进程同时做三件事：
 *   1. 静态站：apps/web（正刊、副刊、门面、特刊）
 *   2. 数据聚合：/api/board/*、/api/music/*、/api/quote*（公开接口，带缓存与降级）
 *   3. 用户层：/api/auth/*、/api/clips、/api/preferences……（见 lib/user.js，JSON 文件存储）
 *
 * 启动：npm start → http://localhost:8787
 */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");

const H = require("../../packages/shared/http.js");
const { issueInfo, dateKey } = require("../../packages/shared/issue.js");
const B = require("./boards.js");
const M = require("./music.js");
const QE = require("../../packages/quote-engine/engine.js");
const ED = require("./lib/editorial.js");
const BOX = require("./lib/box.js");
const AU = require("./lib/audio.js");
const ARC = require("./lib/archive.js");

const PORT = Number(process.env.PORT) || 8787;
const HOST = process.env.HOST || "0.0.0.0";
const WEB_DIR = path.join(__dirname, "..", "web");
const START = Date.now();
const cache = H.createStore();

const MIME = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8", ".webp": "image/webp",
  ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".ico": "image/x-icon", ".woff2": "font/woff2",
  ".mp3": "audio/mpeg", ".txt": "text/plain; charset=utf-8", ".map": "application/json"
};

/* ---------------- 小工具 ---------------- */
function sendJSON(res, status, payload, headers) {
  const body = JSON.stringify(payload);
  res.writeHead(status, Object.assign({ "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body), "Cache-Control": "no-store" }, headers || {}));
  res.end(body);
}
function sendErr(res, e) {
  // 本服务自己认定的 4xx（404 未知板块、413 过大、401 未登录）原样返回；上游的 5xx/超时统一成 502
  const st = e && e.status;
  const status = [400, 401, 403, 404, 413, 429].includes(st) ? st : st ? 502 : 500;
  sendJSON(res, status, { ok: false, error: (e && e.message) || "上游请求失败", upstreamStatus: (e && e.status) || null });
}
async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) { size += c.length; if (size > (limit || 64 * 1024)) { const e = new Error("请求体过大"); e.status = 413; throw e; } chunks.push(c); }
  const buf = Buffer.concat(chunks);
  if (!buf.length) return {};
  try { return JSON.parse(buf.toString("utf8")); } catch (e) { const err = new Error("请求体不是合法 JSON"); err.status = 400; throw err; }
}
function parseCookies(req) {
  const out = {};
  String(req.headers.cookie || "").split(";").forEach((p) => { const i = p.indexOf("="); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}
function clientIp(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "?").split(",")[0].trim();
}

/* ---------------- 公开数据：九格 ---------------- */
async function boardData(id, fresh, q) {
  if (id === "weather") {
    const lat = parseFloat(q.get("lat")) || B.DEFAULT_CITY.lat;
    const lon = parseFloat(q.get("lon")) || B.DEFAULT_CITY.lon;
    const city = q.get("city") || B.DEFAULT_CITY.name;
    return cache.memo("weather:" + lat + "," + lon + "," + city, B.WEATHER_TTL, () => B.loadWeather(lat, lon, city));
  }
  const board = B.BOARDS.find((b) => b.id === id);
  if (!board || !board.load) { const e = new Error("未知板块"); e.status = 404; throw e; }
  const loader = () => H.withRetry(() => board.load(fresh), 2); // loadJoke(fresh)：默认手写中文，换一格才去公开接口
  if (fresh) return loader(); // 「换一格」只给这一次的结果，不覆盖所有人共用的默认格
  return cache.memo("board:" + id, B.CACHE_TTL, loader);
}

async function imageProxy(url, res) {
  const raw = url.searchParams.get("url");
  if (raw) {
    const safe = B.safeImageUrl(raw);
    if (!safe) return sendJSON(res, 400, { ok: false, error: "只允许公网 http(s) 图片地址" });
    const img = await cache.memo("img:url:" + safe, 10 * 60 * 1000, () => B.fetchImage(safe));
    res.writeHead(200, { "Content-Type": img.type, "Content-Length": img.buf.length, "Cache-Control": "public, max-age=600" });
    return res.end(img.buf);
  }
  const kind = (url.searchParams.get("kind") || "bing").toLowerCase();
  let img;
  if (kind === "acg") img = await B.fetchImage("https://t.alcy.cc/moe");
  else {
    try { img = await B.loadBingArchiveImage(); }
    catch (e1) {
      try { img = await B.fetchImage("https://bing.biturl.top/?resolution=1920&format=image&index=random&mkt=zh-CN"); }
      catch (e2) { img = await B.fetchImage("https://api.paugram.com/bing"); }
    }
  }
  res.writeHead(200, { "Content-Type": img.type, "Content-Length": img.buf.length, "Cache-Control": "no-store" });
  return res.end(img.buf);
}

/* ---------------- 副刊 ---------------- */
async function musicBoard(lang) {
  // 合站后加 5 分钟缓存：刊首语与用户刷新会叠加请求，不能再每次都真打上游
  return cache.memo("music:" + lang, 5 * 60 * 1000, () => M.getBoard(lang));
}
async function needle(lang) {
  const fixed = lang;
  const langs = ["cn", "jp", "us"].includes(fixed) ? [fixed] : ["jp", "us", "cn"];
  const boards = [];
  await new Promise((done) => {
    let settled = false;
    const finish = () => { if (!settled) { settled = true; clearTimeout(hard); done(); } };
    const hard = setTimeout(finish, 2500);
    langs.forEach((l) => {
      cache.memo("music:" + l, 5 * 60 * 1000, () => M.getBoard(l, 1700)).then((d) => {
        if (d && d.items && d.items.length) { boards.push(d); if (boards.length >= 3) finish(); }
      }).catch(() => {});
    });
  });
  if (!boards.length) { const e = new Error("副刊暂时取不到"); e.status = 502; throw e; }
  const d = boards[Math.floor(Math.random() * boards.length)];
  const it = d.items[Math.floor(Math.random() * d.items.length)];
  return { lang: d.lang, label: d.label, source: d.source, rank: it.rank, name: it.name, artist: it.artist, cover: it.cover, url: it.url, genre: it.genre, releaseDate: it.releaseDate };
}

/* ---------------- 今日整刊 ---------------- */
function summarize(id, d) {
  if (!d) return null;
  const title = d.title || d.word || d.headline || (id === "weather" ? d.desc : id === "pet" ? "随机汪星人" : id === "meme" ? d.headline : id);
  const summary = d.definition || d.note || (d.salePrice != null ? `$${d.salePrice}（原价 $${d.normalPrice}）` : "") || d.desc || "";
  return { kind: d.kind || id, title: String(title).slice(0, 40), summary: String(summary).slice(0, 80), source: d.source || String(d.note || "").split("·")[0].trim() };
}

/** 并行拉全部栏目；任何一格失败只记 null，不拖垮整刊 */
async function gatherIssue(user) {
  const info = issueInfo();
  const ids = B.BOARDS.map((b) => b.id);
  const extra = user && user.quotes && user.quotes.length ? user.quotes : null;
  const tasks = ids.map((id) => boardData(id, false, new URLSearchParams()).then((d) => ({ id, d })).catch(() => ({ id, d: null })));
  tasks.push(needle().then((n) => ({ id: "needle", d: n })).catch(() => ({ id: "needle", d: null })));
  const results = await Promise.all(tasks);
  const boards = {}; const items = {};
  results.forEach((r) => { boards[r.id] = r.d; if (r.id !== "needle") items[r.id] = summarize(r.id, r.d); });
  const quote = QE.today(info.no, extra, user && user.id ? user.id : "global");
  boards.quote = Object.assign({}, quote); // 金句作为第 10 格随整刊下发
  // 登录读者：带上记忆（最近剪报）、偏好、心情与所选编辑人格；刊首语按用户分别落盘
  const ctx = { info, weather: boards.weather, items, needle: boards.needle, quote, prefs: user ? user.prefs : null, memory: user && USER ? USER.memoryOf(user) : null, mood: user ? user.mood.slice(-7) : null };
  // FOREWORD_WAIT=1：等到 AI 稿写完再返回（每日快照构建用），保证快照里的刊首语与版面同源
  const foreword = await ED.getForeword(ctx, user ? "u-" + user.id : "global", { persona: user && USER ? USER.PERSONAS[user.persona] || null : null, wait: process.env.FOREWORD_WAIT === "1" });
  return { issue: info, foreword, boards, needle: boards.needle, quote, generatedAt: Date.now() };
}

/* ---------------- 用户层（阶段 2 起接入；模块缺席时相关接口返回 501）---------------- */
let USER = null;
try { USER = require("./lib/user.js"); } catch (e) { console.warn("[user] 未加载：", e.message); }

/* ---------------- 路由 ---------------- */
const routes = [];
function route(method, pattern, handler) {
  const keys = [];
  const re = new RegExp("^" + pattern.replace(/:[a-zA-Z]+/g, (m) => { keys.push(m.slice(1)); return "([^/]+)"; }) + "$");
  routes.push({ method, re, keys, handler });
}
function ctxOf(req, res, url, m, keys) {
  const params = {};
  keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
  return { req, res, url, q: url.searchParams, params, cookies: parseCookies(req), ip: clientIp(req), body: null };
}

/* —— 系统与公开数据 —— */
route("GET", "/api/health", (c) => sendJSON(c.res, 200, { ok: true, name: "nebula-daily", runtime: "node", uptime: Math.round((Date.now() - START) / 1000), date: dateKey(), issue: issueInfo().no, ai: ED.configured(), user: !!USER }));
route("GET", "/api/boards", (c) => sendJSON(c.res, 200, { boards: B.BOARDS.map((b) => ({ id: b.id, num: b.num, title: b.title, source: b.source })) }));
// 正刊板块与副刊三榜共用 /api/board/<id>：cn / jp / us 是副刊榜单，其余是正刊九格（沿用两站原有路径）
route("GET", "/api/board/:id", async (c) => {
  const id = c.params.id;
  if (["cn", "jp", "us"].includes(id)) return sendJSON(c.res, 200, await musicBoard(id));
  if (id === "quote") { const me = await (USER ? USER.sessionUser(c) : Promise.resolve(null)); return sendJSON(c.res, 200, { ok: true, data: QE.today(issueInfo().no, me && me.quotes ? me.quotes : [], me ? me.id : "global") }); }
  const d = await boardData(id, c.q.get("fresh") === "1", c.q);
  sendJSON(c.res, 200, { ok: true, data: d });
});
route("GET", "/api/weather", async (c) => sendJSON(c.res, 200, { ok: true, data: await boardData("weather", false, c.q) }));
route("GET", "/api/image", async (c) => {
  // ?u= 是副刊封面白名单代理，?url= / ?kind= 是正刊的通用中转与 Bing/ACG 图
  if (c.q.get("u")) return sendJSON(c.res, 302, { ok: false, error: "请使用 /api/music/image" });
  return imageProxy(c.url, c.res);
});
route("GET", "/api/needle", async (c) => sendJSON(c.res, 200, await needle(c.q.get("lang"))));
route("GET", "/api/artist", async (c) => sendJSON(c.res, 200, await M.lookupArtist(c.q.get("name") || ""), { "Cache-Control": "public, max-age=1800" }));
route("GET", "/api/music/image", async (c) => {
  const target = M.normalizeImage(c.q.get("u") || "");
  if (!target) return sendJSON(c.res, 400, { error: "不支持的图片地址" });
  const { signal, clear } = H.timeoutSignal(9000);
  try {
    const up = await fetch(target, { signal, headers: { "user-agent": "Luozhen/1.0 (+https://github.com/Liu233jh/nebula-daily)" } });
    if (!up.ok) return sendJSON(c.res, 502, { error: "图片源 " + up.status });
    const buf = Buffer.from(await up.arrayBuffer());
    res200(c.res, up.headers.get("content-type") || "image/jpeg", buf, "public, max-age=86400, immutable");
  } finally { clear(); }
});
function res200(res, type, buf, cacheCtrl) { res.writeHead(200, { "Content-Type": type, "Content-Length": buf.length, "Cache-Control": cacheCtrl }); res.end(buf); }

/* —— 金句 —— */
route("GET", "/api/quotes", async (c) => {
  const me = await (USER ? USER.sessionUser(c) : Promise.resolve(null));
  const list = QE.all(me && me.quotes ? me.quotes : []);
  const filtered = QE.filter(list, { scope: c.q.get("scope") || "all", author: c.q.get("author") || "", theme: c.q.get("theme") || "", q: c.q.get("q") || "" });
  const p = QE.page(filtered, Number(c.q.get("page")) || 1, Number(c.q.get("size")) || 24);
  sendJSON(c.res, 200, Object.assign({ ok: true, authors: QE.counts(list, (x) => x.author), themes: QE.counts(list, (x) => x.themes) }, p));
});
route("GET", "/api/quote/today", async (c) => {
  const me = await (USER ? USER.sessionUser(c) : Promise.resolve(null));
  sendJSON(c.res, 200, { ok: true, data: QE.today(issueInfo().no, me && me.quotes ? me.quotes : [], me ? me.id : "global") });
});
route("GET", "/api/quote/random", async (c) => sendJSON(c.res, 200, { ok: true, data: QE.random([], c.q.get("exclude")) }));

/* —— 今日整刊 —— */
route("GET", "/api/issue/today", async (c) => {
  const me = await (USER ? USER.sessionUser(c) : Promise.resolve(null));
  const issue = await gatherIssue(me);
  if (!me) ARC.store(issue); // 公共版整刊落盘，供往期合订（登录读者的个性化版本不进档案）
  if (me && USER) { USER.applyPersonal(issue, me); issue.personal = true; }
  if (USER) USER.appendExtras(issue, me);
  sendJSON(c.res, 200, Object.assign({ ok: true }, issue));
});
route("GET", "/api/echo/usage", async (c) => sendJSON(c.res, 200, await ED.usage()));

/* —— 往期合订与站点统计 —— */
route("GET", "/api/archive", (c) => sendJSON(c.res, 200, { ok: true, month: c.q.get("month") || issueInfo().month, items: ARC.list(c.q.get("month")) }));
route("GET", "/api/stats", (c) => sendJSON(c.res, 200, Object.assign({ ok: true }, ARC.stats())));

/* —— 今日盲盒：按期号确定地解锁一个隐藏栏目 —— */
route("GET", "/api/box/today", async (c) => sendJSON(c.res, 200, Object.assign({ ok: true }, await BOX.today(issueInfo().no, issueInfo().date))));

/* —— 声音刊：朗读稿 + 按期号缓存的 wav（经 nebula-echo 计量）—— */
route("GET", "/api/audio/issue", async (c) => {
  // 朗读稿来自整刊（含登录读者自己的刊首语）；九格有缓存，代价很小
  const issue = await gatherIssue(await (USER ? USER.sessionUser(c) : Promise.resolve(null)));
  const meta = await AU.getAudio(issue, c.q.get("voice"), ED.configured() ? ED.ECHO_BASE : "");
  sendJSON(c.res, 200, Object.assign({ ok: true }, meta, meta.file ? { url: "/api/audio/file?voice=" + (meta.voice) } : {}));
});
route("GET", "/api/audio/file", async (c) => {
  const issue = await gatherIssue(null);
  const meta = await AU.getAudio(issue, c.q.get("voice"), ED.configured() ? ED.ECHO_BASE : "");
  if (!meta.file) return sendJSON(c.res, 503, { ok: false, error: "声音服务未配置或朗读稿过长", text: meta.text });
  const buf = await fs.promises.readFile(meta.file);
  res200(c.res, "audio/wav", buf, "public, max-age=86400");
});

/* —— 静态文件 —— */
function serveStatic(req, res, url) {
  let rel = decodeURIComponent(url.pathname);
  if (rel === "/") rel = "/index.html";
  const full = path.join(WEB_DIR, path.normalize(rel).replace(/^([/\\])+/, ""));
  if (!full.startsWith(WEB_DIR)) { res.writeHead(403); return res.end("Forbidden"); }
  fs.stat(full, (err, st) => {
    const send = (file, status) => fs.readFile(file, (e2, buf) => {
      if (e2) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Not found"); }
      const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
      res.writeHead(status, { "Content-Type": type, "Content-Length": buf.length, "Cache-Control": type.startsWith("text/html") ? "no-cache" : "public, max-age=60" });
      res.end(buf);
    });
    if (err || !st.isFile()) {
      if (path.extname(rel)) { res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }); return res.end("Not found"); }
      return send(path.join(WEB_DIR, "404.html"), 404);
    }
    send(full, 200);
  });
}

/* ---------------- 主入口 ---------------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://" + (req.headers.host || "localhost"));
  const p = url.pathname;
  try {
    if (p.startsWith("/api/")) {
      // 跨域：静态站（GitHub Pages）部署在另一个域名时，允许它带 cookie 调用；本地同域不影响
      const origin = req.headers.origin;
      if (origin) {
        const allow = !process.env.PUBLIC_ORIGIN || process.env.PUBLIC_ORIGIN.split(",").some((o) => o.trim() === origin);
        if (allow) { res.setHeader("Access-Control-Allow-Origin", origin); res.setHeader("Vary", "Origin"); res.setHeader("Access-Control-Allow-Credentials", "true"); }
      }
      if (req.method === "OPTIONS") {
        res.writeHead(204, { "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "600" });
        return res.end();
      }
      const m = routes.find((r) => r.method === req.method && r.re.test(p));
      if (m) {
        const hit = p.match(m.re);
        const c = ctxOf(req, res, url, hit, m.keys);
        if (["POST", "DELETE"].includes(req.method)) c.body = await readBody(req);
        return await m.handler(c);
      }
      // 用户层接口统一交给 lib/user.js 的路由表
      if (USER) {
        const h = USER.match(req.method, p);
        if (h) {
          const c = ctxOf(req, res, url, p.match(h.re), h.keys);
          if (["POST", "DELETE"].includes(req.method)) c.body = await readBody(req);
          return await h.handler(c);
        }
      }
      if (USER) return sendJSON(res, 404, { ok: false, error: "未知接口" });
      return sendJSON(res, 404, { ok: false, error: "未知接口" });
    }
    if (req.method !== "GET" && req.method !== "HEAD") { res.writeHead(405); return res.end("Method not allowed"); }
    return serveStatic(req, res, url);
  } catch (err) {
    return sendErr(res, err);
  }
});

server.listen(PORT, HOST, () => {
  console.log("星日报 running → http://localhost:" + PORT + "  (第 " + issueInfo().no + " 期)");
});

module.exports = { server, gatherIssue, boardData, needle, cache };
