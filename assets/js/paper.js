/* 星日报 · 正刊版面逻辑（平移自今日盲盒 app.js，改动处均有注释）
 * 依赖 core.js 提供的 ND（接口/快照、期号、导航、转场）。 */
var SNAPSHOT = (window.ND && ND.state.offline) ? { boards: [] } : null; // 静态站模式下由 ND.fromSnapshot 提供数据

var ROWS = [
  { cls: "row-a", items: [
    { id: "weather", num: "01", title: "今日天气", src: "met.no" },
    { id: "pet", num: "02", title: "今日萌宠", src: "dog.ceo" },
    { id: "joke", num: "03", title: "冷笑话", src: "jokeapi" }
  ]},
  { cls: "row-b", items: [
    { id: "buzz", num: "04", title: "职场黑话", src: "corporate bs" },
    { id: "word", num: "05", title: "今日单词", src: "datamuse" }
  ]},
  { cls: "row-c", items: [
    { id: "anime", num: "06", title: "番剧推荐", src: "anilist" },
    { id: "deal", num: "07", title: "游戏特惠", src: "cheapshark" },
    { id: "meme", num: "08", title: "今日一图", src: "bing / acg" }
  ]},
  { cls: "row-d", items: [
    { id: "advice", num: "09", title: "今日建议", src: "advice slip" },
    { id: "quote", num: "10", title: "今日金句", src: "公版金句库" }
  ]}
];

var FAV_KEY = "mashup:favs:v3";
var THEME_KEY = "nd:theme"; // 旧键 mashup:theme 仍然兼容读取
var CITY_KEY = "mashup:city";
var state = { favs: [], round: {}, loaded: 0, ok: 0, data: {}, captured: null, busy: false, city: readCity(), order: null, issue: null, dwell: {} };
var BASE = (window.ND && ND.base) || "";

/* 城市：存在本地，换浏览器会回到默认的温州 */
function readCity() {
  try {
    var c = JSON.parse(localStorage.getItem(CITY_KEY) || "null");
    if (c && c.name && typeof c.lat === "number" && typeof c.lon === "number") return c;
  } catch (e) {}
  return null;
}

function el(tag, cls, txt) {
  var n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
}
function imageOf(s) { return s.img || s.src || s.cover || s.full || ""; }
function favIdOf(boardId, s) {
  return boardId + "|" + String(imageOf(s) || s.headline || s.word || s.title || "").slice(0, 80);
}

/* 期号 */
var ISSUE = ND.issue();
(function issue() {
  var day = ISSUE.no, iso = ISSUE.iso, wd = ISSUE.wd;
  document.getElementById("issue").textContent = "第 " + day + " 期 · " + iso + " 星期" + wd;
})();

/* 邮戳：期号与日期盖在报头 */
(function stamp() {
  var host = document.getElementById("stamp");
  if (!host) return;
  var d = new Date();
  var md = String(d.getMonth() + 1).padStart(2, "0") + "." + String(d.getDate()).padStart(2, "0");
  host.innerHTML =
    '<svg viewBox="0 0 120 120" aria-hidden="true">' +
      '<circle cx="60" cy="60" r="52" fill="none" stroke="currentColor" stroke-width="2" opacity=".9"></circle>' +
      '<circle cx="60" cy="60" r="44" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="3 4" opacity=".5"></circle>' +
      '<text x="60" y="40" text-anchor="middle" font-size="10.5" letter-spacing="2.4">NO. ' + ISSUE.no + '</text>' +
      '<text x="60" y="69" text-anchor="middle" font-size="17" font-weight="700" letter-spacing="3">\u661f\u65e5\u62a5</text>' +
      '<text x="60" y="86" text-anchor="middle" font-size="9" letter-spacing="1.4">' + md + '</text>' +
      '<circle cx="22" cy="60" r="1.8" opacity=".7"></circle>' +
      '<circle cx="98" cy="60" r="1.8" opacity=".7"></circle>' +
    '</svg>';
})();

/* 主题 */
function applyTheme(t) {
  document.documentElement.setAttribute("data-theme", t);
  try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
}
(function () {
  var q = new URLSearchParams(location.search).get("theme");
  var saved = null;
  try { saved = localStorage.getItem(THEME_KEY) || localStorage.getItem("mashup:theme"); } catch (e) {}
  applyTheme(q === "light" || q === "dark" ? q : (saved || "dark"));
})();
function toggleTheme() {
  applyTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark");
}
document.getElementById("themeBtn").addEventListener("click", toggleTheme);

