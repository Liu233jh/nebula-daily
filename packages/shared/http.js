/**
 * 星日报 · 共享工具：取数、缓存、降级
 *
 * 全部平移自今日盲盒 server.js 与落针 server.js，两边的请求函数参数风格不同
 * （一边 {timeout, headers}，一边 (url, opts, ms)），这里两套都保留，调用方代码不用改。
 * 零第三方依赖，只用 Node 内置 fetch。
 */
"use strict";

const DEFAULT_UA = "NebulaDaily/1.0 (+https://github.com/Liu233jh/nebula-daily)";

function timeoutSignal(ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  return { signal: ctrl.signal, clear: () => clearTimeout(timer) };
}

function isAbort(e) {
  return e && (e.name === "AbortError" || /abort/i.test(e.message || ""));
}

/** 今日盲盒风格：fetchJSON(url, { timeout, method, headers, body }) → JSON，失败抛带 status 的 Error */
async function fetchJSON(url, opts) {
  const o = opts || {};
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), o.timeout || 8000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      method: o.method || "GET",
      headers: Object.assign(
        { Accept: "application/json", "User-Agent": DEFAULT_UA },
        o.body ? { "Content-Type": "application/json" } : {},
        o.headers || {}
      ),
      body: o.body || undefined
    });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error("上游返回 " + res.status);
      err.status = res.status;
      err.body = text.slice(0, 200);
      throw err;
    }
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error("上游响应不是合法 JSON");
    }
  } catch (e) {
    if (isAbort(e)) {
      const err = new Error("上游超时");
      err.status = 504;
      throw err;
    }
    if (e instanceof TypeError) {
      const err = new Error("上游连接失败");
      err.status = 502;
      throw err;
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/** 落针风格：fetchJson(url, { headers, ua }, ms) → { status, body } */
async function fetchJson(url, opts = {}, ms = 8000) {
  const { signal, clear } = timeoutSignal(ms);
  try {
    const r = await fetch(url, {
      signal,
      headers: {
        ...(opts.headers || {}),
        ...(opts.ua ? { "user-agent": opts.ua } : { "user-agent": DEFAULT_UA }),
        accept: "application/json",
      },
    });
    const body = await r.text();
    if (!r.ok) throw new Error(`${url} -> HTTP ${r.status}`);
    try {
      return JSON.parse(body);
    } catch (e) {
      throw new Error(`${url} -> invalid JSON`);
    }
  } finally {
    clear();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** 进程内缓存：key → { data, expire }。冷启动后清空，可接受（README 里写明） */
function createStore() {
  const store = new Map();
  async function memo(key, ttlMs, loader) {
    const hit = store.get(key);
    if (hit && hit.expire > Date.now()) return hit.data;
    const data = await loader();
    store.set(key, { data, expire: Date.now() + ttlMs });
    return data;
  }
  function set(key, data, ttlMs) {
    store.set(key, { data, expire: Date.now() + ttlMs });
  }
  function get(key) {
    const hit = store.get(key);
    return hit && hit.expire > Date.now() ? hit.data : undefined;
  }
  return { memo, set, get, store };
}

// 上游偶发 5xx，先自愈一次再交给前端
async function withRetry(fn, times) {
  const n = times || 2;
  let last;
  for (let i = 0; i < n; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (i < n - 1) await sleep(600 * (i + 1));
    }
  }
  throw last;
}

/* 图片中转的安全校验：只放公网 http(s)，挡住内网 / 回环 / 云元数据地址 */
function safeImageUrl(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch (e) {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".lan")) return null;
  if (h.startsWith("[") || h.indexOf(":") !== -1) {
    const v6 = h.replace(/[\[\]]/g, "");
    if (v6 === "::1" || /^f[cd]/.test(v6) || /^fe[89ab]/.test(v6)) return null;
    return u.toString();
  }
  if (/^\d{1,3}(\.[0-9]{1,3}){3}$/.test(h)) {
    const p = h.split(".").map(Number);
    if (p[0] === 0 || p[0] === 10 || p[0] === 127 || p[0] === 169) return null;
    if (p[0] === 192 && p[1] === 168) return null;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return null;
    if (p[0] === 100 && p[1] >= 64 && p[1] <= 127) return null;
    return u.toString();
  }
  if (!h.includes(".")) return null;
  return u.toString();
}

/** 下载图片：只认 image/*，12 秒超时 */
async function fetchImage(url, ua) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": ua || "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
        Accept: "image/*"
      },
      redirect: "follow"
    });
    if (!res.ok) {
      const err = new Error("图片源返回 " + res.status);
      err.status = res.status;
      throw err;
    }
    const type = res.headers.get("content-type") || "image/jpeg";
    if (!type.startsWith("image/")) throw new Error("返回的不是图片");
    return { buf: Buffer.from(await res.arrayBuffer()), type };
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { fetchJSON, fetchJson, sleep, pick, createStore, withRetry, safeImageUrl, fetchImage, timeoutSignal, DEFAULT_UA };
