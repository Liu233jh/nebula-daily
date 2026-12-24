/**
 * 往期合订：每天的整刊（去掉个性化）落一份到 data/issues/<date>.json，供往期页与合订 PDF 使用。
 * 另提供站点统计（聚合数，不含个人信息）。
 */
"use strict";
const fs = require("fs");
const path = require("path");

const DATA_DIR = process.env.ND_DATA_DIR || path.join(__dirname, "..", "data");
const ISSUE_DIR = path.join(DATA_DIR, "issues");

function store(issue) {
  try {
    fs.mkdirSync(ISSUE_DIR, { recursive: true });
    const pub = { issue: issue.issue, foreword: issue.foreword, quote: issue.quote, needle: issue.needle, items: {}, generatedAt: issue.generatedAt };
    // 九格只留可长期保存的摘要（图片地址会过期，不进档案）
    Object.keys(issue.boards || {}).forEach((id) => {
      const b = issue.boards[id]; if (!b) return;
      pub.items[id] = { kind: b.kind, title: b.title, headline: b.headline, word: b.word, definition: b.definition, name: b.name, artist: b.artist, temp: b.temp, desc: b.desc, text: b.text, source: b.source || b.note || "" };
    });
    const file = path.join(ISSUE_DIR, issue.issue.date + ".json");
    fs.writeFileSync(file + ".tmp", JSON.stringify(pub));
    fs.renameSync(file + ".tmp", file);
  } catch (e) { console.warn("[archive] 落盘失败：", e.message); }
}

function list(month) {
  let files = [];
  try { files = fs.readdirSync(ISSUE_DIR).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)); } catch (e) { return []; }
  if (month) files = files.filter((f) => f.startsWith(month));
  return files.sort().reverse().map((f) => { try { return JSON.parse(fs.readFileSync(path.join(ISSUE_DIR, f), "utf8")); } catch (e) { return null; } }).filter(Boolean);
}

function stats(userModule) {
  let users = { total: 0, clips: 0, events: 0 };
  try {
    const db = JSON.parse(fs.readFileSync(path.join(DATA_DIR, "users.json"), "utf8"));
    const us = Object.values(db.users || {});
    users.total = us.length;
    users.clips = us.reduce((n, u) => n + (u.clips || []).length, 0);
    users.events = us.reduce((n, u) => n + (u.events || []).length, 0);
  } catch (e) { /* 没有用户文件 */ }
  let issues = 0; try { issues = fs.readdirSync(ISSUE_DIR).length; } catch (e) { /* 还没有档案 */ }
  let ai = 0; try { ai = fs.readdirSync(path.join(DATA_DIR, "forewords")).filter((f) => /^global-/.test(f)).length; } catch (e) { /* 还没有刊首语 */ }
  return { issues, users, forewords: ai, since: "2026-01-01" };
}

module.exports = { store, list, stats, ISSUE_DIR };