/* 收藏 */
function loadFavs() {
  try {
    var raw = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
    state.favs = Array.isArray(raw) ? raw : [];
  } catch (e) { state.favs = []; }
}
function saveFavs() {
  try { localStorage.setItem(FAV_KEY, JSON.stringify(state.favs)); } catch (e) {}
}
function isFav(id) { return state.favs.some(function (f) { return f.id === id; }); }
function renderFavCount() {
  document.getElementById("favCnt").textContent = state.favs.length;
  document.getElementById("drawerCnt").textContent = state.favs.length + " 则";
}
function renderDrawer() {
  var list = document.getElementById("favList");
  list.innerHTML = "";
  if (!state.favs.length) {
    list.appendChild(el("div", "empty", "还没有剪下来的内容。点卡片右上角的细星标，就会收进这里。"));
    return;
  }
  state.favs.forEach(function (f, i) {
    var row = el("div", "fav-item");
    var body = el("div", "fi-body");
    body.appendChild(el("div", "fi-label", f.label));
    body.appendChild(el("div", "fi-text", f.text));
    var rm = el("button", "rm", "撕下");
    rm.type = "button";
    rm.addEventListener("click", function (ev) {
      ev.stopPropagation();
      state.favs.splice(i, 1);
      saveFavs(); renderFavCount(); renderDrawer(); refreshStars(); cloudSync();
    });
    row.appendChild(body); row.appendChild(rm);
    list.appendChild(row);
  });
}
function toggleFav(board, s) {
  var id = favIdOf(board.id, s);
  var idx = state.favs.findIndex(function (f) { return f.id === id; });
  if (idx > -1) state.favs.splice(idx, 1);
  else state.favs.unshift({
    id: id, label: board.title,
    board: board.id,
    at: new Date().toISOString().slice(0, 16).replace("T", " "),
    img: imageOf(s) || "",
    text: s.headline || s.definition || s.title || s.word || s.desc || "一条记录"
  });
  saveFavs(); renderFavCount(); renderDrawer(); refreshStars();
  try { localStorage.setItem("nd:clipCount", String(state.favs.length)); } catch (e) {}
  cloudSync();
  // 阶段 2：偏好回流——收藏 +2
  track("clip", board.id);
}
/* 云端剪报：登录后把本地剪报夹整包同步到服务端（只增不覆盖，服务端按 ID 去重） */
var syncTimer = null;
function cloudSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(function () {
    if (!window.ND || !ND.state.me) return;
    ND.api("/api/clips/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: state.favs }) })
      .then(function (r) { if (r && r.count != null) try { localStorage.setItem("nd:clipCount", String(r.count)); } catch (e) {} })
      .catch(function () {});
  }, 600);
}
/* 行为回流（阶段 2）：clip / highlight / dwell / share / open / read-end */
function track(type, board, extra) {
  if (!window.ND) return;
  var body = Object.assign({ type: type, board: board || null }, extra || {});
  // 先落本机（localStorage 偏好回流，未登录也可用），再在登录态同步给服务端
  if (ND.pref) ND.pref.track(type, board, extra);
  if (!ND.state.me) return;
  ND.api("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(function () {});
}

function refreshStars() {
  var nodes = document.querySelectorAll(".fav");
  for (var i = 0; i < nodes.length; i++) {
    nodes[i].classList.toggle("on", isFav(nodes[i].getAttribute("data-fav")));
  }
}

/* 抽屉 */
function openDrawer(v) {
  document.getElementById("drawer").classList.toggle("open", v);
  document.getElementById("drawer").setAttribute("aria-hidden", v ? "false" : "true");
  document.getElementById("scrim").classList.toggle("open", v);
}
document.getElementById("favBtn").addEventListener("click", function () { openDrawer(true); });
var rb = document.getElementById("resetOrder");
if (rb) rb.addEventListener("click", function () { state.resetOrder = !state.resetOrder; rb.textContent = state.resetOrder ? "按我的顺序看" : "按原顺序看"; build(false); });
var cs = document.getElementById("clipSync");
if (cs) { cs.addEventListener("click", function () { cloudSync(); ND.toast("已把本地剪报同步到云端"); }); if (window.ND) ND.me().then(function (u) { cs.hidden = !u; }); }
document.getElementById("closeBtn").addEventListener("click", function () { openDrawer(false); });
document.getElementById("scrim").addEventListener("click", function () { openDrawer(false); });
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") { openDrawer(false); if (typeof closeLightbox === "function") closeLightbox(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  var t = e.target;
  if (t && t.tagName && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
  var k = String(e.key || "").toLowerCase();
  if (k === "r") build(true);
  else if (k === "l") toggleTheme();
  else if (k === "c") openDrawer(true);
  else if (k === "e") exportSheet();
});

/* 取数 */
function fromSnapshot(id, fresh) {
  var b = (SNAPSHOT.boards || []).filter(function (x) { return x.id === id; })[0];
  if (!b || !b.samples || !b.samples.length) throw new Error("快照为空");
  var n = (state.round[id] || 0) + (fresh ? 1 : 0);
  state.round[id] = n;
  return Promise.resolve(b.samples[n % b.samples.length]);
}
function loadBoard(id, fresh) {
  // 静态快照：快照里有什么就给什么（"换一格"在快照里换不了内容，只刷新）
  if (window.ND && ND.state.offline) return ND.fromSnapshot("/api/board/" + id).then(function (j) { return j && j.data; });
  if (SNAPSHOT) return fromSnapshot(id, fresh);
  var q = [];
  if (fresh) q.push("fresh=1");
  if (id === "weather" && state.city) {
    q.push("lat=" + state.city.lat);
    q.push("lon=" + state.city.lon);
    q.push("city=" + encodeURIComponent(state.city.name));
  }
  var url = "/api/board/" + id + (q.length ? "?" + q.join("&") : "");
  return ND.get(url).then(function (j) {
    if (!j.ok) throw new Error(j.error || "取数失败");
    return j.data;
  });
}
function runQueue(tasks, limit) {
  return new Promise(function (resolve) {
    var idx = 0, active = 0;
    function next() {
      if (idx >= tasks.length && active === 0) return resolve();
      while (active < limit && idx < tasks.length) {
        var task = tasks[idx++];
        active++;
        Promise.resolve().then(task).catch(function () {}).then(function () {
          active--; next();
        });
      }
    }
    next();
  });
}
function clockOf(d) {
  return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
}
function setStat() {
  var t = state.captured ? " · " + clockOf(state.captured) + " 抓取" : "";
  document.getElementById("stat").textContent =
    SNAPSHOT ? "九格 · " + state.loaded + " 已排" : state.loaded + "/9 · 成功 " + state.ok + t;
}

