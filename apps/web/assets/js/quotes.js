/* 金句库：按作者 / 主题 / 关键词 / 精选筛选，URL 同步状态（可分享），每页 24 条 */
(function () {
  "use strict";
  var ND = window.ND, ISSUE = ND.issue();
  document.getElementById("issue").textContent = "第 " + ISSUE.no + " 期 · " + ISSUE.iso + " 星期" + ISSUE.wd;
  document.getElementById("stamp").innerHTML = ND.stamp();
  document.getElementById("stamp").style.color = "var(--stamp)";

  var $ = function (id) { return document.getElementById(id); };
  var list = $("list"), state = { page: 1, pages: 1, total: 0, items: [] };

  function readURL() {
    var u = new URLSearchParams(location.search);
    $("q").value = u.get("q") || ""; $("theme").value = u.get("theme") || ""; $("author").value = u.get("author") || "";
    $("feat").checked = u.get("feat") === "1"; state.page = parseInt(u.get("page") || "1", 10) || 1;
  }
  function writeURL() {
    var p = new URLSearchParams();
    if ($("q").value.trim()) p.set("q", $("q").value.trim());
    if ($("theme").value) p.set("theme", $("theme").value);
    if ($("author").value) p.set("author", $("author").value);
    if ($("feat").checked) p.set("feat", "1");
    if (state.page > 1) p.set("page", String(state.page));
    history.replaceState(null, "", location.pathname + (p.toString() ? "?" + p : ""));
  }
  function hl(text) {
    var kw = $("q").value.trim();
    if (!kw) return ND.esc(text);
    var safe = ND.esc(text);
    return kw.split(/\s+/).filter(Boolean).reduce(function (s, k) { return s.replace(new RegExp("(" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"), "<mark>$1</mark>"); }, safe);
  }
  function fillSelects(authors, themes) {
    var a = $("author"), t = $("theme"), curA = a.value, curT = t.value;
    a.innerHTML = '<option value="">全部作者</option>' + Object.keys(authors).filter(Boolean).sort(function (x, y) { return authors[y] - authors[x]; }).map(function (k) { return '<option value="' + ND.esc(k) + '">' + ND.esc(k) + "（" + authors[k] + "）</option>"; }).join("");
    t.innerHTML = '<option value="">全部主题</option>' + Object.keys(themes).sort(function (x, y) { return themes[y] - themes[x]; }).map(function (k) { return '<option value="' + ND.esc(k) + '">' + ND.esc(k) + "（" + themes[k] + "）</option>"; }).join("");
    a.value = curA; t.value = curT;
  }
  function load() {
    var p = new URLSearchParams();
    if ($("q").value.trim()) p.set("q", $("q").value.trim());
    if ($("theme").value) p.set("theme", $("theme").value);
    if ($("author").value) p.set("author", $("author").value);
    if ($("feat").checked) p.set("scope", "featured");
    if ($("mine").checked) p.set("scope", "mine"); // 只看我的（登录后可见）
    p.set("page", String(state.page)); p.set("size", "24");
    $("stat").textContent = "加载中";
    ND.get("/api/quotes?" + p).then(function (r) {
      state.items = r.items || []; state.page = r.page; state.pages = r.pages; state.total = r.total;
      fillSelects(r.authors || {}, r.themes || {});
      render();
      writeURL();
    }).catch(function (e) {
      $("stat").textContent = "取不到";
      list.innerHTML = '<div class="q-item"><p class="t">静态快照里没有金句库。</p><p class="m">' + ND.esc(e && e.message) + '</p></div>';
    });
  }
  function render() {
    $("stat").textContent = state.total + " 条";
    $("resultLine").textContent = state.total ? "共 " + state.total + " 条 · 第 " + state.page + " / " + state.pages + " 页" : "没有匹配的句子，换个关键词试试。";
    $("pageNo").textContent = state.page + " / " + state.pages;
    $("prev").disabled = state.page <= 1; $("next").disabled = state.page >= state.pages;
    list.innerHTML = "";
    state.items.forEach(function (q) {
      var d = document.createElement("article"); d.className = "q-item";
      d.innerHTML = '<p class="t">' + hl(q.text) + '</p><div class="m"><span>' + hl(q.author || "无名氏") + '</span><span>' + hl(q.source || "") + '</span>' + (q.featured ? '<span class="tag">精选</span>' : "") + (q.origin === "user" ? '<span class="tag">我写的</span>' : "") + '</div>';
      // 收藏到剪报夹（与正刊共用同一结构）
      var st = document.createElement("button"); st.type = "button"; st.className = "fav"; st.setAttribute("aria-label", "收进剪报夹");
      st.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.4l2.6 5.4 5.9.8-4.3 4.2 1 5.9-5.2-2.9-5.2 2.9 1-5.9-4.3-4.2 5.9-.8z"/></svg>';
      var favId = "quote|" + q.id;
      function favs() { try { return JSON.parse(localStorage.getItem("mashup:favs:v3") || "[]"); } catch (e) { return []; } }
      function isOn() { return favs().some(function (f) { return f.id === favId; }); }
      st.classList.toggle("on", isOn());
      st.addEventListener("click", function () {
        var arr = favs(), i = arr.findIndex(function (f) { return f.id === favId; });
        if (i > -1) arr.splice(i, 1);
        else arr.unshift({ id: favId, label: "金句", board: "quote", at: new Date().toISOString().slice(0, 16).replace("T", " "), img: "", text: "「" + q.text + "」" + (q.author ? "——" + q.author : "") });
        try { localStorage.setItem("mashup:favs:v3", JSON.stringify(arr)); localStorage.setItem("nd:clipCount", String(arr.length)); } catch (e) {}
        st.classList.toggle("on", isOn());
        if (ND.state.me) ND.api("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "clip", board: "quote" }) }).catch(function () {});
        ND.toast(isOn() ? "已收进剪报夹" : "已撕下");
      });
      d.appendChild(st);
      list.appendChild(d);
    });
  }
  $("filter").addEventListener("submit", function (e) { e.preventDefault(); state.page = 1; load(); });
  $("theme").addEventListener("change", function () { state.page = 1; load(); });
  $("author").addEventListener("change", function () { state.page = 1; load(); });
  $("feat").addEventListener("change", function () { state.page = 1; load(); });
  $("q").addEventListener("input", function () { clearTimeout(window.__qt); window.__qt = setTimeout(function () { state.page = 1; load(); }, 300); });
  $("prev").addEventListener("click", function () { if (state.page > 1) { state.page--; load(); scrollTo(0, 0); } });
  $("next").addEventListener("click", function () { if (state.page < state.pages) { state.page++; load(); scrollTo(0, 0); } });

  /* 写一句：登录存云端，否则存本机 */
  var modal = $("writeModal");
  $("writeBtn").addEventListener("click", function () { modal.classList.add("open"); $("wText").focus(); });
  modal.querySelector('[data-close="w"]').addEventListener("click", function () { modal.classList.remove("open"); });
  modal.addEventListener("click", function (e) { if (e.target === modal) modal.classList.remove("open"); });
  modal.querySelector("form").addEventListener("submit", function (e) {
    e.preventDefault();
    var text = $("wText").value.trim(); if (!text) return;
    var q = { text: text, author: $("wAuthor").value.trim() || "我", source: "我写的", themes: ($("wThemes").value || "").split(/[、,，\s]+/).filter(Boolean), at: new Date().toISOString() };
    modal.classList.remove("open"); $("wText").value = "";
    if (ND.state.me) ND.api("/api/quotes/mine", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(q) }).then(function () { ND.toast("已存到你的金句库"); load(); }).catch(function () { ND.toast("没存上，稍后再试"); });
    else { try { var arr = JSON.parse(localStorage.getItem("nd:myquotes") || "[]"); arr.push(q); localStorage.setItem("nd:myquotes", JSON.stringify(arr)); ND.toast("未登录：先存在本机"); } catch (err) {} }
  });
  try {
    var sites = JSON.parse(localStorage.getItem("nd:read:sites:" + ISSUE.no) || "[]");
    if (sites.indexOf("quotes") < 0) { sites.push("quotes"); localStorage.setItem("nd:read:sites:" + ISSUE.no, JSON.stringify(sites)); }
  } catch (e) {}
  readURL(); load();
})();

/* 阶段 2：登录后显示「只看我的」 */
if (window.ND) ND.me().then(function (u) { if (u) $("mineWrap").hidden = false; });
$("mine").addEventListener("change", function () { state.page = 1; load(); });
