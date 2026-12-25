/**
 * 星日报 · 云端用户层（Cloudflare Worker 版，接口占位）
 *
 * 与 Node 后端 lib/user.js 保持同一接口契约，前端只需把 ND_API_BASE 指到这个 Worker：
 *   POST /api/events        { type, board, extra }      权重：clip 2 · highlight 3 · dwell 1 · read-end 1 · skip -1
 *   GET  /api/memory                                    → { prefs, memory }
 *   GET  /api/clips           / DELETE /api/clips/:id   剪报夹
 *   POST /api/clips/sync      { items }                 本机剪报同步 → { count }
 *   GET  /api/health                                     → { ok, backend: "cloudflare-worker" }
 * 数据放 KV（wrangler.toml 里的 ND_USERS）；用户识别用 cookie 里的 nd_session（由任意登录层签发，这里不实现注册）。
 * 这一步只把接口留好、保证可运行；登录与密码不放进 Worker。
 */
const WEIGHTS = { clip: 2, highlight: 3, dwell: 1, "read-end": 1, skip: -1 };

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": "*" }, headers) });
}
function sessionOf(req) {
  const m = (/(?:^|;\s*)nd_session=([^;]+)/.exec(req.headers.get("cookie") || "") || [])[1];
  return m || null;
}
async function load(env, uid) {
  if (!env.ND_USERS || !uid) return null;
  const raw = await env.ND_USERS.get("u:" + uid);
  return raw ? JSON.parse(raw) : { id: uid, prefs: {}, clips: [], events: [] };
}
async function save(env, uid, u) {
  if (!env.ND_USERS || !uid) return;
  await env.ND_USERS.put("u:" + uid, JSON.stringify(u));
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, "");
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS" } });
    if (p === "/api/health") return json({ ok: true, backend: "cloudflare-worker", kv: !!env.ND_USERS });
    const uid = sessionOf(req);
    if (!uid) return json({ ok: false, error: "请先登录（缺少 nd_session 会话）" }, 401);

    if (p === "/api/events" && req.method === "POST") {
      const { type, board } = await req.json();
      if (!WEIGHTS[type]) return json({ ok: false, error: "未知事件类型 " + type }, 400);
      const u = await load(env, uid);
      if (board) u.prefs[board] = Math.max(0, (u.prefs[board] || 0) + WEIGHTS[type]);
      u.events = (u.events || []).concat({ type, board: board || null, at: Date.now() }).slice(-200);
      await save(env, uid, u);
      return json({ ok: true, prefs: u.prefs });
    }
    if (p === "/api/memory") {
      const u = await load(env, uid);
      return json({ prefs: u.prefs, memory: u.clips.slice(0, 5).map((k) => `${k.label}：${k.text}`) });
    }
    if (p === "/api/clips" && req.method === "GET") { const u = await load(env, uid); return json({ items: u.clips, count: u.clips.length }); }
    if (p === "/api/clips/sync" && req.method === "POST") {
      const { items } = await req.json();
      const u = await load(env, uid);
      const map = new Map(u.clips.map((k) => [k.id, k]));
      (items || []).forEach((k) => { if (k && k.id) map.set(k.id, k); });
      u.clips = Array.from(map.values());
      await save(env, uid, u);
      return json({ ok: true, count: u.clips.length });
    }
    const del = p.match(/^\/api\/clips\/([^/]+)$/);
    if (del && req.method === "DELETE") {
      const u = await load(env, uid);
      u.clips = u.clips.filter((k) => k.id !== del[1]);
      await save(env, uid, u);
      return json({ ok: true, count: u.clips.length });
    }
    return json({ ok: false, error: "接口尚未实现：" + p }, 501);
  }
};