/* 渲染器 */
var RENDER = {
  weather: function (s) {
    var box = el("div");
    box.style.cssText = "flex:1;display:flex;flex-direction:column";
    var t = el("div", "wx-temp");
    t.appendChild(el("span", "big", String(s.temp)));
    t.appendChild(el("span", "wx-deg", "°"));
    t.appendChild(el("span", "unit", "摄氏度"));
    box.appendChild(t);
    box.appendChild(el("div", "wx-cond", s.desc || s.condition || ""));
    box.appendChild(el("div", "wx-place", (state.city ? state.city.name : (s.city || "")) + " · 此刻"));
    var stats = el("div", "wx-stats");
    var a = el("div"); a.appendChild(el("span", null, "湿度"));
    a.appendChild(el("b", null, (s.humidity == null ? "—" : s.humidity) + "%"));
    var b = el("div"); b.appendChild(el("span", null, "风速"));
    b.appendChild(el("b", null, (s.wind == null ? "—" : s.wind) + " m/s"));
    stats.appendChild(a); stats.appendChild(b);
    box.appendChild(stats);
    return box;
  },
  pet: function (s) {
    var box = el("div");
    box.style.cssText = "flex:1;min-height:0;display:flex;flex-direction:column";
    var frame = el("div", "frame");
    var img = document.createElement("img");
    img.loading = "lazy"; img.alt = "随机萌宠照片"; img.src = imageOf(s);
    frame.appendChild(img);
    box.appendChild(frame);
    box.appendChild(el("div", "caption", s.headline || "随机汪星人"));
    return box;
  },
  meme: function (s) {
    var box = el("div");
    box.style.cssText = "flex:1;min-height:0;display:flex;flex-direction:column";
    var frame = el("div", "frame");
    var img = document.createElement("img");
    img.loading = "lazy"; img.alt = "今日图片"; img.src = imageOf(s);
    frame.appendChild(img);
    box.appendChild(frame);
    box.appendChild(el("div", "caption", s.headline || "Bing 每日壁纸"));
    return box;
  },
  joke: function (s) {
    var box = el("div");
    box.style.cssText = "flex:1;display:flex;flex-direction:column";
    var mid = el("div");
    mid.style.cssText = "flex:1;display:flex;align-items:center";
    mid.appendChild(el("p", "quote", s.headline || ""));
    box.appendChild(mid);
    var meta = el("div", "meta-line");
    meta.appendChild(el("span", null, s.note || ""));
    box.appendChild(meta);
    return box;
  },
  buzz: function (s) {
    var box = el("div");
    box.style.cssText = "flex:1;display:flex;flex-direction:column";
    var mid = el("div");
    mid.style.cssText = "flex:1;display:flex;flex-direction:column;justify-content:center";
    mid.appendChild(el("p", "quote", s.headline || ""));
    if (s.note) mid.appendChild(el("p", "note", s.note));
    box.appendChild(mid);
    var meta = el("div", "meta-line");
    meta.appendChild(el("span", null, "Corporate BS · 翻译成人话"));
    box.appendChild(meta);
    return box;
  },
  word: function (s) {
    var box = el("div");
    box.style.cssText = "flex:1;display:flex;flex-direction:column";
    box.appendChild(el("h2", "word", s.word || ""));
    if (s.partOfSpeech) box.appendChild(el("span", "pos", s.partOfSpeech));
    box.appendChild(el("p", "def", s.definition || ""));
    if (s.example) {
      var list = el("ul", "senses");
      String(s.example).split(" / ").slice(0, 2).forEach(function (t) {
        if (t.trim()) list.appendChild(el("li", null, t.trim()));
      });
      if (list.children.length) box.appendChild(list);
    }
    return box;
  },
  anime: function (s) {
    var box = el("div", "poster");
    var frame = el("div", "frame top");
    var img = document.createElement("img");
    img.loading = "lazy"; img.alt = (s.title || "番剧封面") + " 封面"; img.src = imageOf(s);
    frame.appendChild(img);
    box.appendChild(frame);
    var cap = el("div", "cap");
    var h3 = el("h3", null, "");
    if (s.link) {
      var a = document.createElement("a");
      a.href = s.link; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.textContent = s.title || "查看详情";
      a.title = "在 AniList / MyAnimeList 查看这部番的详情";
      h3.appendChild(a);
    } else {
      h3.textContent = s.title || "";
    }
    cap.appendChild(h3);
    var m = el("div", "m");
    if (s.score != null) m.appendChild(el("b", null, String(s.score)));
    if (s.episodes) m.appendChild(document.createTextNode(s.episodes + " 集"));
    cap.appendChild(m);
    box.appendChild(cap);
    return box;
  },
  deal: function (s) {
    var box = el("div");
    box.style.cssText = "flex:1;display:flex;flex-direction:column";
    if (s.img || s.thumb) {
      var banner = document.createElement("img");
      banner.className = "deal-shot"; banner.loading = "lazy"; banner.alt = (s.title || "游戏") + " 封面";
      banner.src = s.img || s.thumb;
      banner.onerror = function () { banner.style.display = "none"; };
      box.appendChild(banner);
    }
    var mid = el("div");
    mid.style.cssText = "flex:1;display:flex;align-items:center";
    mid.appendChild(el("h2", "deal-title", s.title || ""));
    box.appendChild(mid);
    var p = el("div", "deal-price");
    var now = s.salePrice != null ? s.salePrice : s.price;
    p.appendChild(el("b", null, "$" + Number(now || 0).toFixed(2)));
    if (s.normalPrice) {
      var old = document.createElement("s");
      old.textContent = "$" + Number(s.normalPrice).toFixed(2);
      p.appendChild(old);
    }
    var cut = s.saving != null ? s.saving : s.savings;
    if (cut) p.appendChild(el("span", "off", "省 " + Math.round(Number(cut)) + "%"));
    box.appendChild(p);
    if (s.rating) box.appendChild(el("div", "deal-meta", "玩家评分 " + s.rating + " · PC 折扣"));
    if (s.cheapestEver && s.cheapestEver.price != null) {
      var low = Number(s.cheapestEver.price);
      var cur = Number(now || 0);
      var atLow = cur <= low + 0.011;
      var line = el("div", "deal-low" + (atLow ? " at-low" : ""));
      line.appendChild(el("i", null, "史低"));
      line.appendChild(el("span", null, atLow
        ? "当前价即历史最低"
        : "历史最低 $" + low.toFixed(2) + " · 当前高 " + Math.round((cur - low) / low * 100) + "%"));
      box.appendChild(line);
    }
    return box;
  },
  advice: function (s) {
    var inner = el("div", "wide-inner");
    inner.appendChild(el("div", "wide-rule"));
    var q = s.headline || "";
    var ascii = !/[\u4e00-\u9fa5]/.test(q);
    inner.appendChild(el("p", "wide-quote", ascii ? ("\u201c" + q + "\u201d") : ("\u300c" + q + "\u300d")));
    var meta = el("div", "wide-meta");
    var tail = (s.note || "").split("·").pop().trim();
    meta.appendChild(el("div", null, tail || "随机建议"));
    inner.appendChild(meta);
    var box = el("div");
    box.style.cssText = "flex:1;display:flex";
    box.appendChild(inner);
    return box;
  }
};

