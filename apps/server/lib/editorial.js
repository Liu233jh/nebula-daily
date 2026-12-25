/**
 * 星日报 · AI 编辑部
 *
 * 平移自 nebula-echo/app.py 的思路：密钥只在 echo 服务端、调用必计量、累计到上限锁死。
 * 本服务不持有 DeepSeek Key，只持有 echo 的地址；计量仍由 echo 账本负责，这里再加两道闸：
 *   1. 同一天只生成一次（结果落盘 data/forewords/<日期>.json，之后直接读）
 *   2. 日上限 AI_DAILY_LIMIT，防止被刷爆
 *
 * 为什么"先出模板、后台再生成"：echo 跑在免费档，冷启动要 30–60 秒，不能让读者等。
 * 第一次打开当天刊物时立即返回规则模板刊首语，同时后台发起生成；几秒后前端再拉一次
 * 就能拿到 AI 版。任何一步失败都退回模板，绝不白屏。
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { dateKey } = require("../../../packages/shared/issue.js");

const ECHO = (process.env.ECHO_API_URL || "").replace(/\/+$/, "");
/* 第二条通道（GitHub Actions 用）：任意 OpenAI 兼容接口，形如 https://api.xxx.com/v1，密钥只放在 Secrets */
const LLM = { url: (process.env.LLM_API_URL || "").replace(/\/+$/, ""), key: process.env.LLM_API_KEY || "", model: process.env.LLM_MODEL || "" };
const WAIT_MS = Number(process.env.FOREWORD_WAIT_MS || 90000);
const DAY_LIMIT = Number(process.env.AI_DAILY_LIMIT || 40);
const DATA_DIR = process.env.ECHO_DATA_DIR || path.join(__dirname, "..", "data"); // apps/server/data（.gitignore 已忽略）；测试可用沙盒目录
const FORE_DIR = path.join(DATA_DIR, "forewords");
const AI_TIMEOUT_MS = Number(process.env.AI_TIMEOUT_MS || 75000);

function readJSON(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return fallback; }
}
function writeJSON(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 0));
  fs.renameSync(tmp, file);
}

const EDITOR = { name: "星野", title: "主编" };

/* ---------- 规则模板刊首语（降级用，也是 AI 不可用时的正式版面）---------- */

const WARM = ["晴", "晴间多云"];
const GLOOM = ["阴天", "有雨", "小雨", "大雨", "雷雨", "雨夹雪", "有雾"];
const COLD = ["降雪", "大雪", "小雨", "雨夹雪", "阴天"];

function weatherTone(desc, temp) {
  const d = desc || "";
  if (/雪/.test(d)) return "snow";
  if (/雨/.test(d)) return "rain";
  if (/雷/.test(d)) return "storm";
  if (/雾/.test(d)) return "fog";
  if (/晴/.test(d)) return "clear";
  if (/阴/.test(d)) return "gloomy";
  return "cloudy";
}

