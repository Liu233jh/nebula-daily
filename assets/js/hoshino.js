/* 星日报 · 主编星野：星图门户主星旁的守望者
 * - 木偶：复活 nebula-site 的五弹簧（发束 L/R、下摆 R2、刘海 F、身体倾斜 H），参数原样
 * - 眼睛：睁 / 闭两态素材。白天（06–23 点）睁眼、随机眨眼、视线跟随指针；深夜闭眼打盹
 * - 小气泡：say(text)。首次访问一句话引导；新特刊 / 时光胶囊到期时轻提醒（由页面决定何时调用）
 * - 性能：素材 247KB（原 0.9MB），在首屏绘制完成后才加载；reduced-motion 下静止但保留昼夜状态
 */
(function () {
  "use strict";
  var ND = (window.ND = window.ND || {});
  var A = (window.ND_HOSHINO_BASE || "") + "assets/img/hoshino/";
  var LAYERS = [
    ["h-base", "pbase.webp"], ["h-eye h-open", "eopen.webp"], ["h-eye h-closed", "eclosed.webp"],
    ["h-left", "pleft.webp"], ["h-rtop", "rtop.webp"], ["h-rbot", "rbot.webp"], ["h-bangs", "bangs.webp"]
  ];
  var sleep = false, blinkTimer = null, bubbleTimer = null, api = null;

  ND.isNight = function () { var h = ND.issue().hour; return h >= 23 || h < 6; };

  ND.hoshino = function (host, opts) {
    if (!host || api) return api;
    opts = opts || {};
    host.classList.add("hoshino");
    if (ND.isNight()) host.setAttribute("data-state", "sleep"); else host.setAttribute("data-state", "awake");
    host.innerHTML = '<div class="h-body">' + LAYERS.map(function (l) { return '<img class="' + l[0] + '" alt="" decoding="async">'; }).join("") + "</div>" +
      '<div class="h-bubble" role="status" aria-live="polite"><span></span></div>';
    var body = host.querySelector(".h-body"), bubble = host.querySelector(".h-bubble"), label = bubble.querySelector("span");
    var q = function (c) { return host.querySelector(c); };
    var img = {};
    // 用完整类名作键：两只眼睛层都以 h-eye 开头，只按第一个类名取会撞在一起（曾导致睁眼层被塞成闭眼图）
    LAYERS.forEach(function (l) { img[l[0]] = q("." + l[0].split(" ").join(".")); });

    // 首屏绘制完再加载素材；图层顺序 身体 → 眼睛 → 发束 → 刘海
    function load() { LAYERS.forEach(function (l) { if (img[l[0]]) img[l[0]].src = A + l[1]; }); }
    if ("requestIdleCallback" in window) requestIdleCallback(load, { timeout: 1500 }); else window.addEventListener("load", load);

    function setSleep(on) {
      sleep = on;
      host.setAttribute("data-state", on ? "sleep" : "awake");
    }
    setSleep(ND.isNight());

    /* 眨眼：3.2–7.4 秒一次，22% 概率连眨两下（沿用 nebula-site） */
    function blink(times) {
      if (sleep) return;
      host.classList.add("blink");
      setTimeout(function () {
        host.classList.remove("blink");
        if (times > 1) setTimeout(function () { blink(times - 1); }, 240);
      }, 320);
    }
    function loop() { blink(Math.random() < 0.22 ? 2 : 1); blinkTimer = setTimeout(loop, 3200 + Math.random() * 4200); }
    if (!ND.reduced) setTimeout(loop, 2200);

    /* 木偶 + 视线：弹簧参数原样来自 nebula-site 的五弹簧 */
    var fine = matchMedia("(pointer:fine)").matches;
    if (!ND.reduced) {
      var L = img["h-base"] && q(".h-left"), R = q(".h-rtop"), R2 = q(".h-rbot"), B = q(".h-base"), F = q(".h-bangs");
      var sL = ND.springState(), sR = ND.springState(), sR2 = ND.springState(), sH = ND.springState(), sF = ND.springState(), sG = ND.springState();
      var mv = 0, lastX = null, gx = 0, gy = 0, cx = 0, cy = 0;
      if (fine) {
        window.addEventListener("mousemove", function (e) {
          if (lastX !== null) mv += (e.clientX - lastX) * 0.018;
          lastX = e.clientX;
          var r = host.getBoundingClientRect();
          gx = Math.max(-1, Math.min(1, (e.clientX - (r.left + r.width / 2)) / (r.width * 1.2)));
          gy = Math.max(-1, Math.min(1, (e.clientY - (r.top + r.height * 0.3)) / (r.height * 1.2)));
        }, { passive: true });
      }
      var t = Math.random() * 10, last = performance.now();
      (function frame(now) {
        var dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
        mv *= 0.93;
        var windL = Math.sin(t * 0.85) * 2.4 + Math.sin(t * 1.9 + 1.1) * 0.85;
        var windR = Math.sin(t * 0.72 + 0.6) * 2.6 + Math.sin(t * 1.55) * 0.9;
        var aL = ND.spring(sL, windL + mv * 2.2, 26, 5.2, dt);
        var aR = ND.spring(sR, windR - mv * 1.8, 22, 7.5, dt);
        L.style.transform = "rotate(" + Math.max(-9, Math.min(9, aL)).toFixed(3) + "deg)";
        R.style.transform = "rotate(" + Math.max(-5.5, Math.min(5.5, aR)).toFixed(3) + "deg)";
        var w2 = Math.sin((t - 0.42) * 0.72 + 0.6) * 1.5 + Math.sin((t - 0.42) * 1.55) * 0.6;
        var aR2 = ND.spring(sR2, w2 * 0.6 - aR * 0.72, 26, 8.0, dt);
        R2.style.transform = "rotate(" + Math.max(-4.2, Math.min(4.2, aR2)).toFixed(3) + "deg)";
        var wf = Math.sin((t - 0.3) * 0.6) * 0.55 + Math.sin((t - 0.3) * 1.4) * 0.22;
        var aF = ND.spring(sF, wf + mv * 0.45, 14, 6.0, dt);
        F.style.transform = "rotate(" + Math.max(-1.6, Math.min(1.6, aF)).toFixed(3) + "deg)";
        var tilt = ND.spring(sH, Math.sin(t * 0.55) * 0.55 + mv * 0.08, 18, 6.0, dt);
        B.style.transform = "translateY(" + (Math.sin(t * 0.9) * 4.8).toFixed(2) + "px) rotate(" + tilt.toFixed(3) + "deg)";
        // 视线跟随：眼睛最多偏移 4px
        cx += (gx - cx) * 0.06; cy += (gy - cy) * 0.06;
        var gaze = "translate(" + (cx * 4).toFixed(2) + "px," + (cy * 2.5).toFixed(2) + "px)";
        q(".h-open").style.transform = gaze; q(".h-closed").style.transform = gaze;
        requestAnimationFrame(frame);
      })(last);
    }

    /* 小气泡 */
    function say(text, ms) {
      label.textContent = text;
      bubble.classList.add("on");
      clearTimeout(bubbleTimer);
      bubbleTimer = setTimeout(function () { bubble.classList.remove("on"); }, ms || 5200);
    }

    // 首次访问一句话引导；之后每天只说一次"早上好/晚上好"
    var seen = null;
    try { seen = localStorage.getItem("nd:seen"); } catch (e) {}
    var first = !seen;
    try { localStorage.setItem("nd:seen", ND.dateKey()); } catch (e) {}
    setTimeout(function () {
      if (first) say(sleep ? "夜里好，这里是星图。点中央的主星读今天的报纸，周围的小星是别处。" : "欢迎来到星图。点中央的主星读今天的报纸，周围的小星可以四处走走。", 8000);
      else if (opts.greet !== false) say(sleep ? "……（星野打了个盹，报纸照常出）" : (ND.issue().hour < 12 ? "早报到了。今天是第 " + ND.issue().no + " 期。" : "今天的第 " + ND.issue().no + " 期还在，慢慢看。"), 4200);
    }, 1400);

    api = {
      say: say,
      wake: function (on) { setSleep(!on); },
      isSleeping: function () { return sleep; }
    };
    // 跨过深夜 23 点时切换状态
    setInterval(function () { setSleep(ND.isNight()); }, 60000);
    return api;
  };
})();
