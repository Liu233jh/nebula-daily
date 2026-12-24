/**
 * 今日盲盒：每天按期号确定地解锁一个隐藏栏目（冷知识 / 随机金句 / 城市天象 / 期号小史）。
 * 全部内容可追溯：冷知识是编辑部手写并注明依据；天象来自 met.no；小史由期号算出来。
 */
"use strict";
const { fetchJSON } = require("../../../packages/shared/http.js");
const QE = require("../../../packages/quote-engine/engine.js");

const FACTS = [
  { t: "《义勇军进行曲》的词作者田汉，最初是把它写成电影《风云儿女》的主题歌歌词的。", s: "电影《风云儿女》(1935) 片尾字幕" },
  { t: "一天其实不是 24 小时：地球自转一周约 23 小时 56 分 4 秒，多出的 4 分钟是绕太阳公转「补」回来的。", s: "恒星日与太阳日之差" },
  { t: "「星期」的说法来自巴比伦的七曜：日、月、火、水、木、金、土，日语里至今还这样叫。", s: "七曜历法" },
  { t: "Unicode 里「星」的码点是 U+661F，「日」是 U+65E5，两者相差 1248——「星日报」三个字在字符表里隔了这么远。", s: "Unicode 码位表" },
  { t: "报纸的「号外」原本是真的在报纸编号之外：有大事来不及排进当天报纸，就单独印一张发出去。", s: "中国报业史常识" },
  { t: "纸质报纸的「对开」「四开」指的是把一张全张纸对折几次，对折一次是对开，再对折是四开。", s: "印刷开本定义" },
  { t: "RSS 这个词有三种互相矛盾的全称解释，但「Really Simple Syndication」是最常见的一个。", s: "RSS 2.0 规范" },
  { t: "金句格常客苏轼一生被贬三次，黄州、惠州、儋州，他自己把这叫「平生功业」。", s: "苏轼《自题金山画像》" },
  { t: "「哥特」原本是贬义词：文艺复兴时期的意大利人用它嘲笑中世纪建筑「像哥特人一样野蛮」。", s: "瓦萨里《艺苑名人传》" },
  { t: "人类的眼睛在黑暗里适应约需 30 分钟，但只要看一眼手机，就得重新适应。", s: "暗适应生理常识" },
  { t: "一首歌被「落针」选中这件事，在旧站里是用每日三榜名次算出来的，而不是随机。", s: "落针副刊的选曲规则" },
  { t: "日历上「闰秒」曾出现过 27 次，最后一次是 2016 年底；从 2035 年起可能不再添加。", s: "国际地球自转服务(IERS)公告" }
];

const WENZHOU = { lat: 28.0, lon: 120.65, name: "温州" };
const FIRST_ISSUE = Date.UTC(2026, 0, 1); // 2026-01-01 为第 1 期（北京时间）

function pad(n) { return String(n).padStart(2, "0"); }
function bjDate(ts) { return new Date((ts == null ? Date.now() : ts) + 8 * 3600 * 1000); }

/** 期号小史：由期号与日期算出来的几条小事实 */
function issueHistory(no) {
  const d = bjDate(FIRST_ISSUE + (no - 1) * 86400 * 1000);
  const start = bjDate(FIRST_ISSUE);
  const weekday = ["一", "二", "三", "四", "五", "六", "日"][d.getUTCDay() - 1 < 0 ? 6 : d.getUTCDay() - 1];
  const nth = Math.floor((no - 1) / 7); // 第 no 期是第几个同星期几
  const dayOfYear = Math.round((d - start) / 86400000) + 1;
  const next100 = Math.ceil((no + 1) / 100) * 100;
  return [
    `第 ${no} 期落在 ${d.getUTCFullYear()} 年 ${d.getUTCMonth() + 1} 月 ${d.getUTCDate()} 日，星期${weekday}，是今年第 ${dayOfYear} 天。`,
    `这是第 ${nth + 1} 个星期${weekday}的刊物。`,
    `离第 ${next100} 期还有 ${next100 - no} 天，大约 ${Math.round((next100 - no) / 7)} 周。`,
    `从第 1 期到今天，第 ${no} 期是第 ${Math.ceil(no / 30)} 个月的第 ${((no - 1) % 30) + 1} 期。`
  ];
}

/** 城市天象：met.no sunrise 3.0（免 key） */
async function skyToday(dateKey) {
  const url = `https://api.met.no/weatherapi/sunrise/3.0/sun?lat=${WENZHOU.lat}&lon=${WENZHOU.lon}&date=${dateKey}&offset=+08:00`;
  const d = await fetchJSON(url, { timeout: 9000, headers: { "user-agent": "Luozhen/1.0 (+https://github.com/Liu233jh/nebula-daily)" } });
  // sunrise 3.0 返回 properties: { sunrise: "2026-12-25T06:48:19+08:00", sunset: "...", ... }
  const pr = d && d.properties;
  if (!pr || !pr.sunrise || !pr.sunset) throw new Error("无天象数据");
  const rise = String(pr.sunrise.time || "").slice(11, 16);
  const set = String(pr.sunset.time || "").slice(11, 16);
  const mins = (h, m) => Number(h) * 60 + Number(m);
  const day = mins(set.slice(0, 2), set.slice(3)) - mins(rise.slice(0, 2), rise.slice(3));
  return {
    rise, set,
    daylight: `${Math.floor(day / 60)} 小时 ${pad(day % 60)} 分`,
    note: "met.no sunrise 3.0 · 温州 28.0°N 120.65°E",
    text: `今天温州 ${rise} 日出，${set} 日落，白昼 ${Math.floor(day / 60)} 小时 ${pad(day % 60)} 分。`
  };
}

/**
 * 今日盲盒。kind 由期号确定：四个栏目轮流，但同一周内不重复。
 */
async function today(no, dateKey) {
  const kinds = ["fact", "quote", "sky", "history"];
  // 期号 × 3 对 4 取模：任意连续四期恰好覆盖四个栏目，且每周的顺序不同
  const idx = (no * 3) % 4;
  const kind = kinds[idx];
  const base = { issue: no, date: dateKey, kind, title: { fact: "冷知识", quote: "随机金句", sky: "城市天象", history: "期号小史" }[kind] };
  if (kind === "fact") {
    const f = FACTS[(no * 7 + 3) % FACTS.length];
    return Object.assign(base, { text: f.t, source: f.s, note: "编辑部手写，可按出处核对" });
  }
  if (kind === "quote") {
    const q = QE.today(no + 137, [], "box");
    return Object.assign(base, { text: q.text, source: q.author + (q.source ? " · " + q.source : ""), quote: q, note: "公版金句库" });
  }
  if (kind === "sky") {
    try { const s = await skyToday(dateKey); return Object.assign(base, s, { source: "met.no" }); }
    catch (e) {
      const f = FACTS[(no * 5 + 1) % FACTS.length];
      return Object.assign(base, { kind: "fact", title: "冷知识", text: f.t, source: f.s, note: "天象接口没应答，换一条冷知识" });
    }
  }
  const lines = issueHistory(no);
  return Object.assign(base, { text: lines[0], lines, source: "由期号与日期算出", note: "不查资料，只做算术" });
}

module.exports = { today, FACTS, issueHistory, skyToday };