/** 用真实栏目数据拼一段 150–250 字的刊首语；缺哪个栏目就跳过哪句，不编 */
function templateForeword(ctx) {
  const { info, weather, items, needle, quote } = ctx;
  const tone = weatherTone(weather && weather.desc, weather && weather.temp);
  const city = (weather && weather.city) || "你那里";
  const desc = weather && weather.desc ? weather.desc : "";
  const temp = weather && weather.temp != null ? weather.temp + "°" : "";
  const wx = [desc, temp].filter(Boolean).join("，");
  const mainId = ["anime", "deal", "word", "pet"].find((id) => items[id]) || null;
  const main = mainId ? Object.assign({ id: mainId }, items[mainId]) : null;
  const lines = [];
  const opener = {
    clear: `第 ${info.no} 期。${city}今天${wx || "天气未知"}，天色干净，适合把这一版从头读到尾。`,
    rain: `第 ${info.no} 期。${city}今天${wx}，窗外有雨声的话，正好把这一版当作屋檐。`,
    storm: `第 ${info.no} 期。${city}今天${wx}，出门前多看一眼天气格，报纸可以先留在桌上。`,
    snow: `第 ${info.no} 期。${city}今天${wx}，雪天的版面读起来慢一点，没关系。`,
    fog: `第 ${info.no} 期。${city}今天${wx}，看不清的地方，让报纸替你看。`,
    gloomy: `第 ${info.no} 期。${city}今天${wx}，天色偏沉，纸面留了一点亮。`,
    cloudy: `第 ${info.no} 期。${city}今天${wx}，不冷不热的一天，刚好读报。`
  }[tone];
  lines.push(opener);
  // 阶段 2：有记忆与心情时，刊物先"惦记"一句读者，再进入版面（模板版只做克制的提示；AI 版由提示词发挥）
  const mem = (ctx.memory || [])[0];
  if (mem) lines.push(`上次你剪下了${mem}，今天那一格还排在版上。`);
  const mood = (ctx.mood || []).slice(-1)[0];
  if (mood && mood.score <= 2) lines.push(`昨天你留下的那句「${String(mood.text).slice(0, 24)}${mood.text.length > 24 ? "…" : ""}」，今天记得轻一点。`);
  if (main) {
    const head = main.id === "anime" ? `头条格排的是《${main.title}》` : main.id === "deal" ? `头条格排的是《${main.title}》的折扣` : main.id === "word" ? `头条格是单词「${main.word}」` : `头条格留给了今天的萌宠`;
    lines.push(`${head}${main.source ? "，数据来自 " + main.source : ""}。`);
  }
  if (needle && needle.name) lines.push(`副刊今日针落在了《${needle.name}》，${needle.artist || ""}的这首，可以边读边听。`);
  if (quote && quote.text) lines.push(`最后一句留给金句栏：「${quote.text}」——${quote.author || quote.source}。`);
  lines.push("读完即可，明天再见。");
  const text = lines.join("");
  return text.length > 260 ? text.slice(0, 258) + "……" : text;
}

/* ---------- 调用模型：优先 OpenAI 兼容接口（LLM_API_URL），否则走 echo（SSE 流式，只取正文）---------- */

async function chat(messages, opts) {
  if (LLM.url && LLM.key) return openaiChat(messages, opts);
  return echoChat(messages, opts);
}
async function openaiChat(messages, opts) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), (opts && opts.timeoutMs) || AI_TIMEOUT_MS);
  try {
    const res = await fetch(LLM.url + "/chat/completions", {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + LLM.key },
      body: JSON.stringify({ model: LLM.model || "deepseek-chat", messages, max_tokens: 600, temperature: 0.7 })
    });
    if (!res.ok) { const t = await res.text(); throw new Error("llm " + res.status + " " + t.slice(0, 120)); }
    const j = await res.json();
    // 排查用：只记接口主机与模型名（不含密钥）
    console.error("[editorial] llm " + new URL(LLM.url).host + " model=" + (j.model || LLM.model || "?") + " finish=" + (j.choices && j.choices[0] && j.choices[0].finish_reason));
    return { text: String(j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content || "").trim(), usage: j.usage || null };
  } finally { clearTimeout(timer); }
}

