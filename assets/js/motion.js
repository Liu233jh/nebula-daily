/* 星日报 · 统一动效语言（各据点共用）
 * - spring(): 五弹簧木偶使用的积分器，原样来自 nebula-site
 * - parallax(): 背景层阻尼视差（A 版阻尼系数 0.075），支持任意多层不同系数
 * - reduced-motion 下两者都不启动
 */
(function () {
  "use strict";
  var ND = (window.ND = window.ND || {});
  var reduced = ND.reduced;

  /** 半隐式欧拉弹簧：a = (target - x) * k - v * d */
  ND.spring = function (s, target, k, d, dt) {
    var a = (target - s.x) * k - s.v * d;
    s.v += a * dt; s.x += s.v * dt;
    return s.x;
  };
  ND.springState = function () { return { x: 0, v: 0 }; };

  /**
   * 阻尼视差：layers = [{el, kx, ky}]，鼠标位置归一化到 [-1,1] 乘系数得到位移
   * 使用 rAF 循环里 cx += (tx - cx) * 0.075 的"阻尼跟随"，不是直接跟随
   */
  ND.parallax = function (layers, opts) {
    if (reduced) return { stop: function () {} };
    var tx = 0, ty = 0, cx = 0, cy = 0, run = true;
    var damp = (opts && opts.damp) || 0.075;
    function onMove(e) {
      tx = (e.clientX / window.innerWidth - 0.5) * 2;
      ty = (e.clientY / window.innerHeight - 0.5) * 2;
    }
    function onTilt(g) {
      if (!g || !g.gamma) return;
      tx = Math.max(-1, Math.min(1, g.gamma / 25));
      ty = Math.max(-1, Math.min(1, (g.beta - 45) / 30));
    }
    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("deviceorientation", onTilt, { passive: true });
    (function loop() {
      if (!run) return;
      cx += (tx - cx) * damp; cy += (ty - cy) * damp;
      for (var i = 0; i < layers.length; i++) {
        var l = layers[i];
        l.el.style.transform = "translate3d(" + (-cx * (l.kx || 20)).toFixed(2) + "px," + (-cy * (l.ky || 12)).toFixed(2) + "px,0)";
      }
      requestAnimationFrame(loop);
    })();
    return { stop: function () { run = false; window.removeEventListener("mousemove", onMove); window.removeEventListener("deviceorientation", onTilt); } };
  };
})();
