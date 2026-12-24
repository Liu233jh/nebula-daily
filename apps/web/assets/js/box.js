/* 今日盲盒：按期号确定一格；点开才揭晓，读过的会点亮在星图上 */
(function () {
  "use strict";
  var KEY = "nd:box:" + ND.issue().no;
  var opened = false;
  var data = null;
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  ND.mountNav();
  var INFO = ND.issue();
  document.getElementById("issue").innerHTML = '<span class="stamp">' + ND.stamp() + "</span>第 " + INFO.no + " 期 · " + INFO.iso + " · 星期" + INFO.wd;
  var sites = JSON.parse(localStorage.getItem("nd:read:sites:" + INFO.no) || "[]");
  document.getElementById("cube-no").textContent = ND.issue().no;

  function reveal(d) {
    data = d;
    var body = document.getElementById("body");
    document.getElementById("kind").textContent = d.title;
    document.getElementById("src").textContent = d.source || "";
    document.getElementById("note").textContent = d.note || "";
    body.innerHTML = "";
    if (d.lines) d.lines.forEach(function (t) { var p = document.createElement("p"); p.textContent = t; body.appendChild(p); });
    else {
      var p = document.createElement("p"); p.className = "box-text"; p.textContent = d.text; body.appendChild(p);
      if (d.rise) { var s = document.createElement("p"); s.className = "box-sub"; s.textContent = "日出 " + d.rise + " · 日落 " + d.set + " · 白昼 " + d.daylight; body.appendChild(s); }
    }
    document.getElementById("card").hidden = false;
    document.getElementById("stage").classList.add("open");
    document.getElementById("hint").textContent = "今天这一格已经开过了，明天再来。";
    if (!reduce) requestAnimationFrame(function () { document.getElementById("card").classList.add("in"); });
    if (sites.indexOf("box") < 0) { sites.push("box"); localStorage.setItem("nd:read:sites:" + ND.issue().no, JSON.stringify(sites)); }
    try { localStorage.setItem(KEY, JSON.stringify({ kind: d.kind, at: Date.now() })); } catch (e) {}
    if (ND.state.me) ND.api("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "dwell", board: "box", issue: ND.issue().no }) }).catch(function () {});
  }

  function open() {
    if (opened) return;
    opened = true;
    var cube = document.getElementById("cube");
    cube.classList.add("opening");
    cube.disabled = true;
    var wait = reduce ? 0 : 650;
    setTimeout(function () {
      ND.get("/api/box/today").then(reveal).catch(function (e) {
        opened = false; cube.classList.remove("opening"); cube.disabled = false;
        ND.toast(e.message || "盲盒暂时打不开");
      });
    }, wait);
  }
  document.getElementById("cube").addEventListener("click", open);
  document.getElementById("again").addEventListener("click", function () { var c = document.getElementById("card"); c.classList.remove("in"); requestAnimationFrame(function () { c.classList.add("in"); }); });
  document.getElementById("toPaper").addEventListener("click", function () { ND.go("paper.html"); });

  // 今天已经开过（本机记录）→ 直接摊开，不再演出拆盒
  try { var prev = JSON.parse(localStorage.getItem(KEY) || "null"); if (prev && prev.kind) { opened = true; document.getElementById("cube").classList.add("opening"); document.getElementById("cube").disabled = true; ND.get("/api/box/today").then(reveal); } } catch (e) {}
})();