/* 今日金句：来自公版金句库，注明出处；「换一句」从精选池随机换 */
RENDER.quote = function (s) {
  var box = el("div");
  box.style.cssText = "flex:1;display:flex;flex-direction:column";
  var mid = el("div");
  mid.style.cssText = "flex:1;display:flex;flex-direction:column;justify-content:center";
  var q = el("p", "quote q-text", "「" + (s.text || "") + "」");
  mid.appendChild(q);
  var meta = el("div", "q-src");
  meta.appendChild(el("span", null, s.author || ""));
  meta.appendChild(el("span", null, s.source || ""));
  if (s.origin === "user") meta.appendChild(el("span", "tag", "我写的"));
  mid.appendChild(meta);
  box.appendChild(mid);
  var tools = el("div", "meta-line q-tools");
  var sw = el("button", "rc q-swap", "换一句");
  sw.type = "button";
  sw.addEventListener("click", function (e) {
    e.stopPropagation();
    ND.get("/api/quote/random?exclude=" + encodeURIComponent(s.id || "")).then(function (j) {
      if (j && j.data) { state.data.quote = j.data; var node = nodes.filter(function (n) { return n.item.id === "quote"; })[0]; if (node) fill(node, j.data); }
    }).catch(function () { toast("静态快照里只有这一句"); });
  });
  tools.appendChild(sw);
  tools.appendChild(el("span", null, "第 " + ISSUE.no + " 期 · 每期一句"));
  box.appendChild(tools);
  return box;
};

/* 刊首语：AI 编辑部生成（无 AI 时为规则模板），署名主编·星野 */
function renderForeword(fw, items) {
  var host = document.getElementById("foreword");
  if (!host) return;
  var p = host.querySelector("p");
  p.textContent = fw && fw.text ? fw.text : "今天的刊首语还没排好。";
  var src = host.querySelector(".fw-src");
  if (src) src.textContent = !fw ? "" : fw.source === "ai" ? "AI 编辑部 · 主编·星野 撰" : fw.pending ? "先出规则模板 · 主编正在写，稍后刷新" : "规则模板 · 主编·星野";
  host.classList.remove("skel");
  host.setAttribute("data-source", fw ? fw.source : "none");
}
function loadForeword() {
  return ND.get("/api/issue/today").then(function (d) {
    state.issue = d;
    // 服务端给了「为你排」就用它；否则（未登录 / 静态站）用本机偏好回流重排
    state.order = d && d.order ? d.order : (ND.pref ? ND.pref.order(d && d.boards) : null);
    // 个性化版面：按你的收藏与停留把常读的栏目排到前面，并在页脚注明（可随时按原顺序看）
    var fn = document.getElementById("foot-note");
    if (fn) fn.textContent = state.order ? (d && d.order ? "按你的阅读习惯排序 · 收藏与停留越多的栏目越靠前" : "按你本机的阅读记录排序 · 收藏与停留越多的栏目越靠前") : "Node · 直连上游";
    var rb = document.getElementById("resetOrder");
    if (rb) rb.hidden = !state.order;
    renderForeword(d && d.foreword, d && d.boards);
    if (d && d.foreword && d.foreword.pending) {
      // 后台生成中：6 秒后再取一次，拿到 AI 版就替换
      setTimeout(function () {
        ND.get("/api/issue/today").then(function (d2) {
          if (d2 && d2.foreword && d2.foreword.source === "ai") renderForeword(d2.foreword, d2.boards);
        }).catch(function () {});
      }, 6000);
    }
    return d;
  }).catch(function () { renderForeword(null, null); });
}

/* 天气联动版面（阶段 2）：雨 → 雨痕 + 低饱和；晴 → 金色晨光；极端天气 → 头条自动置顶 */
function weatherSkin(s) {
  var d = String(s && (s.desc || s.condition) || ""), w = Number(s && s.wind) || 0, t = Number(s && s.temp);
  var tone = "cloudy";
  if (/雪/.test(d)) tone = "snow"; else if (/雷/.test(d)) tone = "storm"; else if (/雨/.test(d)) tone = "rain"; else if (/雾/.test(d)) tone = "fog"; else if (/晴/.test(d)) tone = "clear"; else if (/阴/.test(d)) tone = "gloomy";
  document.documentElement.setAttribute("data-weather", tone);
  var extreme = w >= 10 || /雷|大雪|暴雨/.test(d) || t >= 35 || t <= -5;
  var alert = document.getElementById("alert");
  if (alert) {
    if (extreme) {
      alert.hidden = false;
      alert.querySelector("b").textContent = "今日头条 · 天气";
      alert.querySelector("span").textContent = (state.city ? state.city.name : "") + " " + d + " " + (t == null ? "" : t + "°") + (w ? "，风速 " + w + " m/s" : "") + "。出门前先看一眼天气格，其余栏目可以慢慢读。";
    } else alert.hidden = true;
  }
}

