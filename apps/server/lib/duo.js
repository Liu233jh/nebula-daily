/**
 * 双人合刊（原型）：A 生成邀请码，B 输入后绑定；两人共同的栏目收藏 = 「共同星点」。
 * 只共享栏目名与金句，不共享剪报正文。周末（周六/日）才生成「双人特刊」标题，其余日子显示预览。
 */
"use strict";
const crypto = require("crypto");
const PAIR = { list: [] }; // 进程内保存，重启即失（原型阶段）

function pairOf(user) { return PAIR.list.find((p) => p.a === user.id || p.b === user.id) || null; }

function routes(route) {
  const USER = require("./user.js");
  route("POST", "/api/duo/invite", (c) => {
    const u = USER.requireUser(c);
    let p = pairOf(u);
    if (p) return USER.json(c, 200, { ok: true, code: p.code, paired: !!(p.a && p.b) });
    let code; do { code = crypto.randomBytes(3).toString("hex").toUpperCase(); } while (PAIR.list.some((x) => x.code === code));
    PAIR.list.push({ code, a: u.id, b: null, at: Date.now() });
    USER.json(c, 200, { ok: true, code });
  });
  route("POST", "/api/duo/join", (c) => {
    const u = USER.requireUser(c);
    const code = String(c.body.code || "").trim().toUpperCase();
    const p = PAIR.list.find((x) => x.code === code);
    if (!p) return USER.json(c, 404, { ok: false, error: "邀请码不对" });
    if (p.a === u.id || p.b === u.id) return USER.json(c, 200, { ok: true, code });
    if (p.b) return USER.json(c, 400, { ok: false, error: "这个邀请码已经被用过了" });
    p.b = u.id; USER.json(c, 200, { ok: true, code });
  });
  route("GET", "/api/duo", (c) => {
    const u = USER.requireUser(c);
    const p = pairOf(u);
    if (!p) return USER.json(c, 200, { ok: true, paired: false });
    if (!p.a || !p.b) return USER.json(c, 200, { ok: true, paired: false, code: p.code });
    const db = USER.db();
    const A = db.users[p.a], B = db.users[p.b];
    const me = A.id === u.id ? A : B, other = A.id === u.id ? B : A;
    const boards = (x) => Array.from(new Set((x.clips || []).map((k) => k.board).filter(Boolean)));
    const common = boards(me).filter((b) => boards(other).includes(b));
    const quoteA = (A.quotes || [])[0], quoteB = (B.quotes || [])[0];
    const day = new Date(Date.now() + 8 * 3600 * 1000).getUTCDay();
    const weekend = day === 0 || day === 6;
    USER.json(c, 200, {
      ok: true, paired: true, code: p.code,
      other: { name: other.name },
      common, mine: boards(me), theirs: boards(other),
      quotes: [quoteA, quoteB].filter(Boolean).map((q) => ({ text: q.text, author: q.author })),
      weekend,
      title: weekend ? `双人特刊 · ${A.name} 与 ${B.name} 的共同星点` : "周末特刊预览（周六、周日生成）"
    });
  });
}

module.exports = { routes, PAIR };
