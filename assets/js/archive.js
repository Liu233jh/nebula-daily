/* 往期合订：按月列出存档；导出 PDF 时把每期画成一页 A4 比例的画布 */
(function () {
  "use strict";
  var INFO = ND.issue();
  var sel = document.getElementById("month"), list = document.getElementById("list"), empty = document.getElementById("empty"), pdfBtn = document.getElementById("pdf");
  var items = [];
  for (var m = 0; m < 12; m++) { // 最近 12 个月
    var d = new Date(Date.UTC(INFO.iso.slice(0, 4), INFO.iso.slice(5, 7) - 1 - m, 1));
    var v = d.toISOString().slice(0, 7); var o = document.createElement("option"); o.value = v; o.textContent = v.replace("-", " 年 ") + " 月"; sel.appendChild(o);
  }
  sel.value = INFO.iso.slice(0, 4) + "-" + INFO.iso.slice(5, 7);
  var sites = JSON.parse(localStorage.getItem("nd:read:sites:" + INFO.no) || "[]");
  if (sites.indexOf("archive") < 0) { sites.push("archive"); localStorage.setItem("nd:read:sites:" + INFO.no, JSON.stringify(sites)); }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function render() {
    list.innerHTML = ""; empty.hidden = items.length > 0; pdfBtn.disabled = !items.length;
    items.forEach(function (it) {
      var li = document.createElement("li"); li.className = "archive-item";
      var heads = Object.keys(it.items || {}).map(function (k) { var b = it.items[k]; var t = b.title || b.word || b.name || b.headline || b.text || b.desc || ""; return t ? "<span>" + esc(k) + "：" + esc(String(t).slice(0, 24)) + "</span>" : ""; }).join("");
      li.innerHTML = '<div class="ar-no">第 ' + it.issue.no + ' 期<small>' + it.issue.iso + ' · 星期' + it.issue.wd + '</small></div>' +
        '<div class="ar-body"><p class="ar-fw">' + esc(it.foreword && it.foreword.text) + '</p>' +
        (it.quote ? '<p class="ar-q">「' + esc(it.quote.text) + '」' + (it.quote.author ? "——" + esc(it.quote.author) : "") + '</p>' : "") +
        '<div class="ar-heads">' + heads + '</div></div>';
      list.appendChild(li);
    });
  }
  function load() {
    ND.get("/api/archive?month=" + sel.value).then(function (r) { items = r.items || []; render(); });
  }
  ND.get("/api/stats").then(function (s) { document.getElementById("stats").textContent = "已存 " + s.issues + " 期 · " + s.users.total + " 位读者 · " + s.users.clips + " 条剪报"; }).catch(function () {});
  sel.addEventListener("change", load);

  /* PDF：每期一页，A4 比例 1240×1754 */
  function pageOf(it) {
    var cv = document.createElement("canvas"); cv.width = 1240; cv.height = 1754; var g = cv.getContext("2d");
    g.fillStyle = "#f6f1e7"; g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = "#1b1b1b"; g.font = '700 64px "Noto Serif SC", serif'; g.fillText("星日报 · 第 " + it.issue.no + " 期", 96, 160);
    g.font = '400 28px "Noto Sans SC", sans-serif'; g.fillStyle = "#777"; g.fillText(it.issue.iso + " 星期" + it.issue.wd + " · NEBULA Daily 合订本", 96, 206);
    g.strokeStyle = "#c8553d"; g.lineWidth = 2; g.beginPath(); g.moveTo(96, 232); g.lineTo(1144, 232); g.stroke();
    g.fillStyle = "#1b1b1b"; g.font = '400 34px "Noto Serif SC", serif';
    var y = 320; var text = (it.foreword && it.foreword.text) || ""; var line = "";
    for (var i = 0; i < text.length; i++) { line += text[i]; if (g.measureText(line).width > 1000) { g.fillText(line, 96, y); y += 56; line = ""; } }
    if (line) { g.fillText(line, 96, y); y += 56; }
    y += 30;
    g.fillStyle = "#c8553d"; g.font = '500 30px "Noto Serif SC", serif';
    if (it.quote) { g.fillText("「" + it.quote.text + "」", 96, y); y += 48; g.fillStyle = "#777"; g.font = '400 24px "Noto Sans SC", sans-serif'; g.fillText("—— " + (it.quote.author || ""), 96, y); y += 60; }
    y += 20; g.fillStyle = "#555"; g.font = '400 24px "Noto Sans SC", sans-serif';
    Object.keys(it.items || {}).forEach(function (k) { var b = it.items[k]; var t = b.title || b.word || b.name || b.headline || b.text || b.desc || ""; if (!t || y > 1640) return; g.fillText(k + " · " + String(t).slice(0, 40), 96, y); y += 40; });
    g.fillStyle = "#999"; g.font = '400 20px "Noto Sans SC", sans-serif'; g.fillText("合订本由公共版整刊生成，不含读者的个性化版面。", 96, 1690);
    return cv;
  }
  pdfBtn.addEventListener("click", function () {
    var cvs = items.slice().reverse().map(pageOf);
    var blob = pdfLite.fromCanvases(cvs, "星日报合订本 " + sel.value);
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "星日报-合订本-" + sel.value + ".pdf"; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    ND.toast("已导出 " + cvs.length + " 页");
  });

  ND.mountNav(); load();
})();