function starFor(board, s) {
  var btn = document.createElement("button");
  btn.className = "fav";
  btn.type = "button";
  btn.setAttribute("aria-label", "收进剪报夹");
  btn.setAttribute("data-fav", favIdOf(board.id, s));
  btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.4l2.6 5.4 5.9.8-4.3 4.2 1 5.9-5.2-2.9-5.2 2.9 1-5.9-4.3-4.2 5.9-.8z"/></svg>';
  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    toggleFav(board, s);
    btn.classList.toggle("on", isFav(favIdOf(board.id, s)));
  });
  if (isFav(favIdOf(board.id, s))) btn.classList.add("on");
  return btn;
}

/* 单格换一张：只重拉这一格的接口，不动其余八格 */
function refreshFor(item) {
  var btn = document.createElement("button");
  btn.className = "rc";
  btn.type = "button";
  btn.setAttribute("aria-label", "只换这一格");
  btn.title = "只换这一格的内容";
  btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.2a8.5 8.5 0 1 0-2.7 6.2"/><path d="M20.5 4.6v6.6h-6.6"/></svg>';
  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    if (btn.disabled) return;
    var node = null;
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].item.id === item.id) { node = nodes[i]; break; }
    }
    if (!node) return;
    btn.disabled = true;
    btn.classList.add("spin");
    node.body.innerHTML = "";
    node.body.appendChild(el("div", "skel-label", "换一张"));
    node.body.appendChild(el("div", "skel b"));
    node.body.appendChild(el("div", "skel c"));
    loadBoard(item.id, true)
      .then(function (s) { fill(node, s); })
      .catch(function (err) { fail(node, err && err.message); })
      .then(function () {
        btn.disabled = false;
        btn.classList.remove("spin");
      });
  });
  return btn;
}

function mount(item) {
  var card = el("article", "card");
  card.setAttribute("data-id", item.id);
  var head = el("div", "c-head");
  head.appendChild(el("span", "c-no", item.num));
  head.appendChild(el("span", "c-title", item.title));
  head.appendChild(el("span", "c-src", item.src));
  head.appendChild(refreshFor(item));
  card.appendChild(head);
  var body = el("div", "c-body");
  body.appendChild(el("div", "skel-label", "排版中"));
  body.appendChild(el("div", "skel b"));
  body.appendChild(el("div", "skel"));
  body.appendChild(el("div", "skel c"));
  card.appendChild(body);
  return { item: item, card: card, body: body };
}
function fill(node, s) {
  node.body.innerHTML = "";
  state.data[node.item.id] = s;
  if (!state.captured) state.captured = new Date();
  var render = RENDER[node.item.id];
  node.body.appendChild(render ? render(s) : el("p", "quote", s.headline || "—"));
  var srcEl = node.card.querySelector(".c-src");
  // 真实来源优先读后端显式给的 source 字段；没有才退回 note 首段（兼容旧数据）
  var realSrc = String((s && (s.source || s.note)) || "").split("·")[0].trim();
  if (srcEl && realSrc && realSrc.toLowerCase() !== String(node.item.src || "").toLowerCase()) {
    srcEl.textContent = realSrc;
    srcEl.classList.add("tagged");
    srcEl.title = "实际取自 " + realSrc + "（原定源不可用时自动降级）";
  }
  var head = node.card.querySelector(".c-head");
  var oldStar = head.querySelector(".fav");
  if (oldStar) head.removeChild(oldStar);
  head.appendChild(starFor(node.item, s));
  if (node.item.id === "weather") weatherSkin(s);
  // 读过的栏目点亮星图（按期号记）
  if (!node.seen) {
    node.seen = true;
    setTimeout(function () { ND.markRead(node.item.id); }, 1200);
  }
}
function friendly(msg) {
  if (!msg) return "上游暂时没响应。";
  if (/超时|timeout|abort/i.test(msg)) return "上游超时了。";
  if (/\b(429|5\d\d)\b/.test(msg)) return "上游临时故障。";
  return msg;
}
function fail(node, msg) {
  node.body.innerHTML = "";
  node.body.appendChild(el("div", "skel-label", "此格空"));
  node.body.appendChild(el("p", "quote", "这一格没排上。"));
  var img = document.createElement("img");
  img.className = "empty-hoshino"; img.alt = ""; img.loading = "lazy"; img.src = BASE + "assets/img/hoshino/bust.webp";
  node.body.appendChild(el("p", "note", friendly(msg)));
  var retry = el("button", "retry", "重排此格");
  retry.type = "button";
  retry.addEventListener("click", function () {
    node.body.innerHTML = "";
    node.body.appendChild(el("div", "skel-label", "重排中"));
    node.body.appendChild(el("div", "skel b"));
    loadBoard(node.item.id, true).then(function (s) {
      fill(node, s);
    }).catch(function (e) {
      fail(node, e && e.message);
    });
  });
  node.body.appendChild(retry);
  node.body.appendChild(img);
}


