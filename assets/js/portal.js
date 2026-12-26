/* 星图门户逻辑：卫星据点分布、悬停预览、轨道高亮、阅读点亮、主星光晕 */
(function () {
  "use strict";
  var ND = window.ND;
  var reduced = ND.reduced;

  var INNER = [
    { id: "paper", href: "paper.html", label: "正刊", desc: "九格晨报：天气、萌宠、番剧、金句与刊首语，读完即止。" },
    { id: "music", href: "music.html", label: "副刊 · 落针", desc: "三榜今日针落一首歌，华语榜、日本榜、美国榜。" },
    { id: "box", href: "box.html", label: "今日盲盒", desc: "每天只开一格：冷知识、随机金句、城市天象或期号小史。" },
    { id: "audio", href: "audio.html", label: "声音刊", desc: "三分钟晨报，把今天的刊首语读给你听。" },
    { id: "quotes", href: "quotes.html", label: "金句库", desc: "两百多条注明出处的公版金句，按主题、作者、关键词筛选。" },
    { id: "3d", href: "special/3d.html", label: "3D 特刊", desc: "文字绕着星球流动的阅读实验。" },
    { id: "story", href: "special/story.html", label: "叙事特刊", desc: "给某个日子的长文，一屏一屏慢慢读。" }
  ];
  var OUTER = [
    { id: "old-mashup", href: "https://daily-mashup.onrender.com", label: "今日盲盒 · 旧站", desc: "星日报的前身，原样保留。" },
    { id: "old-music", href: "https://daily-mashup-music.onrender.com", label: "落针 · 旧站", desc: "副刊的独立旧站。" },
    { id: "oregairu", href: "https://liu233jh.github.io/oregairu-fuwari/", label: "春物语录站", desc: "外部据点，只挂链接，内容不并入本体。" },
    { id: "cathedral", href: "https://liu233jh.github.io/gothic-cathedral-showcase/", label: "哥特教堂", desc: "外部展厅：three.js 场景。" },
    { id: "liudeng", href: "https://liu233jh.github.io/liudeng/", label: "留灯", desc: "外部据点：滚动叙事旧作。" },
    { id: "scanner", href: "https://liu233jh.github.io/cyber-relic-scanner/", label: "赛博终端", desc: "外部据点：3D 文字终端旧作。" }
  ];

  var stage = document.querySelector(".stage"), satsHost = document.getElementById("sats");
  var orb = document.getElementById("orb"), dots = document.getElementById("dots");
  var sats = [], hoverId = null, orbHover = false, flyPause = false, mobile = innerWidth <= 768;

  function mkSat(d, ring, idx, total) {
    var a = document.createElement("a");
    a.className = "sat " + ring;
    a.href = d.href;
    a.setAttribute("data-id", d.id);
    if (/^https?:/.test(d.href)) { a.target = "_blank"; a.rel = "noopener"; }
    else a.setAttribute("data-go", "");
    // 轨道标签只显示据点名，不再加「外部」角标
    a.innerHTML = '<span class="node"></span><span class="label">' + d.label + '</span><span class="card panel"><b>' + d.label + "</b>" + d.desc + "</span>";
    a.addEventListener("mouseenter", function () { hoverId = d.id; mark(d.id); });
    a.addEventListener("mouseleave", function () { hoverId = null; });
    satsHost.appendChild(a);
    var ph = (idx / total) * Math.PI * 2 - Math.PI / 2 + (ring === "outer" ? 0.3 : 0);
    return { el: a, d: d, ring: ring, phase: ph, ang: ph, mult: 1, _tf: "" };
  }
  INNER.forEach(function (d, i) { sats.push(mkSat(d, "inner", i, INNER.length)); });
  OUTER.forEach(function (d, i) { sats.push(mkSat(d, "outer", i, OUTER.length)); });

  /* 轨道半径随视口变化；手机上外圈贴边、内圈缩到主星外 */
  var ri = 0, ro = 0, cx = 0, cy = 0;
  function layout() {
    var w = innerWidth, h = innerHeight, m = Math.min(w, h);
    mobile = w <= 768;
    cx = w / 2; cy = mobile ? h * 0.42 : h / 2 + 8;
    ri = w > 768 ? Math.min(m * 0.44, 350) : m * 0.40;
    ro = w > 768 ? Math.min(m * 0.47, 430) : m * 0.52;
    document.getElementById("orbit-inner").setAttribute("r", ri);
    document.getElementById("orbit-outer").setAttribute("r", ro);
    ["orbit-inner", "orbit-outer"].forEach(function (id) { var c = document.getElementById(id); c.setAttribute("cx", cx); c.setAttribute("cy", cy); });
    applyPos();
  }
  function applyPos() {
    for (var i = 0; i < sats.length; i++) {
      var s = sats[i];
      if (mobile) { if (s._tf) { s.el.style.transform = ""; s._tf = ""; } continue; }
      var r = s.ring === "inner" ? ri : ro;
      var x = cx + Math.cos(s.ang) * r, y = cy + Math.sin(s.ang) * r * (s.ring === "inner" ? 1 : 0.92);
      var tf = "translate3d(" + x.toFixed(2) + "px," + y.toFixed(2) + "px,0) translate(-50%,-50%)";
      if (tf !== s._tf) { s.el.style.transform = tf; s._tf = tf; }
      // 上半区据点的详情气泡朝下展开，避免顶到导航栏或被截断
      var wantBelow = y < 250;
      if (wantBelow !== s._below) { s.el.classList.toggle("tip-below", wantBelow); s._below = wantBelow; }
    }
  }
  /* 连续角度积分 + 平滑减速：悬停只改变目标角速度，绝不改写角度，所以再也不会瞬移/闪烁 */
  var lastT = performance.now();
  (function loop(now) {
    var dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
    if (!reduced && !mobile && !flyPause && !document.hidden) {
      for (var i = 0; i < sats.length; i++) {
        var s = sats[i];
        var base = s.ring === "inner" ? 0.026 : 0.016;
        var want = (hoverId || orbHover) ? (s.d.id === hoverId ? 0 : 0.12) : 1;
        s.mult += (want - s.mult) * (1 - Math.exp(-dt * 5.5));
        s.ang += base * s.mult * dt;
      }
      applyPos();
    }
    requestAnimationFrame(loop);
  })(lastT);

  function mark(id) {
    document.getElementById("orbit-inner").classList.toggle("hot", INNER.some(function (s) { return s.id === id; }));
    document.getElementById("orbit-outer").classList.toggle("hot", OUTER.some(function (s) { return s.id === id; }));
    sats.forEach(function (s) { s.el.classList.toggle("hot", s.d.id === id); });
  }
  window.addEventListener("resize", layout);
  layout();

  /* 阅读状态：去过哪个据点（按期号存）、九格里读过哪几格 */
  function readSites() { try { return JSON.parse(localStorage.getItem("nd:read:sites:" + ND.issue().no) || "[]"); } catch (e) { return []; } }
  function paintRead() {
    var rs = readSites();
    sats.forEach(function (s) { if (rs.indexOf(s.d.id) >= 0) s.el.classList.add("visited"); });
    var set = ND.readSet(), order = ["weather", "pet", "joke", "buzz", "word", "anime", "deal", "meme", "advice"];
    dots.innerHTML = order.map(function (id, i) { var a = (i / 9) * Math.PI * 2 - Math.PI / 2; return '<i data-id="' + id + '" class="' + (set.indexOf(id) >= 0 ? "lit" : "") + '" style="left:' + (50 + Math.cos(a) * 46) + "%;top:" + (50 + Math.sin(a) * 46) + '%"></i>'; }).join("");
  }
  paintRead();
  // 从子站返回时刷新
  window.addEventListener("pageshow", paintRead);

  /* 主星光晕：收藏数越多越亮 */
  var n = ND.clipCount();
  document.querySelector(".main-star").style.setProperty("--glow", Math.min(1, 0.35 + n * 0.04).toFixed(2));
  ND.me().then(function (u) {
    if (!u) return;
    ND.api("/api/clips/count").then(function (r) { if (r && r.count != null) document.querySelector(".main-star").style.setProperty("--glow", Math.min(1, 0.35 + r.count * 0.04).toFixed(2)); }).catch(function () {});
  });

  /* 今日刊面预览：先出期号，再填刊首语 */
  var iss = ND.issue();
  document.getElementById("issue-no").textContent = "第 " + iss.no + " 期";
  document.getElementById("issue-date").textContent = " · " + iss.iso + " 星期" + iss.wd;
  ND.get("/api/issue/today").then(function (d) {
    if (!d) return;
    var fw = document.getElementById("foreword");
    if (d.foreword && d.foreword.text) fw.textContent = d.foreword.text;
    if (d.foreword && d.foreword.source === "ai") document.getElementById("heads").setAttribute("data-ai", "1");
    var heads = [];
    var b = d.boards || {};
    if (b.anime && b.anime.title) heads.push("番剧《" + b.anime.title + "》");
    if (b.deal && b.deal.title) heads.push("特惠《" + b.deal.title + "》");
    if (b.word && b.word.word) heads.push("单词 " + b.word.word);
    if (d.needle && d.needle.name) heads.push("副刊《" + d.needle.name + "》");
    if (d.quote && d.quote.text) heads.push("金句「" + String(d.quote.text).slice(0, 12) + "…」");
    // 卡片只留三条刊面要点，其余去正刊里看
    document.getElementById("heads").innerHTML = heads.slice(0, 3).map(function (h) { return "<span>" + ND.esc(h) + "</span>"; }).join("");
    if (d.snapshot) document.getElementById("foreword").setAttribute("title", "静态快照：实时数据需连接后端");
  }).catch(function () {
    document.getElementById("foreword").textContent = "今天的刊面暂时取不到，主星仍然亮着。稍后再来，或直接翻开正刊看看。";
  });

  // 悬停/聚焦主星时展开今日刊面；手机上常驻展开
  var star = document.getElementById("main-star"), previewOpen = false;
  function setPreview(on) { previewOpen = on; star.classList.toggle("open", on); orb.setAttribute("aria-expanded", on ? "true" : "false"); }
  ["mouseenter", "focusin"].forEach(function (ev) { star.addEventListener(ev, function () { setPreview(true); }); });
  ["mouseleave", "focusout"].forEach(function (ev) { star.addEventListener(ev, function (e) { if (ev === "focusout" && star.contains(e.relatedTarget)) return; setPreview(false); }); });
  star.addEventListener("mouseenter", function () { orbHover = true; });
  star.addEventListener("mouseleave", function () { orbHover = false; });
  orb.addEventListener("click", function () { ND.go("paper.html"); });
  var flyBtn = document.getElementById("fly-btn");
  if (flyBtn) flyBtn.addEventListener("click", function () {
    if (!ND.flyIn) return;
    var ok = ND.flyIn(sats.map(function (s) { return s.el; }), {
      max: 13,
      onStart: function () { flyPause = true; },
      onDone: function () { flyPause = false; lastT = performance.now(); }
    });
    if (!ok) flyPause = false;
  });
  orb.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ND.go("paper.html"); } });

  ND.starfield(document.getElementById("stars"));
  var h = ND.hoshino(document.getElementById("hoshino"));
  // 背景视差：星空画布与守望者轻微反向移动
  ND.parallax([{ el: document.getElementById("hoshino"), kx: 14, ky: 9 }], { damp: 0.06 });

  /* 提醒：新特刊 / 时光胶囊到期 —— 只在门户说一句，不打扰阅读 */
  ND.me().then(function (u) {
    if (!u) return;
    ND.api("/api/capsules?due=1").then(function (r) { if (r && r.items && r.items.length) setTimeout(function () { h.say("有一枚你留给自己的时光胶囊到期了，它已经放在今天刊物的头版。", 7000); }, 5000); }).catch(function () {});
  });
})();
