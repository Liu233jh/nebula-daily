/* 年度星图海报：本机记录的「读过」日（nd:read:<期号>）连成星座；无本机记录时用示例数据并明确标注 */
(function () {
  "use strict";
  var INFO = ND.issue(), year = INFO.iso.slice(0, 4);
  var sites = JSON.parse(localStorage.getItem("nd:read:sites:" + INFO.no) || "[]");
  if (sites.indexOf("poster") < 0) { sites.push("poster"); localStorage.setItem("nd:read:sites:" + INFO.no, JSON.stringify(sites)); }
  var lit = [];
  try {
    for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); var m = /^nd:read:(\d+)$/.exec(k); if (m) { var v = localStorage.getItem(k); if (v && v !== "[]") lit.push(Number(m[1])); } }
  } catch (e) {}
  var sample = lit.length < 5;
  if (sample) lit = [3, 14, 27, 33, 46, 58, 71, 88, 95, 104, 120, 133, 141, 158, 170, 183, 199, 211, 225, 240, 251, 263, 277, 290, 301, 312, 329, 341, 350, 359];
  lit = Array.from(new Set(lit.filter(function (n) { return n >= 1 && n <= 366; }))).sort(function (a, b) { return a - b; });
  var clips = parseInt(localStorage.getItem("nd:clipCount") || "0", 10) || 0;
  document.getElementById("meta").textContent = year + " · " + lit.length + " 天";
  document.getElementById("note").textContent = sample ? "本机还没有阅读记录，下面是示例星图；读几天再来，就是你自己的。" : "根据这台设备上的阅读记录绘制，共 " + lit.length + " 天。";

  var cv = document.getElementById("poster"), g = cv.getContext("2d");
  var W = cv.width, H = cv.height, cx = W / 2, cy = H * 0.46;
  g.fillStyle = "#050810"; g.fillRect(0, 0, W, H);
  // 背景星尘
  for (var s = 0; s < 1400; s++) { var x = Math.random() * W, y = Math.random() * H; g.fillStyle = "rgba(190,214,255," + (Math.random() * .5) + ")"; g.fillRect(x, y, Math.random() < .1 ? 2 : 1, 1); }
  g.strokeStyle = "rgba(77,163,255,.25)"; g.lineWidth = 1;
  for (var r = 1; r <= 6; r++) { g.beginPath(); g.arc(cx, cy, r * 120, 0, Math.PI * 2); g.stroke(); }
  // 365 天排成螺旋：第 n 天在半径 60 + n*0.78、角度 n*0.38 处
  var pt = function (n) { var a = n * 0.38 - Math.PI / 2, rr = 60 + n * 0.78; return [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]; };
  for (var d = 1; d <= 365; d++) { var p = pt(d); g.fillStyle = "rgba(120,140,180,.35)"; g.beginPath(); g.arc(p[0], p[1], 2.2, 0, 7); g.fill(); }
  // 连线
  g.beginPath(); lit.forEach(function (n, i) { var q = pt(n); if (i) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); }); g.strokeStyle = "rgba(200,85,61,.55)"; g.lineWidth = 2; g.stroke();
  lit.forEach(function (n) { var q = pt(n); g.fillStyle = "#f4f7fb"; g.shadowColor = "rgba(77,163,255,.9)"; g.shadowBlur = 14; g.beginPath(); g.arc(q[0], q[1], 5, 0, 7); g.fill(); g.shadowBlur = 0; });
  // 主星
  var grd = g.createRadialGradient(cx, cy, 10, cx, cy, 90); grd.addColorStop(0, "#9fd0ff"); grd.addColorStop(1, "rgba(77,163,255,0)");
  g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, 90, 0, 7); g.fill();
  // 文字
  g.fillStyle = "#e8eef7"; g.textAlign = "center"; g.font = '700 72px "Noto Serif SC", serif'; g.fillText("年度星图", cx, 190);
  g.font = '400 30px "Noto Sans SC", sans-serif'; g.fillStyle = "rgba(232,238,247,.75)"; g.fillText("星日报 · NEBULA Daily · " + year, cx, 240);
  g.font = '400 28px "Noto Serif SC", serif'; g.fillStyle = "#e8eef7"; g.fillText("今年点亮 " + lit.length + " 天 · 收藏 " + clips + " 条" + (sample ? "（示例）" : ""), cx, H - 300);
  g.font = '400 24px "Noto Sans SC", sans-serif'; g.fillStyle = "rgba(232,238,247,.55)"; g.fillText("每一颗星是一天，红线把它们连成星座。", cx, H - 250);
  g.fillStyle = "#c8553d"; g.fillRect(cx - 40, H - 200, 80, 2);
  g.fillStyle = "rgba(232,238,247,.45)"; g.font = '400 20px "Noto Sans SC", sans-serif'; g.fillText("读过的日子，都在。", cx, H - 150);

  document.getElementById("save").addEventListener("click", function () {
    var a = document.createElement("a"); a.href = cv.toDataURL("image/png"); a.download = "星日报-年度星图-" + year + ".png"; a.click();
  });
  ND.mountNav();
})();