/* ===== 图片放大 ===== */
var lightboxEl = document.getElementById("lightbox");
var lightboxImg = document.getElementById("lightboxImg");
var lightboxCap = document.getElementById("lightboxCap");
function openLightbox(src, cap) {
  if (!src) return;
  lightboxImg.src = src;
  lightboxCap.textContent = cap || "";
  lightboxEl.classList.add("open");
  lightboxEl.setAttribute("aria-hidden", "false");
}
function closeLightbox() {
  lightboxEl.classList.remove("open");
  lightboxEl.setAttribute("aria-hidden", "true");
  setTimeout(function () { lightboxImg.src = ""; }, 40);
}
document.getElementById("lightboxClose").addEventListener("click", closeLightbox);
lightboxEl.addEventListener("click", function (e) { if (e.target === lightboxEl) closeLightbox(); });
document.getElementById("grid").addEventListener("click", function (e) {
  var t = e.target;
  if (!t || t.tagName !== "IMG") return;
  if (!t.closest(".frame") && !t.classList.contains("deal-shot")) return;
  var card = t.closest(".card");
  var id = card ? card.getAttribute("data-id") : "";
  var s = id ? state.data[id] : null;
  openLightbox(t.src, (s && (s.title || s.headline)) || "今日一图");
});


/* 主流程 */
var grid = document.getElementById("grid");
var nodes = [];
function build(fresh, preset) {
  grid.innerHTML = "";
  nodes = [];
  state.data = {};
  state.captured = null;
  var seq = 0;
  // 个性化排序（阶段 2）：只重排九格；服务端 order 给出"为你排"的栏目顺序，其余顺延
  var flat = [];
  ROWS.forEach(function (r) { r.items.forEach(function (it) { if (!/quote|mystery/.test(it.id)) flat.push(it.id); }); });
  var order = (state.order || []).filter(function (id) { return flat.indexOf(id) >= 0; });
  if (state.resetOrder) order = []; // 「按原顺序看」
  flat.forEach(function (id) { if (order.indexOf(id) < 0) order.push(id); });
  var mapped = {};
  flat.forEach(function (slot, i) { mapped[slot] = order[i]; });
  ROWS.forEach(function (row) {
    var rowEl = el("section", "row " + row.cls);
    row.items.forEach(function (orig) {
      var item = orig;
      if (mapped[orig.id] && mapped[orig.id] !== orig.id) {
        item = Object.assign({}, orig);
        var proto = null;
        ROWS.forEach(function (r) { r.items.forEach(function (it) { if (it.id === mapped[orig.id]) proto = it; }); });
        if (proto) { item.id = proto.id; item.title = proto.title; item.src = proto.src; }
      }
      var node = mount(item);
      node.card.style.animationDelay = seq++ * 45 + "ms";
      nodes.push(node);
      rowEl.appendChild(node.card);
    });
    grid.appendChild(rowEl);
  });
  state.loaded = 0; state.ok = 0; setStat();
  var tasks = nodes.map(function (node) {
    return function () {
      if (!fresh && preset && preset[node.item.id]) {
        fill(node, preset[node.item.id]);
        state.loaded++; state.ok++; setStat();
        return Promise.resolve();
      }
      return loadBoard(node.item.id, !!fresh).then(function (s) {
        fill(node, s);
        state.loaded++; state.ok++; setStat();
      }).catch(function (e) {
        fail(node, e && e.message);
        state.loaded++; setStat();
      });
    };
  });
  return runQueue(tasks, 3).then(function () { refreshSubstrip(); watchDwell(); });
}
document.getElementById("shuffleBtn").addEventListener("click", function () {
  if (window.ND && ND.state.offline) { toast("静态快照里只有这一版，连上后端才能换一版"); return; }
  build(true);
});
document.getElementById("exportBtn").addEventListener("click", function () { exportSheet(); });

if (SNAPSHOT || (window.ND && ND.state.offline)) {
  document.getElementById("foot-note").textContent = "静态快照 · 实时数据需连接后端";
}
loadFavs(); renderFavCount(); renderDrawer();
/* 阶段 4：到期的时光胶囊出现在头版（刊首语之上） */
(function () {
  if (!window.ND) return;
  ND.me().then(function (u) { if (!u) return; return ND.api("/api/capsules").then(function (r) {
    if (!r.due || !r.due.length) return;
    var host = document.querySelector(".foreword") || document.body;
    r.due.forEach(function (k) {
      var box = document.createElement("aside"); box.className = "capsule-due";
      box.innerHTML = '<span class="capsule-k">时光胶囊 · ' + new Date(k.at).toISOString().slice(0, 10).replace(/-/g, ".") + ' 封存</span><p>' + String(k.text).replace(/[<>&]/g, "") + '</p><small>—— 过去的你</small>';
      host.parentNode.insertBefore(box, host);
    });
    if (ND.state.me) ND.api("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "read-end", board: "capsule", issue: ISSUE.no }) }).catch(function () {});
  }); }).catch(function () {});
})();
try {
  var sites = JSON.parse(localStorage.getItem("nd:read:sites:" + ISSUE.no) || "[]");
  if (sites.indexOf("paper") < 0) { sites.push("paper"); localStorage.setItem("nd:read:sites:" + ISSUE.no, JSON.stringify(sites)); }
} catch (e) {}
track("open", null, { issue: ISSUE.no });
loadForeword().then(function (d) {
  // 整刊接口一次带回九格：有数据的直接排版，缺的再单独拉
  if (d && d.boards) build(false, d.boards);
  else build(false);
});

/* ===== 副刊条：落针 /api/needle ===== */
var SUB_API = "/api/needle";
var subToken = 0;

function refreshSubstrip() {
  var box = document.getElementById("substrip");
  if (!box) return;
  var token = ++subToken;
  var ctrl = (typeof AbortController === "function") ? new AbortController() : null;
  var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 7000);
  // 整刊接口已经带回针落结果时直接用，不再重复请求
  var p = state.issue && state.issue.needle ? Promise.resolve(state.issue.needle) : ND.get(SUB_API);
  p.then(function (d) {
      clearTimeout(timer);
      if (token !== subToken || !d || !d.name) return;
      document.getElementById("subName").textContent = "《" + d.name + "》";
      document.getElementById("subArtist").textContent =
        [d.artist, d.rank ? "第 " + d.rank + " 位" : d.label].filter(Boolean).join(" · ");
      document.getElementById("subLink").href = "music.html";
      document.getElementById("subLink").removeAttribute("target");
      box.hidden = false;
    })
    .catch(function () { clearTimeout(timer); });
}

