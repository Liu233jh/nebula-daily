/**
 * 星日报 · 共享工具：期号与日期
 *
 * 为什么期号按"北京时间"算：正刊、副刊、特刊三处同源，而后端可能跑在 UTC 时区的
 * 云主机上，前端跑在用户的本地时区。如果各算各的，凌晨 0 点到 8 点之间三处期号会不一致。
 * 所以统一用 UTC+8 的日历日计算，前后端都用这一个函数。
 */
"use strict";

const BJ_OFFSET_MS = 8 * 3600 * 1000;

/** 把任意时刻换算成"北京时间的同一时刻"，返回的 Date 可以直接用 getUTC* 读出北京日历 */
function bjDate(d) {
  const t = d instanceof Date ? d.getTime() : typeof d === "number" ? d : Date.now();
  return new Date(t + BJ_OFFSET_MS);
}

function pad(n) {
  return String(n).padStart(2, "0");
}

/** 'YYYY-MM-DD'（北京日历） */
function dateKey(d) {
  const b = bjDate(d);
  return b.getUTCFullYear() + "-" + pad(b.getUTCMonth() + 1) + "-" + pad(b.getUTCDate());
}

/** 期号 = 当日是一年中的第几天（1 月 1 日为第 1 期） */
function issueNo(d) {
  const b = bjDate(d);
  const start = Date.UTC(b.getUTCFullYear(), 0, 0);
  return Math.floor((b.getTime() - start) / 86400000);
}

/** 刊头用的完整期号信息 */
function issueInfo(d) {
  const b = bjDate(d);
  return {
    no: issueNo(d),
    date: dateKey(d),
    iso: dateKey(d).replace(/-/g, "."),
    month: dateKey(d).slice(0, 7),
    wd: "日一二三四五六"[b.getUTCDay()],
    hour: b.getUTCHours(),
  };
}

/** 月份列表：从 startMonth 到 endMonth（含），用于往期存档 */
function monthsBetween(startMonth, endMonth) {
  const out = [];
  let [y, m] = startMonth.split("-").map(Number);
  const [ey, em] = endMonth.split("-").map(Number);
  while (y < ey || (y === ey && m <= em)) {
    out.push(y + "-" + pad(m));
    m += 1;
    if (m > 12) { m = 1; y += 1; }
  }
  return out;
}

module.exports = { bjDate, dateKey, issueNo, issueInfo, monthsBetween, pad };
