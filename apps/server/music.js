/**
 * 星日报 · 副刊《落针》取数（整体平移自 daily-mashup-music/server.js）
 *
 * 三榜降级链、华语过滤、MusicBrainz 年表（≤1 req/s 串行队列）与封面白名单代理原样保留。
 * 改动只有一处：榜单原来"每次都真打上游、不缓存"，合站后刊首语与用户刷新会叠加请求，
 * 所以在 server.js 一层加了 5 分钟缓存，这里保持纯取数。
 */
"use strict";

const { fetchJson } = require("../../packages/shared/http.js");

const UA_APP = "Luozhen/1.0 (+https://github.com/Liu233jh/nebula-daily)";

const APPLE_CN = "https://rss.marketingtools.apple.com/api/v2/cn/music/most-played/25/songs.json";
const BILI_RANK = "https://api.bilibili.com/x/web-interface/ranking/v2?rid=3&type=all";
const ITUNES_RSS = (c) => `https://itunes.apple.com/${c}/rss/topsongs/limit=25/json`;

const BILI_HEADERS = {
  referer: "https://www.bilibili.com/",
  "user-agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
};

// Apple 封面直出 400×400 JPEG：交给浏览器直连 mzstatic CDN，不走本机代理（免费档 CPU 扛不住 25 张）
function appleThumb(url) {
  return String(url || "")
    .replace(/(\d+)x(\d+)(bb|sc|sr)/, "400x400$3")
    .replace(/\.(png|jpg|jpeg|webp)$/i, ".jpg");
}

const GENERIC_GENRE = /^(音乐|Music|歌曲|Song|Songs|其他)$/i;
function pickGenre(list) {
  const arr = (list || []).map((g) => (g && g.name) || "").filter(Boolean);
  const specific = arr.find((n) => !GENERIC_GENRE.test(n));
  return specific || arr[0] || "";
}

function clockLabel(d = new Date()) {
  const t = new Date(d.getTime() + 8 * 3600 * 1000); // 输出北京时间
  return `${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}`;
}

// Apple 中国区：结构规整，但偶发 301 卡住，靠超时兜底
async function loadAppleCn() {
  const d = await fetchJson(APPLE_CN, {}, 9000);
  const rows = (d.feed && d.feed.results) || [];
  if (!rows.length) throw new Error("apple-cn empty");
  return rows.slice(0, 25).map((x, i) => ({
    rank: i + 1,
    id: String(x.id || i),
    name: x.name,
    artist: x.artistName,
    cover: appleThumb(x.artworkUrl100),
    url: x.url,
    releaseDate: (x.releaseDate || "").slice(0, 10),
    genre: pickGenre(x.genres),
  }));
}

// B 站音乐区：稳定，但非严格唱片榜，作为竞速备选
async function loadBili() {
  const d = await fetchJson(BILI_RANK, { headers: BILI_HEADERS }, 7000);
  const list = d && d.data && d.data.list;
  if (!list || !list.length) throw new Error("bili empty");
  return list.slice(0, 25).map((x, i) => ({
    rank: i + 1,
    id: x.bvid,
    name: x.title.replace(/^【[^】]*】/, "").trim() || x.title,
    artist: (x.owner && x.owner.name) || "",
    cover: (x.pic || "").replace(/^http:/, "https:"),
    url: `https://www.bilibili.com/video/${x.bvid}`,
    releaseDate: x.pubdate ? new Date(x.pubdate * 1000).toISOString().slice(0, 10) : "",
    genre: "B 站音乐区",
    source: "bilibili",
  }));
}

// iTunes 日/美：旧版 RSS，0.6s 左右，纯语种，稳定
async function loadItunes(country) {
  const d = await fetchJson(ITUNES_RSS(country), {}, 8000);
  const rows = (d.feed && d.feed.entry) || [];
  if (!rows.length) throw new Error(`itunes-${country} empty`);
  return rows.slice(0, 25).map((e, i) => ({
    rank: i + 1,
    id: (e.id && e.id.attributes && e.id.attributes["im:id"]) || String(i),
    name: e["im:name"].label,
    artist: e["im:artist"].label,
    cover: appleThumb(e["im:image"][e["im:image"].length - 1].label),
    url: e.link && e.link.attributes ? e.link.attributes.href : "",
    releaseDate: (e["im:releaseDate"] && e["im:releaseDate"].attributes.label) || "",
    genre: pickGenre([{ name: (e.category && e.category.attributes && e.category.attributes.label) || "" }]),
  }));
}