async function echoChat(messages, opts) {
  if (!ECHO) throw new Error("未配置 ECHO_API_URL");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), (opts && opts.timeoutMs) || AI_TIMEOUT_MS);
  try {
    const res = await fetch(ECHO + "/api/chat", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages, max_tokens: 600 })
    });
    if (!res.ok) {
      const t = await res.text();
      const err = new Error("echo " + res.status + " " + t.slice(0, 120));
      err.status = res.status;
      throw err;
    }
    let text = "", usage = null;
    const decoder = new TextDecoder();
    let buf = "";
    // 按 chunk 读、按行拆；SSE 每行 "data: {...}" 或 "data: [DONE]"
    for await (const chunk of res.body) {
      buf += decoder.decode(chunk, { stream: true });
      let idx;
      while ((idx = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (payload === "[DONE]") continue;
        try {
          const j = JSON.parse(payload);
          const delta = j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content;
          if (delta) text += delta;
          if (j.usage) usage = j.usage;
        } catch (e) { /* 非 JSON 的帧忽略 */ }
      }
    }
    return { text: text.trim(), usage };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- 事实核对：刊首语必须落在当天真实栏目上 ----------
 * 从当日数据里抽出可核对的事实（标题 / 单词 / 落针曲名 / 金句 / 城市天气），
 * AI 稿至少要命中 MIN_HITS 条，否则退回模板并把原因记进落盘文件，方便事后查证。 */
const MIN_HITS = 2;
const BOARD_NAMES = { weather: "天气", pet: "萌宠", joke: "冷笑话", buzz: "热搜", word: "单词", anime: "番剧", deal: "特惠", meme: "表情包", advice: "建议" };
function factsOf(ctx) {
  const f = [];
  const { weather, items, needle, quote } = ctx;
  const push = (tag, s) => { s = String(s || "").trim(); if (s && s.length >= 2) f.push({ tag, text: s.slice(0, 40) }); };
  if (weather) { push("weather.city", weather.city); push("weather.desc", weather.desc); if (weather.temp != null) push("weather.temp", weather.temp + "°"); }
  Object.keys(items || {}).forEach((id) => { const it = items[id] || {}; push(id + ".title", it.title || it.headline || it.name || it.word); });
  push("needle", needle && needle.name);
  push("quote", quote && quote.text);
  return f;
}
function checkGrounded(text, ctx) {
  const refs = [];
  factsOf(ctx).forEach((f) => {
    if (!text.includes(f.text)) return;
    // 同一 tag 只记一次
    if (!refs.some((r) => r.tag === f.tag)) refs.push(f);
  });
  const need = Math.min(MIN_HITS, factsOf(ctx).length);
  return { ok: refs.length >= need, refs, need };
}

function buildPrompt(ctx, persona) {
  const { info, weather, items, needle, quote, prefs, memory } = ctx;
  const brief = Object.keys(items).map((id) => `- ${BOARD_NAMES[id] || id}｜${items[id].title || items[id].word || items[id].headline || id}：${(items[id].summary || "").slice(0, 60)}`).join("\n");
  const prefLine = prefs && prefs.tags && prefs.tags.length ? `读者常收藏的栏目：${prefs.tags.join("、")}。可以自然地多提一句这类内容。` : "";
  const memLine = memory && memory.length ? `读者昨天的收藏记录（可以轻轻提一句，像记得这位读者）：${memory.slice(0, 3).map((m) => "「" + m + "」").join("、")}` : "";
  const moodLine = ctx.mood ? `读者昨晚睡前记下的一句话：「${ctx.mood}」，请温和地回应一句，不要说教。` : "";
  return [
    { role: "system", content: `你是《星日报》的虚拟主编${persona.name}。为读者写今天的刊首语，署名「主编 · ${persona.name}」。
要求：150–250 字中文；人格是${persona.style}；不是新闻摘要拼接，要像一个人在跟读者说话；开头交代日期与天气，再串起头条、副刊与一句金句；不编造输入里没有的信息；不使用 markdown 和小标题；直接输出正文，不要署名（署名由版面单独排版）。` },
    { role: "user", content: `日期：${info.date}（星期${info.wd}），第 ${info.no} 期。
天气：${weather ? `${weather.city} ${weather.desc} ${weather.temp}°` : "未知"}。
今日各栏目：
${brief}
副刊今日针落：${needle ? `《${needle.name}》${needle.artist || ""}` : "暂缺"}。
今日金句：「${quote ? quote.text : ""}」——${quote ? quote.author || quote.source : ""}。
${prefLine}${memLine}${moodLine}` }
  ];
}

/* ---------- 日限计数 ---------- */
function bumpDayCount(date) {
  const file = path.join(FORE_DIR, "ai-count.json");
  const j = readJSON(file, {});
  if (j.date !== date) { j.date = date; j.n = 0; }
  j.n += 1;
  writeJSON(file, j);
  return j.n;
}
function dayCount(date) {
  const j = readJSON(path.join(FORE_DIR, "ai-count.json"), {});
  return j.date === date ? j.n : 0;
}

/**
 * 取今日刊首语。没有缓存时：同步生成模板版并落盘，再视情况后台发起 AI 生成。
 * 返回 { text, source: 'ai'|'template', pending: boolean, editor }
 */
async function getForeword(ctx, key, opts) {
  const date = ctx.info.date;
  const file = path.join(FORE_DIR, (key || "global") + "-" + date + ".json");
  const saved = readJSON(file, null);
  const persona = (opts && opts.persona) || { name: "星野", style: "克制、温暖，偶尔带一点不刻薄的幽默" };
  // 已有 AI 稿直接用；模板稿在 AI 可用时允许补生成（否则早上先出的模板会挡住整天的 AI 稿）
  if (saved && saved.text && (saved.source === "ai" || !hasAI() || (opts && opts.noAI))) return Object.assign({}, saved, { pending: false });

  // 没配模型时：优先复用每日工作流归档的当日 AI 稿（snapshots/<日期>.json 与代码一起部署），它已通过事实核对
  if (!hasAI()) {
    const arch = readJSON(path.join(path.join(__dirname, "..", "..", ".."), "snapshots", date + ".json"), null);
    if (arch && arch.foreword && arch.foreword.source === "ai" && arch.foreword.text && arch.foreword.date === date) return Object.assign({}, arch.foreword, { pending: false, fromArchive: true });
  }
  const tpl = templateForeword(ctx);
  const out = { date, text: tpl, source: "template", at: Date.now(), editor: persona.name };
  writeJSON(file, out);

  if (hasAI() && dayCount(date) < DAY_LIMIT && !(opts && opts.noAI)) {
    // 后台生成，不阻塞响应；成功后覆盖缓存。FOREWORD_WAIT=1（每日构建快照时）则等它写完再返回
    bumpDayCount(date);
    const job = chat(buildPrompt(ctx, persona), { timeoutMs: AI_TIMEOUT_MS })
      .then((r) => {
        const text = r.text && stripNoise(r.text);
        if (!text || text.length < 60) return { rejected: "太短或为空" };
        const g = checkGrounded(text, ctx);
        if (!g.ok) {
          // 只记前 80 字用于排查（刊首语本身是公开版面内容，不含密钥）
          console.error("[editorial] 未采用的 AI 稿前 80 字：" + JSON.stringify(text.slice(0, 80)));
          return { rejected: "未命中当日栏目事实（" + g.refs.length + "/" + g.need + "）" };
        }
        writeJSON(file, { date, text: text.slice(0, 600), source: "ai", at: Date.now(), editor: persona.name, usage: r.usage || null, refs: g.refs });
        return { ok: true };
      })
      .catch((e) => { console.error("[editorial] ai foreword failed:", e.message); return { rejected: e.message }; });
    if (opts && opts.wait) {
      const r = await Promise.race([job, new Promise((res) => setTimeout(() => res({ rejected: "超时 " + WAIT_MS + "ms" }), WAIT_MS))]);
      if (!r.ok) console.error("[editorial] AI 刊首语未采用：" + r.rejected + "，快照保留规则模板（同样基于当日数据）");
      const fin = readJSON(file, null);
      return Object.assign({}, fin || out, { pending: false });
    }
    return Object.assign({}, out, { pending: true });
  }
  return Object.assign({}, out, { pending: false });
}

/* 去掉模型偶尔带出的署名行 / 引号 / markdown 记号 */
function stripNoise(t) {
  return String(t).replace(/^["“「]+|["”」]+$/g, "").replace(/\*\*|^#+\s*|^>\s*/gm, "")
    .split("\n").map((l) => l.trim()).filter((l) => l && !/^(——|-{1,2}|—)?\s*(主编\s*·\s*星野|星野)\s*$/.test(l))
    .map((l) => l.replace(/\s*(——|-{1,2}|—)\s*(主编\s*·\s*星野|星野)\s*$/, ""))
    .join("\n").trim();
}
function hasAI() { return !!(ECHO || (LLM.url && LLM.key)); }

/* ---------- 声音刊：经 echo 的 TTS（计量由 echo 负责）---------- */
async function tts(text, voice) {
  if (!ECHO) { const e = new Error("未配置 ECHO_API_URL"); e.status = 503; throw e; }
  const res = await fetch(ECHO + "/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: String(text).slice(0, 2000), voice: voice || "stella" })
  });
  if (!res.ok) {
    const t = await res.text();
    const err = new Error("echo tts " + res.status + " " + t.slice(0, 120));
    err.status = res.status === 429 ? 429 : 502;
    throw err;
  }
  return { buf: Buffer.from(await res.arrayBuffer()), type: res.headers.get("content-type") || "audio/wav" };
}

async function usage() {
  if (!ECHO) return { configured: false };
  try {
    const r = await fetch(ECHO + "/api/usage", { signal: AbortSignal.timeout(6000) });
    return await r.json();
  } catch (e) { return { configured: true, unreachable: true }; }
}

module.exports = { EDITOR, templateForeword, getForeword, chat, echoChat, tts, usage, weatherTone, factsOf, checkGrounded, stripNoise, configured: hasAI, ECHO_BASE: ECHO, FORE_DIR };
