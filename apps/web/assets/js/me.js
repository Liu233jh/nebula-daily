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
    if (!me) return;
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
  function loadPrefs() {
    ND.api("/api/memory").then(function (r) {
      var host = $("prefs"); host.innerHTML = "";
      var keys = Object.keys(r.prefs || {}).filter(function (k) { return r.prefs[k] > 0; }).sort(function (a, b) { return r.prefs[b] - r.prefs[a]; });
      if (!keys.length) return empty(host, "还没有偏好记录。多读几期，常看的栏目会自己排到前面。");
      var max = r.prefs[keys[0]] || 1;
      keys.forEach(function (k) {
        var row = document.createElement("div"); row.className = "me-pref";
        row.innerHTML = "<span>" + esc(k) + "</span><i><b style=\"width:" + Math.round(r.prefs[k] / max * 100) + "%\"></b></i><em>" + r.prefs[k] + "</em>";
        host.appendChild(row);
      });
      var mem = $("memory"); mem.innerHTML = "";
      (r.memory || []).slice(0, 3).forEach(function (m) { var li = document.createElement("li"); li.textContent = m; mem.appendChild(li); });
      if (!mem.children.length) mem.innerHTML = "<li class=\"dim\">主编还没记住什么。</li>";
    }).catch(function () {});
  }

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
    post("/api/mood", { score: Number($("mood-score").value), text: $("mood-text").value.trim() }).then(function () { $("mood-text").value = ""; ND.toast("记下了，明天的刊首语会轻轻回应"); });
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