/* 阶段 2：停留回流——某格在视口内累计停留 ≥30 秒记一次 dwell（每期每格只记一次） */
function watchDwell() {
  if (!("IntersectionObserver" in window)) return;
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      var card = en.target, id = card.getAttribute("data-id");
      if (!id) return;
      if (en.isIntersecting) {
        if (state.dwell[id]) return;
        state.dwell[id] = setTimeout(function () { track("dwell", id); }, 30000);
      } else if (state.dwell[id]) { clearTimeout(state.dwell[id]); state.dwell[id] = null; }
    });
  }, { threshold: 0.5 });
  nodes.forEach(function (n) { io.observe(n.card); });
  window.addEventListener("pagehide", function () { track("read-end", null, { issue: ISSUE.no }); });
}

/* ===== 小提示条 ===== */
var toastTimer = null;
function toast(msg) {
  var t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { t.classList.remove("on"); }, 2200);
}

/* ===== 城市选择器 ===== */
var CITIES = null;
var cityModal = document.getElementById("cityModal");
var cityGridEl = document.getElementById("cityGrid");
var cityProvEl = document.getElementById("cityProvinces");
var cityHotEl = document.getElementById("cityHot");
var citySearchEl = document.getElementById("citySearch");
var activeProv = 0;

function syncCityLabel() {
  var elName = document.getElementById("cityName");
  if (elName) elName.textContent = state.city ? state.city.name : "温州";
}
function openCity(v) {
  if (!cityModal) return;
  cityModal.classList.toggle("open", v);
  cityModal.setAttribute("aria-hidden", v ? "false" : "true");
  if (v) {
    loadCities(function () {
      activeProv = 0;
      citySearchEl.value = "";
      var provs = CITIES.provinces;
      for (var i = 0; i < provs.length; i++) {
        if (state.city && provs[i].name === state.city.province) activeProv = i;
      }
      renderCityPicker();
    });
  }
}
function closeCity() { openCity(false); }

function loadCities(cb) {
  if (CITIES) return cb();
  fetch(ND.base + "cities.json", { cache: "force-cache" })
    .then(function (r) { return r.json(); })
    .then(function (j) {
      CITIES = j;
      document.getElementById("citySub").textContent =
        "全国 " + j.provinces.length + " 个省级行政区 · " +
        j.provinces.reduce(function (a, p) { return a + p.cities.length; }, 0) + " 个城市";
      cb();
    })
    .catch(function () { cityGridEl.textContent = "城市表没加载出来，稍后再试一次。"; });
}
function isCurrentCity(c) { return state.city && state.city.name === c.short; }
function cityBtnEl(c, prov) {
  var b = el("button", "city-chip" + (isCurrentCity(c) ? " on" : ""), c.short);
  b.type = "button";
  b.addEventListener("click", function () { pickCity(c, prov); });
  return b;
}
function pickCity(c, prov) {
  prov = prov || CITIES.provinces[activeProv];
  state.city = { name: c.short, province: prov ? prov.name : "", lat: c.lat, lon: c.lon };
  try { localStorage.setItem(CITY_KEY, JSON.stringify(state.city)); } catch (e) {}
  syncCityLabel();
  closeCity();
  reloadWeather();
  toast("天气已切到 " + c.short + (prov ? " · " + prov.short : ""));
}
function reloadWeather() {
  var node = null;
  for (var i = 0; i < nodes.length; i++) {
    if (nodes[i].item.id === "weather") { node = nodes[i]; break; }
  }
  if (!node) return;
  node.body.innerHTML = "";
  node.body.appendChild(el("div", "skel-label", "换城市"));
  node.body.appendChild(el("div", "skel b"));
  node.body.appendChild(el("div", "skel c"));
  loadBoard("weather", true).then(function (s) {
    fill(node, s);
  }).catch(function (e) {
    fail(node, e && e.message);
  });
}
function renderCityPicker() {
  if (!CITIES) return;
  var q = (citySearchEl.value || "").trim();
  cityHotEl.innerHTML = "";
  cityProvEl.innerHTML = "";

  if (q) {
    cityProvEl.style.display = "none";
    cityHotEl.style.display = "none";
    cityGridEl.innerHTML = "";
    var hits = [];
    CITIES.provinces.forEach(function (p) {
      p.cities.forEach(function (c) {
        if (c.name.indexOf(q) > -1 || c.short.indexOf(q) > -1) hits.push({ c: c, p: p });
      });
    });
    if (!hits.length) {
      cityGridEl.appendChild(el("div", "city-empty", "没找到「" + q + "」，试试城市名的前两个字。"));
      return;
    }
    hits.slice(0, 60).forEach(function (h) {
      var wrap = el("div", "city-cell");
      wrap.appendChild(cityBtnEl(h.c, h.p));
      wrap.appendChild(el("span", "cell-prov", h.p.short));
      cityGridEl.appendChild(wrap);
    });
    return;
  }

  cityProvEl.style.display = "";
  cityHotEl.style.display = "";
  (CITIES.hot || []).forEach(function (name) {
    var found = null, prov = null;
    CITIES.provinces.forEach(function (p) {
      p.cities.forEach(function (c) { if (!found && c.short === name) { found = c; prov = p; } });
    });
    if (found) cityHotEl.appendChild(cityBtnEl(found, prov));
  });

  CITIES.provinces.forEach(function (p, i) {
    var chip = el("button", "prov-chip" + (i === activeProv ? " on" : ""), p.short);
    chip.type = "button";
    chip.addEventListener("click", function () {
      activeProv = i;
      renderCityPicker();
    });
    cityProvEl.appendChild(chip);
  });

  var prov = CITIES.provinces[activeProv];
  cityGridEl.innerHTML = "";
  if (!prov) return;
  prov.cities.forEach(function (c) {
    var wrap = el("div", "city-cell");
    wrap.appendChild(cityBtnEl(c, prov));
    cityGridEl.appendChild(wrap);
  });
}
document.getElementById("cityBtn").addEventListener("click", function () { openCity(true); });
citySearchEl.addEventListener("input", renderCityPicker);
document.querySelectorAll('[data-close="city"]').forEach(function (b) {
  b.addEventListener("click", closeCity);
});
cityModal.addEventListener("click", function (e) { if (e.target === cityModal) closeCity(); });

