/**
 * 星日报 · 用户层（阶段 2）
 * 零依赖：账号（scrypt + 会话 cookie）、云端剪报夹、偏好权重与版面重排、行为回流、
 * 编辑人格与记忆、我的金句、心情记录（阶段 4 用）、时光胶囊（阶段 4 用）。
 * 数据落在 apps/server/data/users.json（可用 ND_DATA_DIR 重定向，测试用沙盒）。
 */
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const DATA_DIR = process.env.ND_DATA_DIR || path.join(__dirname, "..", "data");
const FILE = path.join(DATA_DIR, "users.json");
const SESSION_DAYS = 30;
const COOKIE = "nd_session";
const PERSONAS = {
  default: { key: "default", name: "星野", style: "克制、温暖，偶尔带一点不刻薄的幽默" },
  serious: { key: "serious", name: "星野", style: "严谨、简洁，像一位老派主编，不抒情" },
  witty: { key: "witty", name: "星野", style: "毒舌但不刻薄，爱用反问和冷幽默" },
  literary: { key: "literary", name: "星野", style: "文艺，多意象，句子有节奏感" }
};
const WEIGHTS = { clip: 2, highlight: 3, dwell: 1, "read-end": 1, skip: -1 };

let db = null;
let saveTimer = null;
const loginAttempts = new Map(); // ip -> [{t}]

function load() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { db = { users: {}, sessions: {} }; }
  db.users = db.users || {}; db.sessions = db.sessions || {};
  return db;
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
      const tmp = FILE + ".tmp";
      fs.writeFileSync(tmp, JSON.stringify(db));
      fs.renameSync(tmp, FILE);
    } catch (e) { console.warn("[user] 保存失败：", e.message); }
  }, 200);
}
function now() { return Date.now(); }
function hashPass(pass, salt) { return crypto.scryptSync(String(pass), salt, 32).toString("hex"); }
function newSalt() { return crypto.randomBytes(16).toString("hex"); }
function token() { return crypto.randomBytes(32).toString("hex"); }
function httpErr(status, msg) { const e = new Error(msg); e.status = status; return e; }
function str(v, max) { return String(v == null ? "" : v).trim().slice(0, max); }
function avatar(name) { // 不用外部服务：按名字生成一个稳定的 SVG data URI 头像色块
  const h = crypto.createHash("md5").update(name).digest("hex");
  const hue = parseInt(h.slice(0, 4), 16) % 360;
  return "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="hsl(${hue},45%,38%)"/><text x="32" y="41" font-size="26" text-anchor="middle" fill="#fff" font-family="serif">${name.slice(0, 1)}</text></svg>`);
}

