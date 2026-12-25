#!/usr/bin/env node
/**
 * 构建静态站（GitHub Pages 用）：把 apps/web 拷到 dist/，并烤进一份今天的整刊快照 snapshot.json。
 * 静态站没有后端：正刊九格、刊首语、金句、副刊条读快照；其余功能提示"需连接后端"。
 * 用法：npm run build:static   （可用 PUBLIC_API_BASE=https://... 让静态站连到真实后端）
 */
"use strict";
const fs = require("fs");
const path = require("path");
const os = require("os");
const http = require("http");
const { spawn } = require("child_process");

const ROOT = path.join(__dirname, "..");
const DIST = path.join(ROOT, "dist");

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name), d = path.join(dst, name);
    const st = fs.statSync(s);
    if (st.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d);
  }
}
function getJSON(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let b = ""; res.on("data", (c) => b += c); res.on("end", () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error("非 JSON: " + b.slice(0, 80))); } }); }).on("error", reject);
  });
}

(async () => {
  const port = 18500 + Math.floor(Math.random() * 400);
  // 本地手跑：不带任何模型配置，快照里的刊首语是规则模板版（同样基于当日真实栏目，确定性且不耗额度）
  // GitHub Actions 每日构建：带 LLM_API_URL / LLM_API_KEY（Secrets），等待 AI 稿落盘后再取整刊；AI 稿未通过事实核对时自动保留模板
  const useAI = !!(process.env.LLM_API_URL && process.env.LLM_API_KEY) || !!process.env.ECHO_API_URL;
  const env = Object.assign({}, process.env, { PORT: String(port), ECHO_API_URL: process.env.ECHO_API_URL || "", FOREWORD_WAIT: useAI ? "1" : "" });
  if (!useAI) { delete env.ECHO_API_URL; delete env.LLM_API_URL; delete env.LLM_API_KEY; }
  const child = spawn(process.execPath, [path.join(ROOT, "apps/server/server.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
  let log = ""; child.stdout.on("data", (c) => log += c); child.stderr.on("data", (c) => log += c);
  const base = "http://127.0.0.1:" + port;
  let issue = null;
  try {
    for (let i = 0; i < 60 && !issue; i++) {
      try { const h = await getJSON(base + "/api/health"); if (h.ok) issue = await getJSON(base + "/api/issue/today"); } catch (e) { await new Promise((r) => setTimeout(r, 300)); }
    }
  } finally { child.kill(); }
  if (!issue) { console.error("取整刊失败：\n" + log.slice(-800)); process.exit(1); }
  const ok = Object.keys(issue.boards).filter((k) => issue.boards[k]);
  console.log("整刊快照：第 " + issue.issue.no + " 期，" + ok.length + "/10 格有数据，刊首语 " + issue.foreword.source + (issue.foreword.refs && issue.foreword.refs.length ? "（命中当日事实：" + issue.foreword.refs.map((r) => r.tag).join("、") + "）" : ""));

  fs.rmSync(DIST, { recursive: true, force: true });
  copyDir(path.join(ROOT, "apps/web"), DIST);
  fs.writeFileSync(path.join(DIST, "snapshot.json"), JSON.stringify(Object.assign({ builtAt: new Date().toISOString() }, issue)));
  fs.writeFileSync(path.join(DIST, "assets/js/config.js"), "window.ND_API_BASE = " + JSON.stringify(process.env.PUBLIC_API_BASE || "") + ";\n");
  fs.copyFileSync(path.join(ROOT, ".nojekyll"), path.join(DIST, ".nojekyll"));
  console.log("静态站已输出到 dist/");
})().catch((e) => { console.error(e); process.exit(1); });
