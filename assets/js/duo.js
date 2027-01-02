/* 双人合刊（原型） */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var LABEL = { weather: "今日天气", pet: "今日萌宠", joke: "冷笑话", buzz: "今日热闻", word: "今日单词", anime: "今日番剧", meme: "今日梗图", advice: "每日一句建议", needle: "落针", quote: "金句", box: "盲盒", audio: "声音刊" };
  LABEL.deal = "今日特惠";
  function post(p, b) { return ND.api(p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b || {}) }); }
  function ul(host, arr) { host.innerHTML = ""; if (!arr.length) { host.innerHTML = '<li class="dim">还没有</li>'; return; } arr.forEach(function (x) { var li = document.createElement("li"); li.textContent = LABEL[x] || x; host.appendChild(li); }); }

  function render(r) {
    $("result").hidden = !(r && r.paired);
    if (!r) return;
    if (!r.paired) { $("code").textContent = r.code ? "你的邀请码：" + r.code + "（等待对方加入）" : ""; return; }
    $("title").textContent = r.title; $("who").textContent = "与 " + r.other.name + " 共享星图" + (r.weekend ? "" : "（周六、周日生成正式特刊）");
    var c = $("common"); c.innerHTML = "";
    if (!r.common.length) c.innerHTML = '<span class="dim">你们还没有共同点亮的栏目。</span>';
    r.common.forEach(function (b) { var s = document.createElement("i"); s.className = "duo-star"; s.textContent = LABEL[b] || b; c.appendChild(s); });
    ul($("mine"), r.mine); ul($("theirs"), r.theirs);
    var q = $("quotes"); q.innerHTML = ""; r.quotes.forEach(function (x) { var li = document.createElement("li"); li.textContent = "「" + x.text + "」—— " + x.author; q.appendChild(li); });
    if (!r.quotes.length) q.innerHTML = '<li class="dim">两人都还没写下自己的金句。</li>';
  }
  function load() { ND.api("/api/duo").then(render).catch(function (e) { $("code").textContent = e.message || ""; }); }
  $("invite").addEventListener("click", function () { post("/api/duo/invite").then(function (r) { $("code").textContent = "你的邀请码：" + r.code; load(); }).catch(function (e) { $("code").textContent = e.message; }); });
  $("joinBtn").addEventListener("click", function () { post("/api/duo/join", { code: $("join").value }).then(load).catch(function (e) { $("code").textContent = e.message; }); });

  ND.mountNav();
  ND.me(true).then(function (u) { $("gate").hidden = !!u; $("desk").hidden = !u; if (u) load(); });
})();
