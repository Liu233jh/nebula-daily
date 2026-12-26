/* 星日报 · 星空层：星尘粒子 + 微光呼吸 + 鼠标引力（各据点共用）
 * 性能分档（硬性标准：粒子按设备性能分档，移动端降级保流畅）：
 *   high（桌面、≥8 线程）420 粒 · mid 240 粒 · low（手机 / 节能 / saveData）110 粒
 * 运行时再看门狗：连续 3 秒平均帧率 < 30 就再减半；页面隐藏时暂停。
 * 鼠标引力：参考赛博终端的"黑洞排斥"，但方向相反、强度调柔（半径 220px，位移 ≤ 18px）
 */
(function () {
  "use strict";
  var ND = (window.ND = window.ND || {});
  ND.tier = (function () {
    var nav = navigator, mobile = matchMedia("(max-width: 768px)").matches;
    if ((nav.connection && nav.connection.saveData) || mobile) return "low";
    var cores = nav.hardwareConcurrency || 4;
    return cores >= 8 ? "high" : "mid";
  })();
  ND.starCount = { high: 420, mid: 240, low: 110 };

  ND.starfield = function (canvas, opts) {
    if (ND.reduced) { canvas.style.display = "none"; return { stop: function () {} }; }
    var g = canvas.getContext("2d"), dpr = Math.min(window.devicePixelRatio || 1, 2);
    var W, H, stars = [], run = true, tier = ND.tier, n = ND.starCount[tier];
    var mouse = { x: -9999, y: -9999 };
    var shot = null, nextShot = performance.now() + 4000 + Math.random() * 6000;

    function resize() {
      W = canvas.clientWidth; H = canvas.clientHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function make() {
      var big = Math.random() < 0.08;
      return {
        x: Math.random() * W, y: Math.random() * H,
        r: big ? 1.1 + Math.random() * 0.9 : 0.3 + Math.random() * 0.7,
        p: Math.random() * Math.PI * 2, s: 0.4 + Math.random() * 1.2, // 呼吸相位与速度
        vx: (Math.random() - 0.5) * 0.05, vy: (Math.random() - 0.5) * 0.05,
        hue: Math.random() < 0.18 ? "200,220,255" : "232,241,255",
        ox: 0, oy: 0
      };
    }
    function reset(n) { stars = []; for (var i = 0; i < n; i++) stars.push(make()); }
    resize(); reset(n);
    window.addEventListener("resize", function () { resize(); });

    function onMove(e) { var r = canvas.getBoundingClientRect(); mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top; }
    function onLeave() { mouse.x = -9999; }
    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("touchstart", onMove, { passive: true });
    window.addEventListener("touchend", onLeave, { passive: true });
    document.addEventListener("mouseleave", onLeave);

    var last = performance.now(), frames = 0, acc = 0;
    function frame(now) {
      if (!run) return;
      var dt = Math.min(0.05, (now - last) / 1000); last = now;
      // 看门狗
      frames++; acc += dt;
      if (acc > 3) {
        if (frames / acc < 30 && stars.length > 60) { reset(Math.floor(stars.length / 2)); tier = "low"; }
        frames = 0; acc = 0;
      }
      g.clearRect(0, 0, W, H);
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i];
        s.x += s.vx; s.y += s.vy;
        if (s.x < -5) s.x = W + 5; if (s.x > W + 5) s.x = -5;
        if (s.y < -5) s.y = H + 5; if (s.y > H + 5) s.y = -5;
        // 鼠标引力：靠近的星被轻轻"吸"向指针，位移上限 18px
        var dx = mouse.x - s.x, dy = mouse.y - s.y, d2 = dx * dx + dy * dy;
        var tx = 0, ty = 0;
        if (d2 < 220 * 220) { var f = (1 - Math.sqrt(d2) / 220) * 18; var dl = Math.sqrt(d2) || 1; tx = dx / dl * f; ty = dy / dl * f; }
        s.ox += (tx - s.ox) * 0.08; s.oy += (ty - s.oy) * 0.08;
        s.p += s.s * dt;
        var a = 0.35 + 0.45 * (0.5 + 0.5 * Math.sin(s.p));
        g.beginPath(); g.arc(s.x + s.ox, s.y + s.oy, s.r, 0, Math.PI * 2);
        g.fillStyle = "rgba(" + s.hue + "," + a.toFixed(3) + ")"; g.fill();
      }
      // 流星：每 4–10 秒一颗
      if (now > nextShot && !shot) { shot = { x: Math.random() * W * 0.7, y: Math.random() * H * 0.35, vx: 6 + Math.random() * 4, vy: 2.5 + Math.random() * 2, life: 1 }; nextShot = now + 4000 + Math.random() * 6000; }
      if (shot) {
        shot.x += shot.vx; shot.y += shot.vy; shot.life -= dt * 1.4;
        if (shot.life <= 0) shot = null;
        else {
          var grad = g.createLinearGradient(shot.x, shot.y, shot.x - shot.vx * 14, shot.y - shot.vy * 14);
          grad.addColorStop(0, "rgba(232,241,255," + (0.9 * shot.life) + ")"); grad.addColorStop(1, "rgba(232,241,255,0)");
          g.strokeStyle = grad; g.lineWidth = 1.4; g.beginPath(); g.moveTo(shot.x, shot.y); g.lineTo(shot.x - shot.vx * 14, shot.y - shot.vy * 14); g.stroke();
        }
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    function vis() { if (document.hidden) { run = false; } else if (!run) { run = true; last = performance.now(); frames = 0; acc = 0; requestAnimationFrame(frame); } }
    document.addEventListener("visibilitychange", vis);
    return { stop: function () { run = false; window.removeEventListener("mousemove", onMove); } };
  };
})();
