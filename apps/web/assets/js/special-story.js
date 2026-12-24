/* 叙事特刊：把今天的九格写成三幕短叙事（规则拼接，如实标注数据） */
(function () {
  "use strict";
  window.ND.mountNav();
  var INFO = window.ND.issue();
  var reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  var sites = JSON.parse(localStorage.getItem("nd:read:sites:" + INFO.no) || "[]");
  if (sites.indexOf("story") < 0) { sites.push("story"); localStorage.setItem("nd:read:sites:" + INFO.no, JSON.stringify(sites)); }

  function act(no, title) { var h = document.createElement("div"); h.className = "story-act"; h.textContent = "第 " + no + " 幕 · " + title; return h; }
  function p(text, datum) { var e = document.createElement("p"); e.className = "story-p"; e.textContent = text; if (datum) { var d = document.createElement("span"); d.className = "datum"; d.textContent = "数据：" + datum; e.appendChild(d); } return e; }
  function wd(cn) { return ["日", "一", "二", "三", "四", "五", "六"][cn]; }

  window.ND.get("/api/issue/today").then(function (d) {
    var b = d.boards || {}, w = b.weather, main = b.anime || b.deal || b.word || b.pet, q = d.quote, n = d.needle;
    var date = new Date(INFO.iso.replace(/\./g, "/"));
    document.getElementById("kicker").textContent = "叙事特刊 · 第 " + INFO.no + " 期 · " + INFO.iso + " 星期" + INFO.wd;
    document.getElementById("title").textContent = w && w.desc ? "一个" + w.desc + "的日子" : "普通的一天";

    var host = document.getElementById("acts");
    var lead = document.getElementById("lead");
    lead.textContent = (w ? INFO.iso + "，" + (w.city || "这座城市") + (w.desc ? w.desc : "天气如常") + (w.temp != null ? "，" + w.temp + " 度" : "") + "。" : INFO.iso + "。") + "这一期 星日报 在这样的天色里排版。下面三幕，是它当天的样子。";
    lead.classList.add("in");

    host.appendChild(act("一", "天色"));
    host.appendChild(p(w ? "窗外的颜色决定了版面的颜色：雨天的纸面偏灰，晴天的纸面带一点晨光。报纸没有自己的想法，天气替它决定了今天要说什么。" : "天气格今天没有应答，版面只保留了纸的本色。", w ? (w.desc || "") + " " + (w.temp == null ? "" : w.temp + "°") + " · " + (w.note || "") : "天气格为空"));
    if (w && w.humidity != null) host.appendChild(p("湿度 " + w.humidity + "%，风速 " + (w.wind == null ? "—" : w.wind + " m/s") + "。这几个数字放在版面左上角，一般没人细看，但它们决定了你出门要不要带伞。", "met.no 实况"));

    host.appendChild(act("二", "头条"));
    if (main) {
      var kind = { anime: "动画", deal: "折扣", word: "单词", pet: "萌宠" }[main.kind] || "内容";
      var name = main.title || main.word || "";
      host.appendChild(p("今天的头条格留给了" + kind + (name ? "「" + name + "」" : "") + "。" + (main.kind === "pet" ? "一张随机的汪星人照片，没有标题，也不需要标题。" : ""), (main.source || "") + (main.note ? " · " + main.note : "")));
      if (main.definition) host.appendChild(p("它的意思是：" + main.definition, main.phonetic || ""));
    } else host.appendChild(p("头条格今天没排上内容。留白也是一种排版。", "头条格为空"));

    host.appendChild(act("三", "针落与金句"));
    if (n && n.name) host.appendChild(p("副刊的针今天落在了《" + n.name + "》，" + (n.artist || "一位歌手") + "。" + (n.rank ? "它在" + (n.board || "榜单") + "的第 " + n.rank + " 位。" : "") + "可以边读边听。", (n.board || "落针") + (n.source ? " · " + n.source : "")));
    if (q) host.appendChild(p("最后一句留给金句栏：" + q.text + "——" + (q.author || q.source || "") + "。", q.source || "公版金句库"));

    var ps = host.querySelectorAll(".story-p");
    if (reduce || !("IntersectionObserver" in window)) { ps.forEach(function (e) { e.classList.add("in"); }); return; }
    var io = new IntersectionObserver(function (es) { es.forEach(function (en) { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } }); }, { threshold: .2 });
    ps.forEach(function (e) { io.observe(e); });
  }).catch(function (e) { document.getElementById("lead").textContent = "今天的刊物没取到：" + (e.message || "网络问题"); });
})();
