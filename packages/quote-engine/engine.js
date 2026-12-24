/**
 * 星日报 · 金句引擎（packages/quote-engine）
 *
 * 只借鉴春物语录站的结构与筛选方法（数据字段、出处分级、按角色/主题/关键词筛选、
 * URL 同步状态），代码全部重写为不依赖框架的纯函数，前后端都能用。
 *
 * 为什么"每日一句"按期号确定性抽取：同一天所有人打开看到的都是同一句，才能"合订"
 * 与"分享"；换一天自动换一句，不需要存状态。
 */
"use strict";

const { Q } = require("./quotes.js");

/** 公版库 + 用户自建语录合并成统一列表。用户语录带 origin:"mine" */
function all(extra) {
  const pub = Q.map((q, i) => ({ id: "q" + String(i + 1).padStart(4, "0"), origin: "public", author: q.a || "", source: q.s, themes: q.th || [], featured: !!q.f, note: q.n || "", text: q.t }));
  const mine = (extra || []).map((q) => ({ id: q.id, origin: "mine", author: q.author || "我", source: q.source || "", themes: q.themes || [], featured: false, note: q.note || "", text: q.text, at: q.at }));
  return pub.concat(mine);
}

/** 简单稳定的字符串散列，用来把期号 + 盐变成下标 */
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 筛选：scope=featured|all|mine|public, author, theme, q(关键词), page, size */
function filter(list, st) {
  const s = st || {};
  const kw = String(s.q || "").trim().toLowerCase();
  return list.filter((it) => {
    if (s.scope === "featured" && !it.featured) return false;
    if (s.scope === "mine" && it.origin !== "mine") return false;
    if (s.scope === "public" && it.origin === "mine") return false;
    if (s.author && it.author !== s.author) return false;
    if (s.theme && !it.themes.includes(s.theme)) return false;
    if (kw && !(it.text.toLowerCase().includes(kw) || it.author.toLowerCase().includes(kw) || it.source.toLowerCase().includes(kw))) return false;
    return true;
  });
}

function page(items, p, size) {
  const n = size || 24;
  const cur = Math.max(1, p || 1);
  return { items: items.slice((cur - 1) * n, cur * n), total: items.length, page: cur, pages: Math.max(1, Math.ceil(items.length / n)) };
}

function counts(list, key) {
  const m = {};
  list.forEach((it) => {
    const v = key(it);
    (Array.isArray(v) ? v : [v]).forEach((x) => { if (x) m[x] = (m[x] || 0) + 1; });
  });
  return m;
}

/** 每日一句：期号确定 → 精选池里抽一句；没有精选就退回全库 */
function today(no, extra, salt) {
  const list = all(extra);
  const pool = list.filter((q) => q.featured);
  const base = pool.length ? pool : list;
  const idx = hash(String(no) + "|" + (salt || "nebula")) % base.length;
  return Object.assign({ issue: no }, base[idx]);
}

/** 随机一句（换一句），排除当前这句 */
function random(extra, excludeId) {
  const pool = all(extra).filter((q) => q.featured && q.id !== excludeId);
  return pool[Math.floor(Math.random() * pool.length)];
}

module.exports = { all, filter, page, counts, today, random, hash };
