// 阶段 3：今日盲盒按期号确定、四种栏目在连续四期内不重复；声音刊朗读稿 ≤420 字且含期号
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const BOX = require("../apps/server/lib/box.js");
const AU = require("../apps/server/lib/audio.js");

test("今日盲盒：同一期两次取到同一格；连续四期四个栏目都出现", async () => {
  const a = await BOX.today(359, "2026-12-25"), b = await BOX.today(359, "2026-12-25");
  assert.equal(a.kind, b.kind); assert.equal(a.text, b.text);
  const kinds = new Set();
  for (let no = 357; no <= 360; no++) kinds.add((await BOX.today(no, "2026-12-" + (no - 334))).kind); // 任意连续四期四格不重复
  assert.deepEqual([...kinds].sort(), ["fact", "history", "quote", "sky"]);
});

test("期号小史只做算术：第 1 期是 2026-01-01，第 359 期是第 359 天", () => {
  const h = BOX.issueHistory(359);
  assert.match(h[0], /2026 年 12 月 25 日/); assert.match(h[0], /第 359 天/);
  assert.match(BOX.issueHistory(1)[0], /1 月 1 日/);
});

test("冷知识池全部注明出处", () => {
  assert.ok(BOX.FACTS.length >= 10);
  BOX.FACTS.forEach((f) => { assert.ok(f.t.length > 10); assert.ok(f.s); });
});

test("声音刊朗读稿：开场含期号、以收尾结束、不超过 420 字", () => {
  const issue = { issue: { no: 359 }, foreword: { text: "第 359 期。温州今天有雨。头条格排的是《X》。读完即可，明天再见。" }, boards: {} };
  const t = AU.buildScript(issue);
  assert.match(t, /^欢迎收听星日报声音刊，第 359 期。/);
  assert.match(t, /本期声音刊到此结束。$/);
  assert.equal(t.split("读完即可").length, 2); // 刊首语结尾那句被去掉，只保留收尾一句
  const long = AU.buildScript({ issue: { no: 1 }, foreword: { text: "字".repeat(900) }, boards: {} });
  assert.ok(long.length <= 420);
  assert.equal(AU.billChars("abc中文"), 7);
});
