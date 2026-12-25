/* 星日报 · 全站共用脚本：接口访问（含静态快照降级）、导航、转场、期号、提示
 * 由各页面在 <head> 之后第一个引入；不依赖任何框架。
 */
(function () {
  "use strict";
  try { if (sessionStorage.getItem("nd:nav")) document.documentElement.classList.add("nav-arrive"); } catch (e) {}
  var ND = (window.ND = window.ND || {});
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  ND.reduced = reduced;

  /* ---------- 期号与邮戳（从今日盲盒 app.js 抽出，三刊同源，按北京时间）---------- */
  function bjDate() { return new Date(Date.now() + 8 * 3600 * 1000); }
  function pad(n) { return String(n).padStart(2, "0"); }
  ND.dateKey = function () { var d = bjDate(); return d.getUTCFullYear() + "-" + pad(d.getUTCMonth() + 1) + "-" + pad(d.getUTCDate()); };
  ND.issue = function () {
    var d = bjDate(), s = Date.UTC(d.getUTCFullYear(), 0, 0), day = Math.floor((d.getTime() - s) / 86400000);
    return { no: day, iso: ND.dateKey().replace(/-/g, "."), wd: "日一二三四五六"[d.getUTCDay()], hour: d.getUTCHours() };
  };
  ND.stamp = function (no, iso) {
    var star = '<path d="M12 2.5l2.2 6.3 6.7.2-5.3 4 1.9 6.5L12 15.6 6.5 19.5l1.9-6.5-5.3-4 6.7-.2z"/>';
    return '<svg class="stamp-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11.2" fill="none" stroke="currentColor" stroke-width=".7"/><circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width=".4" stroke-dasharray="1.2 1.1"/>' + star + '</svg>';
  };

  /* ---------- 接口访问：同域 /api；探测失败则切到静态快照（GitHub Pages 用）---------- */
  var state = (ND.state = { offline: null, snapshot: null, apiBase: (window.ND_API_BASE || "").replace(/\/+$/, ""), me: undefined });
  function abs(path) { return state.apiBase + path; }
  function snapPath() {
    // 页面在 /special/ 子目录时，快照在上一级
    return location.pathname.replace(/\/[^/]*$/, "/").replace(/\/special\/$/, "/") + "snapshot.json";
  }
  ND.api = function (path, opts) {
    opts = opts || {};
    if (state.offline) return Promise.reject(Object.assign(new Error("静态快照模式"), { offline: true }));
    return fetch(abs(path), Object.assign({ credentials: "include", headers: { Accept: "application/json" } }, opts))
      .then(function (r) {
        var ct = r.headers.get("content-type") || "";
        if (!ct.includes("json")) throw Object.assign(new Error("非接口响应 " + r.status), { status: 404 });
        return r.json();
      })
      .then(function (j) {
        if (j && j.ok === false && j.error && /未知接口/.test(j.error)) throw Object.assign(new Error(j.error), { status: 404 });
        return j;
      })
      .catch(function (e) {
        if (e.offline) throw e;
        // 404 / 网络错误不等于"没有后端"：先探一次 /api/health，探测也失败才判定为静态站
        var noBackend = e instanceof TypeError ? fetch(abs("/api/health")).then(function () { return false; }).catch(function () { return true; })
          : e.status === 404 ? fetch(abs("/api/health")).then(function (r) { return !r.ok; }).catch(function () { return true; })
          : Promise.resolve(false);
        return noBackend.then(function (offline) {
          if (!offline) throw e;
          state.offline = true;
          return ND.loadSnapshot().then(function () { throw Object.assign(new Error("静态快照模式"), { offline: true }); });
        });
      });
  };
  var snapshotPromise = null;
  ND.loadSnapshot = function () {
    if (state.snapshot) return Promise.resolve(state.snapshot);
    if (!snapshotPromise) {
      snapshotPromise = fetch(snapPath(), { cache: "no-store" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { state.snapshot = j || {}; return state.snapshot; });
    }
    return snapshotPromise;
  };
  /** 静态快照里有的数据直接给；没有的报"此格空" */
  ND.fromSnapshot = function (path) {
    var s = state.snapshot || {}, m;
    // build-static 把整刊直接写在顶层（s.issue 只是期号元信息，别拿错）
    var iss = s.foreword && s.boards ? s : (s.issue && s.issue.boards ? s.issue : null);
    if (path === "/api/issue/today") return iss ? Promise.resolve(Object.assign({ ok: true, snapshot: true }, iss)) : Promise.reject(Object.assign(new Error("快照为空"), { offline: true }));
    if (path === "/api/quote/today") return Promise.resolve({ ok: true, data: iss && iss.quote });
    if (path === "/api/needle") return Promise.resolve(iss && iss.needle);
    if ((m = path.match(/^\/api\/board\/([a-z]+)(\?|$)/))) {
      var b = iss && iss.boards && iss.boards[m[1]];
      if (b && !/[?&]fresh=1/.test(path)) return Promise.resolve({ ok: true, data: b });
    }
    return Promise.reject(Object.assign(new Error("静态快照里没有这一格"), { offline: true }));
  };
  /** 统一取数：在线走接口，离线走快照，都没有就交给调用方画"此格空" */
  ND.get = function (path, opts) {
    return ND.api(path, opts).catch(function (e) {
      // 快照可能还在加载（另一个请求先触发了探测），等它到位再查
      if (e.offline) return ND.loadSnapshot().then(function () { return ND.fromSnapshot(path); });
      throw e;
    });
  };

  /* ---------- 登录态 ---------- */
  ND.me = function (force) {
    if (state.me !== undefined && !force) return Promise.resolve(state.me);
    return ND.api("/api/auth/me").then(function (r) { state.me = r.user || null; return state.me; })
      .catch(function () { state.me = null; return null; });
  };

  /* ---------- 阅读状态：读过的栏目点亮（按期号存）---------- */
  ND.readSet = function () { try { return JSON.parse(localStorage.getItem("nd:read:" + ND.issue().no) || "[]"); } catch (e) { return []; } };
  ND.markRead = function (id) {
    var set = ND.readSet();
    if (set.indexOf(id) >= 0) return;
    set.push(id);
    try { localStorage.setItem("nd:read:" + ND.issue().no, JSON.stringify(set)); } catch (e) {}
    try { localStorage.setItem("nd:lastRead", ND.dateKey()); } catch (e) {}
  };
  /** 主星光晕：收藏越多越亮（阶段 2 起以云端收藏数为准） */
  ND.clipCount = function () {
    var n = 0;
    try { n = JSON.parse(localStorage.getItem("mashup:favs:v3") || "[]").length; } catch (e) {}
    try { n += JSON.parse(localStorage.getItem("luozhen.shelf.v1") || '{"items":[]}').items.length; } catch (e) {}
    var c = parseInt(localStorage.getItem("nd:clipCount") || "0", 10);
    return Math.max(n, isNaN(c) ? 0 : c);
  };

  /* ---------- 导航条注入 ---------- */
  // 顶部导航只留 5 项：正刊 / 副刊 / 特刊 / 金句库 / 我的（右侧头像即「我的」）；盲盒、声音刊、往期、年度星图、双人合刊都从「特刊」目录进入
  var PAGES = [["paper.html", "正刊"], ["music.html", "副刊"], ["special.html", "特刊"], ["quotes.html", "金句库"]];
  ND.mountNav = function () {
    var el = document.getElementById("site-nav");
    if (!el) return;
    var page = document.body.getAttribute("data-page") || "";
    var depth = location.pathname.indexOf("/special/") >= 0 ? "../" : "";
    ND.base = depth;
    var links = PAGES.map(function (p) {
      var on = p[0] === page ? ' class="on" aria-current="page"' : "";
      return '<a href="' + depth + p[0] + '" data-go' + on + '>' + p[1] + "</a>";
    }).join("");
    // 哨兵：导航渲染后给 html 打 nd-ready 标记（供自测脚本确认 DOM 就位）
    document.documentElement.classList.add("nd-ready");
    el.innerHTML = '<a class="home" href="' + depth + 'index.html" data-go title="返回据点"><svg class="star" viewBox="0 0 24 24"><path d="M12 2.5l2.2 6.3 6.7.2-5.3 4 1.9 6.5L12 15.6 6.5 19.5l1.9-6.5-5.3-4 6.7-.2z"/></svg><span>返回据点</span></a>' +
      '<a class="brand" href="' + depth + 'index.html" data-go>星日报 · NEBULA DAILY</a>' +
      '<div class="links">' + links + '</div>' +
      '<a class="me" id="nav-me" href="' + depth + 'me.html" data-go><img src="' + depth + 'assets/img/hoshino/avatar.webp" alt="" loading="lazy"><span id="nav-me-name">我的</span><i class="dot"></i></a>';
    ND.me().then(function (u) {
      var a = document.getElementById("nav-me");
      if (!a) return;
      if (u) { a.classList.add("logged"); var n = document.getElementById("nav-me-name"); if (n) n.textContent = u.name; }
    });
  };

  /* ---------- 转场：星流（点击站内链接 → 铺幕 → 跳转 → 对方页面淡入）---------- */
  function ensureOverlay() {
    var t = document.getElementById("transition");
    if (t) return t;
    t = document.createElement("div"); t.id = "transition";
    t.innerHTML = '<div class="veil"></div><canvas></canvas>';
    document.body.appendChild(t);
    return t;
  }
  function starStream(t) {
    var c = t.querySelector("canvas"), dpr = Math.min(window.devicePixelRatio || 1, 2);
    c.width = innerWidth * dpr; c.height = innerHeight * dpr;
    var g = c.getContext("2d"); g.scale(dpr, dpr);
    var cx = innerWidth / 2, cy = innerHeight / 2, n = reduced ? 0 : 90, stars = [];
    for (var i = 0; i < n; i++) stars.push({ a: Math.random() * Math.PI * 2, r: 10 + Math.random() * 40, v: 4 + Math.random() * 14, l: 20 + Math.random() * 40 });
    var t0 = performance.now(), DUR = 420;
    (function frame(now) {
      var p = Math.min(1, (now - t0) / DUR);
      g.clearRect(0, 0, innerWidth, innerHeight);
      g.fillStyle = "rgba(232,241,255," + (0.9 * p) + ")";
      for (var i = 0; i < stars.length; i++) {
        var s = stars[i]; s.r += s.v * (1 + p);
        var x = cx + Math.cos(s.a) * s.r, y = cy + Math.sin(s.a) * s.r;
        var x2 = cx + Math.cos(s.a) * (s.r + s.l * (0.4 + p)), y2 = cy + Math.sin(s.a) * (s.r + s.l * (0.4 + p));
        g.strokeStyle = "rgba(232,241,255," + (0.9 * p) + ")"; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
      }
      if (p < 1) requestAnimationFrame(frame);
    })(t0);
  }
  var going = false;
  ND.go = function (href) {
    if (going) return; going = true;
    var t = ensureOverlay();
    if (reduced) { location.href = href; return; }
    t.classList.add("on");
    starStream(t);
    try { sessionStorage.setItem("nd:nav", "1"); } catch (e) {}
    setTimeout(function () { location.href = href; }, 340);
  };
  window.addEventListener("pageshow", function () {
    going = false;
    var t = document.getElementById("transition");
    if (t) t.classList.remove("on");
  });
  document.addEventListener("click", function (e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    var a = e.target.closest && e.target.closest("a[data-go]");
    if (!a) return;
    var href = a.getAttribute("href");
    if (!href || /^(https?:|mailto:|javascript:)/.test(href) || a.target === "_blank") return;
    e.preventDefault();
    ND.go(href);
  });

  /* ---------- 进场 ---------- */
  function enter() {
    var viaNav = null;
    try { viaNav = sessionStorage.getItem("nd:nav"); sessionStorage.removeItem("nd:nav"); } catch (e) {}
    if (reduced) { document.documentElement.classList.remove("nav-arrive"); return; }
    if (viaNav || document.documentElement.classList.contains("nav-arrive")) {
      var root = document.documentElement;
      root.classList.add("nav-arrive");
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        root.classList.add("arrive-in");
        setTimeout(function () { root.classList.remove("nav-arrive", "arrive-in"); }, 540);
      }); });
    }
  }

  /* ---------- 提示条 ---------- */
  var toastTimer;
  ND.toast = function (msg, ms) {
    var el = document.querySelector(".toast");
    if (!el) { el = document.createElement("div"); el.className = "toast"; document.body.appendChild(el); }
    el.textContent = msg;
    requestAnimationFrame(function () { el.classList.add("on"); });
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("on"); }, ms || 2200);
  };

  ND.esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };

  // 本文件可能在 <head> 里引入，此时 body 还不存在，等 DOM 可用再挂导航与进场
  if (document.body) { ND.mountNav(); enter(); }
  else document.addEventListener("DOMContentLoaded", function () { ND.mountNav(); enter(); });
})();
