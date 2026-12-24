/**
 * 声音刊：把今天的刊首语 + 头条 + 落针 + 金句拼成 3 分钟以内的晨报稿，
 * 经 nebula-echo 的 /api/tts 生成 wav（复用它的计量与额度），按「期号-嗓音」缓存落盘。
 * 没配 ECHO_API_URL 时只返回朗读稿，由浏览器自带朗读兜底。
 */
"use strict";
const fs = require("fs");
const path = require("path");
const ED = require("./editorial.js");

const DATA_DIR = process.env.ND_DATA_DIR || path.join(__dirname, "..", "data");
const AUDIO_DIR = path.join(DATA_DIR, "audio"); // 期号-嗓音.wav
const MAX_BILLED = 4000; // echo 单次上限

function billChars(text) { let n = 0; for (const c of text) n += c.charCodeAt(0) > 127 ? 2 : 1; return n; }

/** 朗读稿：开场 + 刊首语（它本身已交代天气、头条、落针与金句）+ 收尾，控制在 3 分钟内（约 420 字） */
function buildScript(issue) {
  const fw = ((issue.foreword && issue.foreword.text) || "").replace(/读完即可，明天再见。$/, "").trim();
  let text = [`欢迎收听星日报声音刊，第 ${issue.issue.no} 期。`, fw, "读完即可，明天再见。本期声音刊到此结束。"].filter(Boolean).join("");
  if (text.length > 420) text = text.slice(0, 412) + "……明天再见。";
  return text;
}

function fileOf(no, voice) { return path.join(AUDIO_DIR, `${no}-${voice}.wav`); }

/** 入口：返回 { text, voice, available, file?, charged? } */
async function getAudio(issue, voice, echoBase) {
  const text = buildScript(issue);
  const v = voice === "tide" ? "tide" : "stella";
  const out = { issue: issue.issue.no, voice: v, text, billed: billChars(text), available: false };
  if (!echoBase) return out;
  const file = fileOf(issue.issue.no, v);
  if (fs.existsSync(file)) return Object.assign(out, { available: true, file, cached: true });
  if (out.billed > MAX_BILLED) return Object.assign(out, { error: "朗读稿超过单次上限" });
  const r = await ED.tts(text, v); // 复用 editorial 的 echo 客户端（计量与额度在 echo 侧）
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
  fs.writeFileSync(file, r.buf);
  return Object.assign(out, { available: true, file, type: r.type });
}

module.exports = { buildScript, getAudio, fileOf, billChars };
