/* 我的星图：登录 / 编辑人格 / 云端剪报 / 心情 / 时光胶囊 / 偏好权重 */
(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var PERSONA_NOTE = {
    default: "克制、温暖，偶尔带一点不刻薄的幽默",
    serious: "严谨、简洁，像一位老派主编，不抒情",
    witty: "毒舌但不刻薄，爱用反问和冷幽默",
    literary: "文艺，多意象，句子有节奏感"
  };
  var me = null;

  function post(path, body) {
    return ND.api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function empty(host, text) {
    var d = document.createElement("div"); d.className = "me-empty";
    var img = document.createElement("img"); img.src = ND.base + "assets/img/hoshino/bust.webp"; img.alt = ""; img.loading = "lazy";
    d.appendChild(img); d.appendChild(document.createTextNode(text));
    host.appendChild(d);
  }

  function render() {
    $("gate").hidden = !!me;
    $("desk").hidden = !me;
    if (!me) { renderInto($("local-prefs"), ND.pref ? ND.pref.weights() : {}, "本机记录（localStorage）· 在正刊收藏一格（+2）或停留半分钟（+1）后回来刷新，这里会变"); return; }
    $("me-name").textContent = me.name;
    $("me-avatar").src = me.avatar;
    $("persona").value = me.persona || "default";
    $("persona-note").textContent = PERSONA_NOTE[me.persona || "default"] || "";
    loadClips(); loadPrefs();
  }

  function loadClips() {
    ND.api("/api/clips").then(function (r) {
      var host = $("clips"); host.innerHTML = "";
      $("clip-count").textContent = r.count;
      try { localStorage.setItem("nd:clipCount", String(r.count)); } catch (e) {}
      if (!r.items.length) return empty(host, "剪报夹还是空的。正刊里点每格的星标，那一格就会收进来。");
      r.items.forEach(function (k) {
        var li = document.createElement("li"); li.className = "me-clip";
        if (k.img) { var im = document.createElement("img"); im.src = ND.state.offline ? "" : ((ND.state.apiBase || "") + "/api/image?url=" + encodeURIComponent(k.img)); if (!im.src) im.removeAttribute("src"); im.alt = ""; im.loading = "lazy"; li.appendChild(im); }
        var tx = document.createElement("div"); tx.className = "me-clip-text";
        tx.innerHTML = "<b>" + esc(k.label) + "</b><span>" + esc(k.text) + "</span><small>" + esc(k.at) + "</small>";
        li.appendChild(tx);
        var del = document.createElement("button"); del.className = "me-del"; del.textContent = "撕下"; del.setAttribute("aria-label", "删除这条剪报");
        del.addEventListener("click", function () {
          ND.api("/api/clips/" + encodeURIComponent(k.id), { method: "DELETE" }).then(function (x) {
            if (x.ok) { li.remove(); $("clip-count").textContent = x.count; try { localStorage.setItem("nd:clipCount", String(x.count)); } catch (e) {} ND.toast("已撕下"); }
          }).catch(function (e) { ND.toast(e.message || "没删掉"); });
        });
        li.appendChild(del); host.appendChild(li);
      });
    }).catch(function (e) { $("clips").innerHTML = ""; empty($("clips"), "云端剪报没取到：" + (e.message || "网络问题")); });
  }
  function renderPrefs(prefs, note) { renderInto($("prefs"), prefs, note); }
  function renderInto(host, prefs, note) {
    if (!host) return;
    host.innerHTML = "";
    var keys = Object.keys(prefs || {}).filter(function (k) { return prefs[k] > 0; }).sort(function (a, b) { return prefs[b] - prefs[a]; });
    var head = document.createElement("p"); head.className = "me-hint"; head.textContent = note; host.appendChild(head);
    if (!keys.length) return empty(host, "还没有偏好记录。在正刊里收藏一格（+2）、停留半分钟（+1）或读完一期（+1），常看的栏目会自己排到前面。");
    var max = prefs[keys[0]] || 1;
    keys.forEach(function (k) {
      var row = document.createElement("div"); row.className = "me-pref";
      row.innerHTML = "<span>" + esc(k) + "</span><i><b style=\"width:" + Math.round(prefs[k] / max * 100) + "%\"></b></i><em>" + prefs[k] + "</em>";
      host.appendChild(row);
    });
  }
  function loadPrefs() {
    var local = function () { renderPrefs(ND.pref ? ND.pref.weights() : {}, "云端暂不可达，先显示本机记录（localStorage）"); };
    if (!me || !ND.pref) return local();
    ND.api("/api/memory").then(function (r) {
      renderPrefs(ND.pref.merge(r.prefs), "云端 + 本机合并（逐栏目取较大值）");
      var mem = $("memory"); mem.innerHTML = "";
      (r.memory || []).slice(0, 3).forEach(function (m) { var li = document.createElement("li"); li.textContent = m; mem.appendChild(li); });
      if (!mem.children.length) mem.innerHTML = "<li class=\"dim\">主编还没记住什么。</li>";
    }).catch(local);
  }

  /* —— 情绪星图：本月心情曲线 —— */
  function loadMood() {
    ND.api("/api/mood").then(function (r) {
      $("mood-month").textContent = r.month;
      var svg = $("mood-chart"), list = $("mood-list"); list.innerHTML = "";
      var items = (r.items || []).slice().sort(function (a, b) { return a.day.localeCompare(b.day); });
      var days = new Date(Number(r.month.slice(0, 4)), Number(r.month.slice(5, 7)), 0).getDate();
      var pts = items.map(function (m) { var d = Number(m.day.slice(8, 10)); return [10 + (d - 1) / (days - 1) * 280, 95 - (m.score - 1) / 4 * 80, m]; });
      var path = pts.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" ");
      svg.innerHTML = '<line x1="10" y1="95" x2="290" y2="95" stroke="rgba(120,120,120,.35)" stroke-width="1"/><line x1="10" y1="15" x2="290" y2="15" stroke="rgba(120,120,120,.15)" stroke-width="1"/>' +
        (path ? '<path d="' + path + '" fill="none" stroke="#c8553d" stroke-width="2" stroke-linejoin="round"/>' : "") +
        pts.map(function (p) { return '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="4" fill="' + (p[2].score <= 2 ? "#4da3ff" : "#f4f7fb") + '"/>'; }).join("");
      if (!items.length) { list.innerHTML = '<li class="dim">这个月还没记录。</li>'; return; }
      items.slice(-5).reverse().forEach(function (m) { var li = document.createElement("li"); li.textContent = m.day.slice(5) + " · " + m.score + " 分" + (m.text ? " · " + m.text : ""); list.appendChild(li); });
    }).catch(function () {});
  }
  if (me) loadMood();
  var origRender = render;
  render = function () { origRender(); if (me) loadMood(); };

  /* —— 表单 —— */
  var authMode = "login";
  $("a-login").addEventListener("click", function () { authMode = "login"; $("auth-form").requestSubmit(); });
  $("a-reg").addEventListener("click", function () { authMode = "register"; $("auth-form").requestSubmit(); });
  $("auth-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("a-name").value.trim(), pass = $("a-pass").value;
    var mode = authMode;
    post("/api/auth/" + mode, { name: name, pass: pass }).then(function (r) {
      me = r.user; ND.state.me = me; $("auth-err").textContent = "";
      var n = document.getElementById("nav-me-name"); if (n) n.textContent = me.name;
      render(); ND.toast(mode === "login" ? "欢迎回来" : "账号建好了，欢迎");
    }).catch(function (err) { $("auth-err").textContent = err.message || "没成功，稍后再试"; });
  });
  $("logout").addEventListener("click", function () {
    post("/api/auth/logout").then(function () { me = null; ND.state.me = null; render(); ND.toast("已退出"); });
  });
  $("persona").addEventListener("change", function () {
    post("/api/persona", { persona: this.value }).then(function (r) {
      me.persona = r.persona.key; $("persona-note").textContent = r.persona.style; ND.toast("明天起由这位「星野」写刊首语");
    });
  });
  $("mood-form").addEventListener("submit", function (e) {
    e.preventDefault();
    post("/api/mood", { score: Number($("mood-score").value), text: $("mood-text").value.trim() }).then(function () { $("mood-text").value = ""; ND.toast("记下了，明天的刊首语会轻轻回应"); loadMood(); });
  });
  $("capsule-form").addEventListener("submit", function (e) {
    e.preventDefault();
    post("/api/capsules", { text: $("cap-text").value.trim(), days: Number($("cap-days").value) }).then(function (r) {
      $("cap-text").value = ""; $("cap-until").textContent = "已封好，" + r.item.unlock + " 出现在那天的头版。";
    }).catch(function (err) { $("cap-until").textContent = err.message || "没封上"; });
  });

  window.ND.mountNav();
  ND.me(true).then(function (u) { me = u; render(); });
})();