/* ─────────────── 华语过滤：把「国语榜」里明显非华语的条目摘掉 ─────────────── */

const CJK = /[\u3400-\u9FFF]/;        // 汉字（不含假名）
const KANA = /[\u3040-\u30FF]/;       // 假名：基本判为日语
const CN_GENRE = /國語|国语|華語|华语|廣東|广东|香港|粵|粤|Cantonese|Mandarin|Mandopop|Cantopop/i;
const FOREIGN_GENRE = /K-Pop|K\s?pop|韓國|韩国|日本|J-Pop|J\s?pop|Anime|アニメ|Country|Classical|古典|Jazz|爵士/i;

function isChineseTrack(x) {
  const artist = x.artist || "";
  const name = x.name || "";
  const genre = x.genre || "";
  if (KANA.test(artist) || KANA.test(name)) return false;   // 有假名 → 日语
  if (CN_GENRE.test(genre)) return true;                    // 类型标了华语 / 粤语 / 香港
  if (FOREIGN_GENRE.test(genre)) return false;              // K-Pop / J-Pop / 日韩 / 乡村 / 古典
  // 剩下的是模糊类型（如「国际流行」「流行乐」「R&B」）：看人名或歌名里有没有汉字
  return CJK.test(artist) || CJK.test(name);
}

function filterChinese(items, keepMin = 12) {
  const kept = items.filter(isChineseTrack);
  if (kept.length < keepMin) return { items, filtered: 0, skipped: true };
  return { items: kept, filtered: items.length - kept.length, skipped: false };
}

/* ─────────────── 国语：Apple 优先，香港店与 B 站逐级兜底 ─────────────── */

function clean(board) {
  if (board.source === "bilibili") return board;  // B 站兜底：标题是视频标题，没有类型可判，原样给出
  const { items, filtered, skipped } = filterChinese(board.items);
  if (skipped) return board;
  return { ...board, items, filtered };
}

async function loadCn(budget = 4500) {
  // 正榜：Apple Music 中国区。偶发 1.3–5 秒、极少数直接挂住，所以给 4.5 秒，超时降级。
  const appleP = loadAppleCn()
    .then((items) => ({ source: "apple", note: "Apple Music 中国区 · 更新", items }))
    .catch(() => null);
  // 备一：iTunes 香港店，0.6 秒稳定，内容为华语唱片（粤语偏多）
  const hkP = loadItunes("hk")
    .then((items) => ({ source: "itunes-hk", note: "iTunes 香港区 · 华语 · 更新", items }))
    .catch(() => null);
  // 备二：B 站音乐区，最快但标题杂，只在上面两个都拿不到时用
  const biliP = loadBili()
    .then((items) => ({ source: "bilibili", note: "B 站音乐区排行 · 更新", items }))
    .catch(() => null);

  const apple = await Promise.race([appleP, new Promise((r) => setTimeout(() => r(null), budget))]);
  if (apple && apple.items.length) return clean(apple);

  const hk = await hkP;
  if (hk && hk.items.length) return clean(hk);

  const bili = await biliP;
  if (bili && bili.items.length) return clean(bili);
  throw new Error("cn 三个源都没有可用数据");
}

/* ─────────────── MusicBrainz ─────────────── */

const MB_BASE = "https://musicbrainz.org/ws/2";
let mbLastCall = 0;
const mbCache = new Map(); // name -> {at, data}

function mbThrottle() {
  const now = Date.now();
  const wait = Math.max(0, 1100 - (now - mbLastCall));
  mbLastCall = now + wait;
  return wait ? new Promise((r) => setTimeout(r, wait)) : Promise.resolve();
}

async function mbJson(url, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    await mbThrottle();
    try {
      return await fetchJson(url, { ua: UA_APP }, 9000);
    } catch (e) {
      lastErr = e;
      // MusicBrainz 偶发 503 / 超时，退避后重试；三次都挂才放弃
      await new Promise((r) => setTimeout(r, 700 + i * 600));
    }
  }
  throw lastErr;
}