/* ===== 剪报迁移（Markdown） ===== */
var migModal = document.getElementById("migModal");
var migText = document.getElementById("migText");
var migIn = document.getElementById("migIn");
var paneOut = document.getElementById("paneOut");
var paneIn = document.getElementById("paneIn");

function favsToMarkdown() {
  var head = [
    "# 星日报 · 剪报（" + state.favs.length + " 则）",
    "",
    "把这整段内容粘到另一台设备的「剪报迁移 → 带来」里，就能恢复。",
    "下面每条以两个井号开头，中间的「- 字段」不要删，程序靠它认条目。",
    ""
  ];
  state.favs.forEach(function (f, i) {
    var board = f.board || String(f.id || "").split("|")[0] || "";
    head.push("## " + (i + 1) + ". " + (f.label || "剪报"));
    head.push("- ID: " + (f.id || ""));
    if (board) head.push("- 格子: " + board);
    if (f.at) head.push("- 收藏: " + f.at);
    if (f.img) head.push("- 图片: " + f.img);
    head.push("");
    head.push(String(f.text || "").replace(/\s+/g, " ").trim());
    head.push("");
  });
  return head.join("\n");
}
function parseFavsMarkdown(txt) {
  var list = [];
  var cur = null;
  String(txt || "").split(/\r?\n/).forEach(function (line) {
    var h = line.match(/^##\s+(.+)$/);
    if (h) {
      cur = { title: h[1].replace(/^\d+\.\s*/, "").trim(), meta: {}, body: [] };
      list.push(cur);
      return;
    }
    if (!cur) return;
    var m = line.match(/^-\s*(ID|格子|收藏|图片)[:：]\s*(.*)$/);
    if (m) { cur.meta[m[1]] = m[2].trim(); return; }
    if (line.trim()) cur.body.push(line.trim());
  });
  return list.map(function (it) {
    var board = it.meta["格子"] || "";
    var text = it.body.join(" ") || it.meta["收藏"] || "";
    return {
      id: it.meta["ID"] || (board + "|" + text).slice(0, 120),
      label: it.title || "剪报",
      board: board,
      at: it.meta["收藏"] || "",
      img: it.meta["图片"] || "",
      text: text
    };
  }).filter(function (f) { return f.text || f.img; });
}
function refreshMigText() {
  migText.value = state.favs.length
    ? favsToMarkdown()
    : "还没有剪报。先去页面上点几个星标，再回来带走。";
}
function openMig(tab) {
  if (!migModal) return;
  migModal.classList.add("open");
  migModal.setAttribute("aria-hidden", "false");
  showMigTab(tab || (state.favs.length ? "out" : "in"));
  refreshMigText();
}
function closeMig() {
  if (!migModal) return;
  migModal.classList.remove("open");
  migModal.setAttribute("aria-hidden", "true");
}
function showMigTab(which) {
  var out = which !== "in";
  document.getElementById("tabOut").classList.toggle("on", out);
  document.getElementById("tabIn").classList.toggle("on", !out);
  paneOut.hidden = !out;
  paneIn.hidden = out;
  if (!out) setTimeout(function () { migIn.focus(); }, 30);
}
document.getElementById("migOpen").addEventListener("click", function () { openMig(); });
document.getElementById("tabOut").addEventListener("click", function () { showMigTab("out"); refreshMigText(); });
document.getElementById("tabIn").addEventListener("click", function () { showMigTab("in"); });
document.querySelectorAll('[data-close="mig"]').forEach(function (b) {
  b.addEventListener("click", closeMig);
});
migModal.addEventListener("click", function (e) { if (e.target === migModal) closeMig(); });

document.getElementById("migCopy").addEventListener("click", function () {
  var txt = migText.value;
  function done() { toast("已复制，去新设备粘上就行"); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(done).catch(function () { migText.select(); document.execCommand("copy"); done(); });
  } else {
    migText.select();
    document.execCommand("copy");
    done();
  }
});
document.getElementById("migDownload").addEventListener("click", function () {
  var blob = new Blob([migText.value], { type: "text/markdown;charset=utf-8" });
  var url = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = url;
  a.download = "星日报-剪报-" + new Date().toISOString().slice(0, 10) + ".md";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  toast("已存成 .md 文件");
});
document.getElementById("migImport").addEventListener("click", function () {
  var got = parseFavsMarkdown(migIn.value);
  if (!got.length) { toast("没认出剪报，确认整段粘进来了吗？"); return; }
  var added = 0;
  got.forEach(function (f) {
    var dup = state.favs.some(function (x) { return x.id === f.id; });
    if (!dup) { state.favs.unshift(f); added++; }
  });
  saveFavs(); renderFavCount(); renderDrawer(); refreshStars();
  refreshMigText();
  toast(added ? "导入 " + added + " 条，跳过 " + (got.length - added) + " 条重复" : "这 " + got.length + " 条都已经在了");
  if (added) openDrawer(true);
});

/* 两个面板都支持 Esc 关闭 */
document.addEventListener("keydown", function (e) {
  if (e.key === "Escape") { closeCity(); closeMig(); }
});

syncCityLabel();
