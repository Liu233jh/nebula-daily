/**
 * 本机偏好回流（localStorage 版）—— 云端用户层的离线替身
 *
 * 登录读者的行为仍走服务端 /api/events（权重落在账号里）；这里同时把同一份行为记在本机，
 * 没登录 / 后端不可达 / 静态站时，用它算权重并重排九格。权重表与服务端 lib/user.js 的 WEIGHTS 一致：
 *   clip 2 · highlight 3 · dwell 1 · read-end 1 · skip -1
 *
 * 验证方式：me.html「偏好权重」面板会实时显示本机权重；在正刊收藏某一格（+2）或停留 30 秒（+1）后刷新即可看到变化。
 * 服务端 (Node / Cloudflare Worker) 接口不变：/api/events、/api/memory、/api/clips/sync —— 上云时把 ND_API_BASE 指过去即可。
 */
(function (root) {
  "use strict";
  var KEY_PREFS = "nd:prefs", KEY_EVENTS = "nd:events", MAX_EVENTS = 200;
  var WEIGHTS = { clip: 2, highlight: 3, dwell: 1, "read-end": 1, skip: -1 };
  var LABELS = { clip: "收藏", highlight: "划线", dwell: "停留", "read-end": "读完", skip: "跳过" };

  function store() {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  }
  function readJSON(key, fb) { try { var v = store() && store().getItem(key); return v ? JSON.parse(v) : fb; } catch (e) { return fb; } }
  function write(key, val) { try { store() && store().setItem(key, JSON.stringify(val)); } catch (e) {} }

  /** 记录一次行为并更新权重；返回更新后的权重 */
  function track(type, board, extra) {
    var w = WEIGHTS[type];
    var prefs = readJSON(KEY_PREFS, {});
    if (board && w) {
      prefs[board] = Math.max(0, (prefs[board] || 0) + w);
      write(KEY_PREFS, prefs);
    }
    var ev = readJSON(KEY_EVENTS, []);
    ev.push(Object.assign({ type: type, board: board || null, at: Date.now() }, extra || {}));
    write(KEY_EVENTS, ev.slice(-MAX_EVENTS));
    return prefs;
  }
  function weights() { return readJSON(KEY_PREFS, {}); }
  function events() { return readJSON(KEY_EVENTS, []); }
  /** 与服务端 applyPersonal 同一规则：权重高的栏目在前，相同保持原顺序；没有任何记录返回 null */
  function order(boards) {
    if (!boards) return null;
    var w = weights();
    var ids = Object.keys(boards).filter(function (id) { return id !== "needle" && id !== "quote"; });
    var sorted = ids.slice().sort(function (a, b) { return (w[b] || 0) - (w[a] || 0); });
    return sorted.some(function (id) { return (w[id] || 0) > 0; }) ? sorted : null;
  }
  /** 把服务端偏好并入本机（登录后拉到 /api/memory 时调用）：逐栏目取较大值 */
  function merge(remote) {
    var w = weights();
    Object.keys(remote || {}).forEach(function (k) { if ((remote[k] || 0) > (w[k] || 0)) w[k] = remote[k]; });
    write(KEY_PREFS, w);
    return w;
  }
  function clear() { write(KEY_PREFS, {}); write(KEY_EVENTS, []); }

  var api = { WEIGHTS: WEIGHTS, LABELS: LABELS, track: track, weights: weights, events: events, order: order, merge: merge, clear: clear, KEYS: { prefs: KEY_PREFS, events: KEY_EVENTS } };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && root.ND) root.ND.pref = api;
})(typeof window !== "undefined" ? window : null);
