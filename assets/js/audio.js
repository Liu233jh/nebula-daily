/* 声音刊：优先播后端缓存的 wav（经 nebula-echo 的 TTS，有计量）；没配 TTS 时用浏览器自带朗读 */
(function () {
  "use strict";
  var INFO = ND.issue();
  document.getElementById("issue").innerHTML = '<span class="stamp">' + ND.stamp() + "</span>第 " + INFO.no + " 期 · " + INFO.iso + " · 星期" + INFO.wd;
  var sites = JSON.parse(localStorage.getItem("nd:read:sites:" + INFO.no) || "[]");
  if (sites.indexOf("audio") < 0) { sites.push("audio"); localStorage.setItem("nd:read:sites:" + INFO.no, JSON.stringify(sites)); }

  var player = document.getElementById("player"), play = document.getElementById("play"), bar = document.getElementById("bar"), time = document.getElementById("time");
  var voice = document.getElementById("voice"), engine = document.getElementById("engine"), disc = document.getElementById("disc");
  var usingSpeech = false, current = null, rate = 1, t0 = 0;
  // 浏览器朗读没有进度事件，按已播放秒数估算（按 3 分钟满格）
  setInterval(function () { if (usingSpeech && play.textContent === "❚❚") { var s = (Date.now() - t0) / 1000; time.textContent = fmt(s); bar.style.width = Math.min(100, s / 180 * 100) + "%"; } }, 500);

  function fmt(s) { s = Math.floor(s || 0); return "0" + Math.floor(s / 60) + ":" + ("0" + (s % 60)).slice(-2); }
  function setPlaying(on) { play.textContent = on ? "❚❚" : "▶"; disc.classList.toggle("spin", on); if (on) track(); }
  function track() { if (ND.state.me) ND.api("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "read-end", board: "audio", issue: INFO.no }) }).catch(function () {}); }

  function load() {
    engine.textContent = "正在准备朗读稿…";
    play.disabled = true;
    ND.get("/api/audio/issue?voice=" + voice.value).then(function (m) {
      current = m;
      document.getElementById("script").textContent = m.text || "（朗读稿为空）";
      if (m.url) {
        usingSpeech = false;
        player.src = m.url; player.load();
        engine.textContent = "主播：星野 · 声音刊（服务端生成" + (m.cached ? "，已缓存" : "") + "）";
        play.disabled = false;
      } else {
        usingSpeech = true;
        engine.textContent = "服务端未配置 TTS，改用本机浏览器朗读（" + (window.speechSynthesis ? "可用" : "不可用") + "）";
        play.disabled = !window.speechSynthesis;
      }
    }).catch(function (e) { engine.textContent = e.message || "朗读稿没取到"; });
  }

  function speak(on) {
    if (!window.speechSynthesis) return;
    if (!on) { speechSynthesis.cancel(); setPlaying(false); return; }
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(current.text);
    u.lang = "zh-CN"; u.rate = rate;
    var zh = speechSynthesis.getVoices().filter(function (v) { return /zh|Chinese/i.test(v.lang); })[0];
    if (zh) u.voice = zh;
    t0 = Date.now();
    u.onstart = function () { setPlaying(true); };
    u.onend = function () { setPlaying(false); };
    u.onerror = function () { setPlaying(false); };
    speechSynthesis.speak(u);
  }

  play.addEventListener("click", function () {
    if (usingSpeech) return speak(play.textContent === "▶");
    if (player.paused) player.play(); else player.pause();
  });
  player.addEventListener("play", function () { setPlaying(true); });
  player.addEventListener("pause", function () { setPlaying(false); });
  player.addEventListener("timeupdate", function () { time.textContent = fmt(player.currentTime); if (player.duration) bar.style.width = (player.currentTime / player.duration * 100) + "%"; });
  player.addEventListener("ended", function () { setPlaying(false); track(); });
  voice.addEventListener("change", load);
  if (window.speechSynthesis) speechSynthesis.getVoices(); // 预热声源列表

  ND.mountNav();
  load();
})();