/* ---------------- 会话 ---------------- */
function sessionUser(c) {
  const d = load();
  const t = c.cookies[COOKIE];
  if (!t) return null;
  const s = d.sessions[t];
  if (!s) return null;
  if (s.exp < now()) { delete d.sessions[t]; save(); return null; }
  return d.users[s.uid] || null;
}
function publicUser(u) {
  if (!u) return null;
  return { id: u.id, name: u.name, avatar: avatar(u.name), persona: u.persona || "default", clips: u.clips.length, prefs: u.prefs, created: u.created };
}
function setCookie(c, t, maxAge) {
  const secure = String(c.req.headers["x-forwarded-proto"] || "") === "https" ? "; Secure" : "";
  c.res.setHeader("Set-Cookie", `${COOKIE}=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}
function requireUser(c) {
  const u = sessionUser(c);
  if (!u) throw httpErr(401, "请先登录");
  return u;
}
function rateLimited(ip) {
  const arr = (loginAttempts.get(ip) || []).filter((x) => now() - x < 10 * 60 * 1000);
  loginAttempts.set(ip, arr);
  return arr.length >= 20;
}
function touchAttempt(ip) { const arr = loginAttempts.get(ip) || []; arr.push(now()); loginAttempts.set(ip, arr); }

/* ---------------- 偏好 / 记忆 ---------------- */
function bump(u, board, type) {
  if (!board || !WEIGHTS[type]) return;
  u.prefs[board] = Math.max(0, (u.prefs[board] || 0) + WEIGHTS[type]);
}
function memoryOf(u) {
  // 给编辑部的记忆：最近 5 条剪报的标题（跨日才提"昨天"），由 editorial 决定措辞
  return u.clips.slice(0, 5).map((k) => `${k.label}：${k.text}`);
}
/** 把偏好重排写进整刊：权重高的栏目往前，权重相同保持原顺序； needle / quote 不参与 */
function applyPersonal(issue, me) {
  if (!me || !issue || !issue.boards) return;
  const ids = Object.keys(issue.boards).filter((id) => id !== "needle" && id !== "quote");
  const w = (id) => me.prefs[id] || 0;
  const sorted = ids.slice().sort((a, b) => w(b) - w(a));
  if (sorted.some((id, i) => w(id) > 0)) issue.order = sorted;
}
function appendExtras(issue, me) {
  if (!issue) return;
  issue.persona = me ? PERSONAS[me.persona] || PERSONAS.default : PERSONAS.default;
}

/* ---------------- 路由表 ---------------- */
const routes = [];
function route(method, pattern, handler) {
  const keys = [];
  const re = new RegExp("^" + pattern.replace(/:[a-zA-Z]+/g, (m) => { keys.push(m.slice(1)); return "([^/]+)"; }) + "$");
  routes.push({ method, re, keys, handler });
}
function match(method, p) { return routes.find((r) => r.method === method && r.re.test(p)) || null; }
function json(c, status, payload) {
  const body = JSON.stringify(payload);
  c.res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(body), "Cache-Control": "no-store" });
  c.res.end(body);
}

/* —— 账号 —— */
route("POST", "/api/auth/register", (c) => {
  const name = str(c.body.name, 24), pass = String(c.body.pass || "");
  if (name.length < 2) throw httpErr(400, "昵称至少 2 个字");
  if (pass.length < 6) throw httpErr(400, "密码至少 6 位");
  const d = load();
  if (Object.values(d.users).some((u) => u.name === name)) throw httpErr(400, "这个昵称已被使用");
  const salt = newSalt();
  const u = { id: "u-" + crypto.randomBytes(6).toString("hex"), name, salt, hash: hashPass(pass, salt), created: now(), persona: "default", prefs: {}, clips: [], quotes: [], mood: [], capsules: [], events: [] };
  d.users[u.id] = u;
  const t = token();
  d.sessions[t] = { uid: u.id, exp: now() + SESSION_DAYS * 86400 * 1000 };
  save();
  setCookie(c, t, SESSION_DAYS * 86400);
  json(c, 201, { ok: true, user: publicUser(u) });
});
route("POST", "/api/auth/login", (c) => {
  if (rateLimited(c.ip)) throw httpErr(429, "尝试次数过多，请稍后再试");
  touchAttempt(c.ip);
  const name = str(c.body.name, 24), pass = String(c.body.pass || "");
  const d = load();
  const u = Object.values(d.users).find((x) => x.name === name);
  if (!u || hashPass(pass, u.salt) !== u.hash) throw httpErr(401, "昵称或密码不对");
  const t = token();
  d.sessions[t] = { uid: u.id, exp: now() + SESSION_DAYS * 86400 * 1000 };
  save();
  setCookie(c, t, SESSION_DAYS * 86400);
  json(c, 200, { ok: true, user: publicUser(u) });
});
route("POST", "/api/auth/logout", (c) => {
  const d = load(); const t = c.cookies[COOKIE];
  if (t && d.sessions[t]) { delete d.sessions[t]; save(); }
  setCookie(c, "", 0);
  json(c, 200, { ok: true });
});
route("GET", "/api/auth/me", (c) => json(c, 200, { ok: true, user: publicUser(sessionUser(c)) }));

/* —— 云端剪报夹：只增不覆盖，按 id 去重 —— */
route("POST", "/api/clips/sync", (c) => {
  const u = requireUser(c);
  const items = Array.isArray(c.body.items) ? c.body.items.slice(0, 300) : [];
  let added = 0;
  items.forEach((raw) => {
    if (!raw || !raw.id) return;
    const id = str(raw.id, 120);
    if (u.clips.some((k) => k.id === id)) return;
    u.clips.unshift({ id, label: str(raw.label, 40), board: str(raw.board, 20), at: str(raw.at, 20), img: /^https?:\/\//.test(raw.img || "") ? str(raw.img, 300) : "", text: str(raw.text, 200) });
    added++;
  });
  u.clips = u.clips.slice(0, 300);
  save();
  json(c, 200, { ok: true, count: u.clips.length, added, items: u.clips });
});
route("GET", "/api/clips", (c) => { const u = requireUser(c); json(c, 200, { ok: true, items: u.clips, count: u.clips.length }); });
route("DELETE", "/api/clips/:id", (c) => {
  const u = requireUser(c);
  const before = u.clips.length;
  u.clips = u.clips.filter((k) => k.id !== c.params.id);
  save();
  json(c, 200, { ok: true, count: u.clips.length, removed: before - u.clips.length });
});
route("GET", "/api/clips/count", (c) => { const u = sessionUser(c); json(c, 200, { ok: true, count: u ? u.clips.length : 0 }); });

/* —— 行为回流：clip / highlight / dwell / read-end / skip —— */
route("POST", "/api/events", (c) => {
  const u = requireUser(c);
  const type = str(c.body.type, 20), board = str(c.body.board, 20) || null;
  if (!WEIGHTS[type]) throw httpErr(400, "未知事件类型");
  bump(u, board, type);
  u.events.unshift({ t: now(), type, board, issue: Number(c.body.issue) || null });
  u.events = u.events.slice(0, 500);
  save();
  json(c, 200, { ok: true, prefs: u.prefs });
});

/* —— 编辑人格 / 记忆 —— */
route("POST", "/api/persona", (c) => {
  const u = requireUser(c);
  const key = str(c.body.persona, 20);
  if (!PERSONAS[key]) throw httpErr(400, "没有这位编辑");
  u.persona = key; save();
  json(c, 200, { ok: true, persona: PERSONAS[key] });
});
route("GET", "/api/persona", (c) => json(c, 200, { ok: true, list: Object.values(PERSONAS), current: (sessionUser(c) || {}).persona || "default" }));
route("GET", "/api/memory", (c) => { const u = requireUser(c); json(c, 200, { ok: true, memory: memoryOf(u), prefs: u.prefs }); });

/* —— 我的金句 —— */
route("GET", "/api/quotes/mine", (c) => { const u = requireUser(c); json(c, 200, { ok: true, items: u.quotes }); });
route("POST", "/api/quotes/mine", (c) => {
  const u = requireUser(c);
  const text = str(c.body.text, 200), author = str(c.body.author, 40) || "我", source = str(c.body.source, 60) || "手记";
  if (text.length < 4) throw httpErr(400, "金句太短了");
  const q = { id: "me-" + crypto.randomBytes(5).toString("hex"), origin: "mine", text, author, source, themes: ["手记"], featured: false, note: "", at: now() };
  u.quotes.unshift(q); u.quotes = u.quotes.slice(0, 200); save();
  json(c, 201, { ok: true, item: q });
});
route("DELETE", "/api/quotes/mine/:id", (c) => {
  const u = requireUser(c);
  u.quotes = u.quotes.filter((q) => q.id !== c.params.id); save();
  json(c, 200, { ok: true, items: u.quotes });
});

/* —— 心情记录（阶段 4 情绪星图的数据源）—— */
route("POST", "/api/mood", (c) => {
  const u = requireUser(c);
  const score = Math.min(5, Math.max(1, Number(c.body.score) || 3));
  const text = str(c.body.text, 100);
  const day = new Date(now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  u.mood = u.mood.filter((m) => m.day !== day); // 同一天只留最后一条
  u.mood.push({ day, score, text, at: now() });
  save();
  json(c, 200, { ok: true, today: { day, score, text } });
});
route("GET", "/api/mood", (c) => {
  const u = requireUser(c);
  const month = str(c.q.get("month"), 7) || new Date(now() + 8 * 3600 * 1000).toISOString().slice(0, 7);
  json(c, 200, { ok: true, month, items: u.mood.filter((m) => m.day.startsWith(month)) });
});

/* —— 时光胶囊：给 N 天后的自己留一句话，到期出现在头版 —— */
route("POST", "/api/capsules", (c) => {
  const u = requireUser(c);
  const text = str(c.body.text, 200);
  const days = Math.min(365, Math.max(1, Number(c.body.days) || 30));
  if (text.length < 2) throw httpErr(400, "写点什么吧");
  const unlock = new Date(now() + 8 * 3600 * 1000 + days * 86400 * 1000).toISOString().slice(0, 10);
  const cap = { id: "c-" + crypto.randomBytes(5).toString("hex"), text, days, unlock, at: now(), opened: false };
  u.capsules.push(cap); u.capsules = u.capsules.slice(-50); save();
  json(c, 201, { ok: true, item: cap });
});
route("GET", "/api/capsules", (c) => {
  const u = requireUser(c);
  const today = new Date(now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const due = u.capsules.filter((k) => !k.opened && k.unlock <= today);
  if (due.length) { due.forEach((k) => { k.opened = true; }); save(); }
  json(c, 200, { ok: true, today, due, pending: u.capsules.filter((k) => k.unlock > today).sort((a, b) => a.unlock.localeCompare(b.unlock)), past: u.capsules.filter((k) => k.opened && !due.includes(k)).slice(-20) });
});

module.exports = { sessionUser, applyPersonal, appendExtras, memoryOf, match, PERSONAS, WEIGHTS, routes, route, json, requireUser, db: load, _file: FILE };
// 双人合刊（原型）复用这里的路由表与会话工具；放在 exports 之后，避免循环引用拿到空对象
try { require("./duo.js").routes(route); } catch (e) { console.warn("[duo] 未加载：", e.message); }
