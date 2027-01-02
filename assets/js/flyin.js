/* 内容搬运飞入（flyin.js）：复用并精简自星空站 nebula-site 的两种 swarm 实现
 * - 幽灵块搬运 + 多光标接力（src/entry-root.html「swarm rebuild intro」）
 * - 二次贝塞尔飞行轨迹、落位涟漪、点击/按键立即跳过、9 秒兜底（src/app.js「outpostSwarm」）
 * 用法：ND.flyIn(elements, { onceKey:'nd:fly:x', max:10, onStart, onDone })
 * 降级：reduced-motion、触屏、窄屏 (<900px) 直接不动画；所有内联样式在结束时完整恢复，绝不藏住内容。
 */
(function () {
  "use strict";
  var ND = (window.ND = window.ND || {});
  var running = false;

  ND.flyInActive = function () { return running; };

  ND.flyIn = function (elements, opts) {
    opts = opts || {};
    if (running || ND.reduced || innerWidth < 900) return false;
    if (!matchMedia("(pointer:fine)").matches) return false;
    if (opts.onceKey) {
      try { if (sessionStorage.getItem(opts.onceKey)) return false; } catch (e) {}
    }

    var els = Array.prototype.slice.call(elements || []).filter(function (el) {
      if (!el || !el.getBoundingClientRect) return false;
      var r = el.getBoundingClientRect();
      return r.width >= 12 && r.height >= 12 && r.bottom > 0 && r.top < innerHeight;
    }).slice(0, opts.max || 12);
    if (els.length < 2) return false;

    if (opts.onceKey) { try { sessionStorage.setItem(opts.onceKey, "1"); } catch (e) {} }
    running = true;

    var T = [];
    function measure() {
      T = els.map(function (el, i) {
        var r = el.getBoundingClientRect();
        return {
          el: el, i: i,
          x: r.left, y: r.top, w: Math.min(r.width, 340), h: Math.min(r.height, 150),
          state: "wait", ring: 0
        };
      });
    }
    measure();

    // 暂时收起真实元素（内联样式记录原值，finish 必恢复）
    var prevStyle = els.map(function (el) { return { op: el.style.opacity, tr: el.style.transition }; });
    els.forEach(function (el) { el.style.transition = "none"; el.style.opacity = "0"; });

    var cv = document.createElement("canvas");
    cv.setAttribute("aria-hidden", "true");
    cv.style.cssText = "position:fixed;inset:0;z-index:9000;pointer-events:none;width:100%;height:100%";
    document.body.appendChild(cv);
    var ctx = cv.getContext("2d");
    function size() { var d = Math.min(devicePixelRatio || 1, 2); cv.width = innerWidth * d; cv.height = innerHeight * d; ctx.setTransform(d, 0, 0, d, 0, 0); }
    size();

    function rr(x, y, w, h, r) { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h, r); }
    function ghost(t, px, py, sway) {
      var w = t.w, h = t.h;
      var x = (px == null ? t.x : px - w / 2 + Math.sin(sway) * 3);
      var y = (py == null ? t.y : py - h / 2 + Math.cos(sway * 0.8) * 2);
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = "rgba(10,27,62,.92)"; rr(x, y, w, h, 8); ctx.fill();
      ctx.strokeStyle = "rgba(122,185,255,.75)"; ctx.lineWidth = 1.2; rr(x, y, w, h, 8); ctx.stroke();
      // 幽灵内部模拟标题与两行正文，让搬运块读起来像卡片
      ctx.fillStyle = "rgba(232,241,255,.85)"; rr(x + 14, y + 13, Math.min(w - 28, 110), 8, 3); ctx.fill();
      ctx.fillStyle = "rgba(122,185,255,.32)"; rr(x + 14, y + 31, w - 28, 5, 2); ctx.fill();
      rr(x + 14, y + 42, (w - 28) * 0.72, 5, 2); ctx.fill();
      ctx.globalAlpha = 1;
    }
    function dashed(t) {
      ctx.globalAlpha = 0.45; ctx.strokeStyle = "rgba(122,185,255,.65)"; ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]); rr(t.x, t.y, t.w, t.h, 8); ctx.stroke(); ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }

    // 光标队伍（4–6 个施工光标从屏幕外飞入，按队列搬运各自分到的目标）
    var NC = Math.max(4, Math.min(6, Math.ceil(T.length / 2))), cursors = [];
    var jobs = T.map(function (_, i) { return i; });
    for (var i = 0; i < NC; i++) {
      var edge = i % 4, px, py;
      if (edge === 0) { px = Math.random() * innerWidth; py = -40; }
      else if (edge === 1) { px = innerWidth + 40; py = Math.random() * innerHeight; }
      else if (edge === 2) { px = Math.random() * innerWidth; py = innerHeight + 40; }
      else { px = -40; py = Math.random() * innerHeight; }
      cursors.push({ q: [], qi: 0, x: px, y: py, sx: px, sy: py, cx: px, cy: py, delay: 0.06 + i * 0.13, dur: 0.62 + (i % 3) * 0.08, st: "wait", t0: 0, placedAt: 0, fade: 1 });
    }
    jobs.forEach(function (j, k) { cursors[k % NC].q.push(j); });

    function drawCursor(c, alpha) {
      ctx.save();
      ctx.globalAlpha = alpha;
      // 拖尾
      ctx.strokeStyle = "rgba(108,182,255,.35)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x - (c.x - c.px || 12) * 2.2, c.y - (c.y - c.py || 8) * 2.2); ctx.stroke();
      ctx.translate(c.x, c.y);
      ctx.fillStyle = "#e8f1ff"; ctx.strokeStyle = "#0a1b3e"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 17); ctx.lineTo(4.5, 13); ctx.lineTo(8, 19.5); ctx.lineTo(11, 18); ctx.lineTo(7.5, 11.5); ctx.lineTo(13, 11.5); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#4da3ff"; ctx.beginPath(); ctx.arc(1.5, 1.5, 2.2, 0, 6.283); ctx.fill();
      ctx.restore();
    }

    var done = false, raf = 0, t0 = null, lastTick = null, allDoneAt = null;
    function finish() {
      if (done) return;
      done = true; running = false;
      if (raf) cancelAnimationFrame(raf);
      removeEventListener("click", onSkip, true);
      removeEventListener("keydown", onSkip, true);
      removeEventListener("resize", onResize);
      if (cv.parentNode) cv.parentNode.removeChild(cv);
      T.forEach(function (t, i) {
        var st = prevStyle[i] || {};
        t.el.style.transition = st.tr || "";
        t.el.style.opacity = st.op || "";
        t.el.classList.remove("nd-landed");
        void t.el.offsetWidth;
        t.el.classList.add("nd-landed");
        setTimeout(function () { t.el.classList.remove("nd-landed"); }, 720);
      });
      if (typeof opts.onDone === "function") { try { opts.onDone(); } catch (e) {} }
    }
    function onSkip() { finish(); }
    function onResize() { size(); measure(); }
    addEventListener("click", onSkip, true);
    addEventListener("keydown", onSkip, true);
    addEventListener("resize", onResize);
    var guard = setTimeout(finish, 7000);

    function frame(ts) {
      if (done) return;
      if (!t0) { t0 = ts; lastTick = ts; }
      var sec = (ts - t0) / 1000, dt = Math.min(0.05, (ts - lastTick) / 1000); lastTick = ts;
      ctx.clearRect(0, 0, innerWidth, innerHeight);

      // 尚未落位的目标画虚线槽位
      for (var i = 0; i < T.length; i++) if (T[i].state !== "placed") dashed(T[i]);

      var active = false;
      for (var i = 0; i < cursors.length; i++) {
        var c = cursors[i];
        if (c.st === "done") { c.fade = Math.max(0, c.fade - dt * 3.2); if (c.fade > 0) drawCursor(c, c.fade); continue; }
        active = true;
        var t = T[c.q[c.qi]];
        if (!t) { c.st = "done"; continue; }
        c.px = c.x; c.py = c.y;
        if (c.st === "wait") {
          if (sec >= c.delay) {
            c.st = "fly"; c.t0 = sec;
            var tx = t.x + t.w / 2, ty = t.y + t.h / 2;
            c.sx = c.x; c.sy = c.y;
            c.cx = (c.sx + tx) / 2 + (i % 2 ? -90 : 90); c.cy = (c.sy + ty) / 2 - 70;
          } else continue;
        }
        if (c.st === "fly") {
          var p = Math.min(1, (sec - c.t0) / c.dur), e = 1 - Math.pow(1 - p, 3), u = 1 - e;
          var tx2 = t.x + t.w / 2, ty2 = t.y + t.h / 2;
          c.x = u * u * c.sx + 2 * u * e * c.cx + e * e * tx2;
          c.y = u * u * c.sy + 2 * u * e * c.cy + e * e * ty2;
          ghost(t, c.x, c.y, sec * 7);
          if (p >= 1) {
            c.st = "place"; c.placedAt = sec;
            t.state = "placed"; t.ring = sec;
            t.el.style.transition = "opacity .28s var(--ease-out,cubic-bezier(.22,1,.36,1))";
            t.el.style.opacity = "1";
          }
        } else if (c.st === "place") {
          c.x = t.x + t.w / 2; c.y = t.y + t.h / 2;
          if (sec - c.placedAt >= 0.14) { c.qi++; c.st = t && c.q[c.qi] != null ? "fly" : "done"; if (c.st === "fly") { c.t0 = sec; c.sx = c.x; c.sy = c.y; var nt = T[c.q[c.qi]]; c.cx = (c.sx + nt.x + nt.w / 2) / 2 + (i % 2 ? 80 : -80); c.cy = (c.sy + nt.y) / 2 - 60; } }
        }
        drawCursor(c, 1);
      }

      // 落位涟漪（outpostSwarm）
      for (var k = 0; k < T.length; k++) {
        if (!T[k].ring) continue;
        var a = (sec - T[k].ring) / 0.6;
        if (a < 1) {
          ctx.globalAlpha = (1 - a) * 0.65; ctx.strokeStyle = "rgba(108,182,255,.9)"; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(T[k].x + T[k].w / 2, T[k].y + T[k].h / 2, 10 + a * 46, 0, 6.283); ctx.stroke();
          ctx.globalAlpha = 1;
        }
      }

      var anyLeft = T.some(function (t) { return t.state !== "placed"; });
      if (!anyLeft) {
        if (!allDoneAt) allDoneAt = ts;
        if (ts - allDoneAt > 650 || !active) { clearTimeout(guard); finish(); return; }
      }
      raf = requestAnimationFrame(frame);
    }
    if (typeof opts.onStart === "function") { try { opts.onStart(); } catch (e) {} }
    raf = requestAnimationFrame(frame);
    return true;
  };
})();