async function lookupArtist(rawName) {
  const name = String(rawName || "").trim();
  if (!name) return { found: false, albums: [] };
  const cached = mbCache.get(name);
  if (cached && Date.now() - cached.at < 12 * 3600 * 1000) return cached.data;

  const out = { found: false, albums: [] };
  try {
    // 先整串搜，再按最可能的名字片段搜（"A2O & A2O LITE" 这类合唱名多半查不到）
    const queries = [name];
    const first = name.split(/\s*(?:&|,|，|feat\.|ft\.|\/)\s*/i)[0];
    if (first && first !== name) queries.push(first);

    let artist = null;
    for (const q of queries) {
      const d = await mbJson(
        `${MB_BASE}/artist/?query=${encodeURIComponent(q)}&fmt=json&limit=3`
      );
      // 短名字（≤6 字符，如 "MILK"）极易被模糊检索带到无关艺人，要求名字完全一致才认
      const norm = (v) => String(v || "").toLowerCase().replace(/[\s\p{P}]/gu, "");
      const shortName = /^[\x00-\x7F]+$/.test(name) && norm(name).length <= 6; // 只对短拉丁名从严
      const list = (d.artists || []).filter((a) =>
        shortName ? norm(a.name) === norm(q) : a.score >= 70
      );
      if (list.length) {
        artist = list[0];
        break;
      }
    }
    if (!artist) {
      out.reason = "no-match";
    } else {
      const detail = await mbJson(
        `${MB_BASE}/artist/${artist.id}?inc=release-groups&fmt=json`
      );
      const groups = (detail["release-groups"] || [])
        .filter((g) => (g["primary-type"] || "") === "Album")
        .map((g) => ({ title: g.title, year: (g["first-release-date"] || "").slice(0, 4) }))
        .filter((g) => g.year)
        .sort((a, b) => a.year - b.year);

      const seen = new Set();
      out.found = true;
      out.mbid = artist.id;
      out.name = detail.name || artist.name;
      out.area = (detail.area && detail.area.name) || "";
      out.begin = (detail["life-span"] && detail["life-span"].begin || "").slice(0, 4);
      out.type = (detail.type || artist.type || "") || "";
      out.albums = groups
        .filter((g) => {
          if (seen.has(g.title)) return false;
          seen.add(g.title);
          return true;
        })
        .slice(-12); // 最近的 12 张，外圈早内圈近
    }
  } catch (e) {
    out.reason = "upstream-error";
  }

  // 上游故障的结论不写缓存：503 不等于「这个人不存在」
  if (out.reason !== "upstream-error") mbCache.set(name, { at: Date.now(), data: out });
  return out;
}

/* ─────────────── 封面代理 ─────────────── */

const IMG_HOSTS = [/^is\d?-\w+\.mzstatic\.com$/, /^i\d\.hdslb\.com$/, /^archive\.biliimg\.com$/];

function normalizeImage(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") u.protocol = "https:";
  if (!IMG_HOSTS.some((re) => re.test(u.hostname))) return null;
  // Apple 的缩略图地址带尺寸段，改写并转 JPEG，避免 600px PNG 动辄 700KB
  if (/mzstatic\.com$/.test(u.hostname)) {
    u.pathname = u.pathname
      .replace(/(\d+)x(\d+)(bb|sc|sr)/, "400x400$3")
      .replace(/\.(png|jpg|jpeg|webp)$/i, ".jpg");
  }
  return u.toString();
}

async function getBoard(lang, cnBudget = 4500) {
  const t0 = Date.now();
  let payload;
  if (lang === "cn") {
    const r = await loadCn(cnBudget);
    payload = {
      lang,
      label: "国语榜",
      source: r.source,
      note: `${r.note} ${clockLabel()}`,
      filtered: r.filtered || 0,
      items: r.items.map((x) => ({ ...x, source: r.source })),
    };
  } else if (lang === "jp" || lang === "us") {
    const r = await loadItunes(lang).catch(async () => {
      // 旧版 RSS 挂了再退回 Apple 官方榜单接口
      const cc = lang === "jp" ? "jp" : "us";
      const d = await fetchJson(
        `https://rss.marketingtools.apple.com/api/v2/${cc}/music/most-played/25/songs.json`,
        {},
        9000
      );
      return (d.feed.results || []).map((x, i) => ({
        rank: i + 1, id: String(x.id || i), name: x.name, artist: x.artistName,
        cover: appleThumb(x.artworkUrl100), url: x.url, releaseDate: (x.releaseDate || "").slice(0, 10),
        genre: pickGenre(x.genres),
      }));
    });
    payload = {
      lang,
      label: lang === "jp" ? "日语榜" : "英文榜",
      source: "itunes",
      note: `iTunes ${lang === "jp" ? "日本区" : "美国区"} · 更新 ${clockLabel()}`,
      items: r,
    };
  } else {
    const err = new Error("unknown lang");
    err.code = 404;
    throw err;
  }
  payload.ms = Date.now() - t0;
  return payload;
}

module.exports = { getBoard, lookupArtist, normalizeImage, appleThumb };
