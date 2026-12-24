/**
 * 星日报 · 正刊九格取数（整体平移自今日盲盒 server.js，接口与降级链不变）
 *
 * 为什么不重写：这套取数链经过 48 次提交打磨——番剧四级降级、萌宠三级降级、
 * 单源自愈重试、"沿用上次结果"兜底——重写只会丢经验。这里只把依赖的工具函数
 * 换成 packages/shared/http.js 的同名实现。
 */
"use strict";

const { fetchJSON, withRetry, pick, sleep, fetchImage, safeImageUrl } = require("../../packages/shared/http.js");

const WORDS = [
  "serendipity", "ephemeral", "resilient", "luminous", "tranquil",
  "curious", "diligent", "modest", "vivid", "wander"
];

async function loadPet() {
  // 主源 dog.ceo 偶发 503，逐级降级；最后一档为占位图，保证卡片不空
  const sources = [
    async () => {
      const d = await fetchJSON("https://dog.ceo/api/breeds/image/random");
      if (d && d.message) return { src: d.message, note: "dog.ceo · 每次刷新换一张" };
      throw new Error("dog.ceo 无图片");
    },
    async () => {
      const d = await fetchJSON("https://random.dog/woof.json");
      if (d && d.url && /\.(jpg|jpeg|png|gif|webp)$/i.test(d.url)) {
        return { src: d.url, note: "random.dog · 备用源" };
      }
      throw new Error("random.dog 返回非图片");
    },
    async () => {
      return {
        src: "https://place.dog/600/400?" + Date.now(),
        note: "place.dog · 占位图"
      };
    }
  ];

  for (const s of sources) {
    try {
      const r = await s();
      return {
        kind: "photo",
        src: r.src,
        alt: "随机狗狗",
        headline: "随机汪星人",
        note: r.note
      };
    } catch (e) {
      // 继续尝试下一档
    }
  }
  throw new Error("所有狗图源均不可用");
}

/* 编辑部手写冷笑话池（自有内容，无版权问题）。
   JokeAPI 没有中文语种，整刊默认排手写中文；「换一格」时再去公开接口拿英文原味冷笑话。 */
const ZH_JOKES = [
  "程序员最讨厌的两件事：一是别人不写注释，二是别人逼自己写注释。",
  "为什么程序员分不清万圣节和圣诞节？因为 Oct 31 == Dec 25。",
  "我给路由器讲了个笑话，它没笑，只是重启了一下。",
  "香蕉去上班，被门卫拦下：请把皮脱了再进。",
  "有一只鲨鱼吃下了一颗绿豆，后来它变成了绿豆鲨。",
  "企鹅走进酒吧，问老板：你们这儿冷不冷？老板说：你穿着西装还嫌冷？",
  "我问闹钟：你为什么总在 worst time 响？它说：因为你从来不定 best time。",
  "一个 SQL 查询走进酒吧，走到两张表前问：可以 JOIN 你们吗？",
  "橡皮擦对铅笔说：你写的每一个字，我都会抹掉。铅笔说：那你为什么还跟着我？",
  "章鱼最怕什么？最怕别人让它「伸手」打招呼——它不知道该伸哪只。",
  "WiFi 和蓝牙吵架，WiFi 说：你离我远点，信号都被你挤没了。",
  "月亮对太阳说：你白天那么亮，晚上怎么不来上班？太阳说：我上夜班的时候，你们都看不见我。",
  "馒头和面条打架，馒头打不过跑了。遇到花卷，馒头把花卷揍了一顿：别以为烫了头我就不认识你。",
  "医生问病人：你平时运动吗？病人说：我每天都会「权衡利弊」。医生说：那不算。病人说：算的，利弊各一斤。",
  "雨滴落在键盘上，回车键被按了一下，整篇稿子就这样交了。",
  "冰箱里有一盏灯，每次我打开它都亮着。我很好奇：我不打开的时候，它在干什么？",
];

function zhJoke() {
  const d = new Date(Date.now() + 8 * 3600 * 1000); // 北京时间
  const key = d.getUTCFullYear() * 372 + d.getUTCMonth() * 31 + d.getUTCDate();
  const i = key % ZH_JOKES.length;
  return { kind: "text", headline: ZH_JOKES[i], note: "编辑部手写 · 换一格看英文原味" };
}

async function loadJoke(fresh) {
  if (!fresh) return zhJoke();
  try {
    const d = await fetchJSON("https://v2.jokeapi.dev/joke/Any?safe-mode&type=single", {
      timeout: 6000
    });
    if (d && d.joke) {
      return { kind: "text", headline: d.joke, note: "JokeAPI · " + (d.category || "Misc") };
    }
  } catch (e) { /* 走备用源 */ }
  try {
    const d2 = await fetchJSON("https://icanhazdadjoke.com/", { timeout: 6000 });
    if (d2 && d2.joke) return { kind: "text", headline: d2.joke, note: "icanhazdadjoke · 备用源" };
  } catch (e) { /* 走手写池 */ }
  const z = zhJoke();
  return Object.assign(z, { note: "编辑部手写 · 接口没应答" });
}

async function loadBuzz() {
  const d = await fetchJSON("https://corporatebs-generator.sameerkumar.website/");
  if (!d || !d.phrase) throw new Error("无内容");
  return {
    kind: "text",
    headline: "“" + d.phrase + "”",
    note: "Corporate BS · 翻译成人话：一句听着很专业、实则模糊的场面话"
  };
}

async function loadWord() {
  const w = pick(WORDS);

  // 主源 Datamuse：免 key、响应快、带词性与多义项
  try {
    const arr = await fetchJSON(
      "https://api.datamuse.com/words?sp=" + encodeURIComponent(w) + "&md=dpr&max=1",
      { timeout: 6000 }
    );
    if (Array.isArray(arr) && arr[0] && arr[0].defs && arr[0].defs.length) {
      const item = arr[0];
      const defs = item.defs.map((d) => {
        const parts = d.split("\t");
        return { pos: parts[0] || "", text: parts[1] || "" };
      });
      const first = defs[0];
      const more = defs.slice(1, 3).map((d) => d.text).filter(Boolean);
      return {
        kind: "word",
        word: item.word || w,
        phonetic: "",
        partOfSpeech: first.pos,
        definition: first.text,
        example: more.join(" / "),
        note: "Datamuse · 多义项"
      };
    }
  } catch (e) { /* 退回 dictionaryapi */ }

  const d = await fetchJSON(
    "https://api.dictionaryapi.dev/api/v2/entries/en/" + encodeURIComponent(w),
    { timeout: 7000 }
  );
  if (!Array.isArray(d) || !d[0]) throw new Error("无词条");
  const entry = d[0];
  const meaning = (entry.meanings && entry.meanings[0]) || {};
  const def = (meaning.definitions && meaning.definitions[0]) || {};
  const phonetic =
    entry.phonetic ||
    (entry.phonetics && entry.phonetics.find((p) => p.text) || {}).text ||
    "";
  return {
    kind: "word",
    word: entry.word || w,
    phonetic,
    partOfSpeech: meaning.partOfSpeech || "",
    definition: def.definition || "暂无释义",
    example: def.example || "",
    note: "Free Dictionary API · 备用源"
  };
}

function proxyCover(u) {
  return u ? "/api/image?url=" + encodeURIComponent(u) : "";
}

/* 番剧：AniList 为主，Jikan 顶班，Shikimori 兜底，Kitsu 最后；全挂则沿用上次结果，不让这一格变空 */
let animeLast = null;

async function animeFromAniList() {
  const page = 1 + Math.floor(Math.random() * 5);
  const body = JSON.stringify({
    query:
      "query($page:Int){Page(page:$page,perPage:25){media(type:ANIME,sort:SCORE_DESC){id title{romaji native} averageScore episodes coverImage{large} siteUrl}}}",
    variables: { page }
  });
  const d = await fetchJSON("https://graphql.anilist.co", {
    method: "POST",
    body,
    timeout: 6500,
    headers: { Origin: "https://anilist.co", Referer: "https://anilist.co/" }
  });
  const list = d && d.data && d.data.Page && d.data.Page.media;
  if (!Array.isArray(list) || !list.length) throw new Error("无番剧");
  const a = pick(list.filter((x) => x.coverImage && x.coverImage.large));
  if (!a) throw new Error("无带封面的番剧");
  const nat = a.title.native && a.title.native !== a.title.romaji ? a.title.native : "";
  return {
    kind: "anime",
    title: nat || a.title.romaji,
    titleAlt: nat ? a.title.romaji : "",
    score: a.averageScore,
    episodes: a.episodes,
    cover: a.coverImage.large,
    link: a.siteUrl,
    note: "AniList"
  };
}

async function animeFromKitsu() {
  const d = await fetchJSON("https://kitsu.io/api/edge/trending/anime?limit=12", { timeout: 9000 });
  const list = d && d.data;
  if (!Array.isArray(list) || !list.length) throw new Error("无番剧");
  const ok = list.filter((x) => x && x.attributes && x.attributes.posterImage && (x.attributes.posterImage.large || x.attributes.posterImage.original));
  if (!ok.length) throw new Error("无带封面的番剧");
  const a = pick(ok).attributes;
  const jp = (a.titles && a.titles.ja_jp) || "";
  const roman = a.canonicalTitle || (a.titles && a.titles.en_jp) || "";
  return {
    kind: "anime",
    title: jp || roman,
    titleAlt: jp && roman && jp !== roman ? roman : "",
    score: a.averageRating ? Math.round(parseFloat(a.averageRating)) : null,
    episodes: a.episodeCount || null,
    cover: proxyCover(a.posterImage.large || a.posterImage.original),
    link: a.slug ? "https://kitsu.io/anime/" + a.slug : "",
    note: "Kitsu · 备用源"
  };
}

async function animeFromJikan() {
  const d = await fetchJSON("https://api.jikan.moe/v4/top/anime?limit=20&filter=bypopularity", { timeout: 9000 });
  const list = d && d.data;
  if (!Array.isArray(list) || !list.length) throw new Error("无番剧");
  const ok = list.filter((x) => x.images && x.images.jpg && (x.images.jpg.large_image_url || x.images.jpg.image_url));
  if (!ok.length) throw new Error("无带封面的番剧");
  const a = pick(ok);
  const jp = a.title_japanese && a.title_japanese !== (a.title_english || a.title) ? a.title_japanese : "";
  return {
    kind: "anime",
    title: jp || a.title_english || a.title,
    titleAlt: jp && a.title_english ? a.title_english : "",
    score: a.score ? Math.round(a.score * 10) : null,
    episodes: a.episodes,
    cover: proxyCover(a.images.jpg.large_image_url || a.images.jpg.image_url),
    link: a.url,
    note: "Jikan · MyAnimeList"
  };
}

async function animeFromShikimori() {
  const d = await fetchJSON("https://shikimori.one/api/animes?limit=20&order=ranked", { timeout: 9000 });
  const list = Array.isArray(d) ? d : d && d.animes;
  if (!Array.isArray(list) || !list.length) throw new Error("无番剧");
  const ok = list.filter((x) => x.image && (x.image.original || x.image.preview));
  if (!ok.length) throw new Error("无带封面的番剧");
  const a = pick(ok);
  return {
    kind: "anime",
    title: a.russian || a.name,
    titleAlt: a.name && a.name !== a.russian ? a.name : "",
    score: a.score ? Math.round(parseFloat(a.score) * 10) : null,
    episodes: a.episodes,
    cover: proxyCover("https://shikimori.one" + (a.image.original || a.image.preview)),
    link: "https://shikimori.one" + (a.url || ""),
    note: "Shikimori · 备用源"
  };
}

async function trySource(fn) {
  let first = null;
  try {
    return await fn();
  } catch (e) {
    first = e;
  }
  await new Promise((r) => setTimeout(r, 350));
  try {
    return await fn();
  } catch (e2) {
    throw e2 || first;
  }
}

async function loadAnime() {
  const sources = [animeFromAniList, animeFromJikan, animeFromShikimori, animeFromKitsu];
  let last = null;
  for (const s of sources) {
    try {
      const r = await trySource(s);
      animeLast = r;
      return r;
    } catch (e) {
      last = e;
    }
  }
  if (animeLast) {
    return Object.assign({}, animeLast, { note: animeLast.note + " · 上游限流，沿用上次结果" });
  }
  throw last || new Error("番剧源均不可用");
}

async function loadDeal() {
  const list = await fetchJSON(
    "https://www.cheapshark.com/api/1.0/deals?upperPrice=25&pageSize=20&sortBy=Deal%20Rating"
  );
  if (!Array.isArray(list) || !list.length) throw new Error("无折扣");
  const g = pick(list);
  const saving = Math.round(parseFloat(g.savings) || 0);
  let cheapest = null;
  try {
    const det = await fetchJSON(
      "https://www.cheapshark.com/api/1.0/games?id=" + encodeURIComponent(g.gameID),
      { timeout: 6000 }
    );
    const c = det && det.cheapestPriceEver;
    if (c && c.price) {
      cheapest = {
        price: parseFloat(c.price),
        date: c.date ? new Date(c.date * 1000).toISOString().slice(0, 10) : ""
      };
    }
  } catch (e) { /* 拿不到史低不影响这一格 */ }
  return {
    kind: "deal",
    title: g.title,
    salePrice: g.salePrice,
    normalPrice: g.normalPrice,
    saving,
    thumb: g.thumb,
    rating: g.dealRating,
    store: g.storeID,
    cheapestEver: cheapest,
    note: "CheapShark · Steam/PC 折扣"
  };
}

async function loadMeme() {
  // reddit 图床在国内不可达，改为本机后端代理 Bing 每日图 / 二次元图
  // v5.3：每次请求都带唯一 token，否则同一时间桶内刷多少次都是同一张图
  const variant = Math.random() < 0.35 ? "bing" : "acg";
  const nonce = Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  return {
    kind: "image",
    src: "/api/image?kind=" + variant + "&t=" + nonce,
    full: "/api/image?kind=" + variant,
    headline: variant === "bing" ? "Bing 壁纸 · 随机一张" : "随机二次元图",
    source: variant === "bing" ? "Bing" : "ACG",
    note: "图源经中转，不暴露源站"
  };
}

/* Bing 官方归档：一次可取连续 8 天，拼三段就是 24 张池子，每次随机挑一张 */
async function loadBingArchiveImage() {
  const chunk = Math.floor(Math.random() * 3);
  const d = await fetchJSON(
    "https://www.bing.com/HPImageArchive.aspx?format=js&idx=" + chunk * 8 + "&n=8&mkt=zh-CN",
    { timeout: 7000 }
  );
  const list = ((d && d.images) || []).filter((i) => i && i.urlbase);
  if (!list.length) throw new Error("Bing 归档无图");
  const item = pick(list);
  return fetchImage("https://www.bing.com" + item.urlbase + "_1920x1080.jpg");
}

async function loadAdvice() {
  const d = await fetchJSON("https://api.adviceslip.com/advice", { timeout: 6000 });
  const slip = d && d.slip;
  if (!slip || !slip.advice) throw new Error("无建议");
  return {
    kind: "text",
    headline: slip.advice,
    note: "Advice Slip · 随机建议 #" + slip.id
  };
}

async function loadWeather(lat, lon, cityName) {
  const d = await fetchJSON(
    "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=" +
      lat.toFixed(2) + "&lon=" + lon.toFixed(2),
    { timeout: 10000 }
  );
  const ts = d && d.properties && d.properties.timeseries;
  if (!Array.isArray(ts) || !ts.length) throw new Error("无天气数据");
  const now = ts[0].data.instant.details;
  const next = (ts[0].data.next_1_hours || ts[0].data.next_6_hours || {});
  const symbol = (next.summary && next.summary.symbol_code) || "";
  return {
    kind: "weather",
    city: cityName,
    temp: Math.round(now.air_temperature),
    humidity: Math.round(now.relative_humidity),
    wind: now.wind_speed,
    desc: weatherText(symbol),
    symbol,
    note: "met.no · 免 key"
  };
}

function weatherText(code) {
  if (!code) return "数据缺失";
  const s = code.toLowerCase();
  if (s.includes("thunder")) return "雷雨";
  if (s.includes("heavyrain")) return "大雨";
  if (s.includes("lightrain")) return "小雨";
  if (s.includes("rain")) return "有雨";
  if (s.includes("heavy snow") || s.includes("heavysnow")) return "大雪";
  if (s.includes("lightsnow")) return "小雪";
  if (s.includes("snow")) return "降雪";
  if (s.includes("sleet")) return "雨夹雪";
  if (s.includes("fog")) return "有雾";
  if (s.includes("partlycloudy")) return "多云";
  if (s.includes("cloudy")) return "阴天";
  if (s.includes("fair")) return "晴间多云";
  if (s.includes("clear")) return "晴";
  return "未知";
}

/* ---------------- 板块注册表 ----------------
 * 新增栏目时在这里挂一行即可：id 用于接口路径与剪报归属，num 是版面上的编号。
 * 刊首语、金句、盲盒不属于"公开 API 聚合"，由 server.js 单独处理。
 */
const BOARDS = [
  { id: "weather", num: "01", title: "今日天气", source: "met.no", load: null },
  { id: "pet", num: "02", title: "今日萌宠", source: "dog.ceo", load: loadPet },
  { id: "joke", num: "03", title: "冷笑话", source: "编辑部手写", load: loadJoke },
  { id: "buzz", num: "04", title: "职场黑话", source: "Corporate BS", load: loadBuzz },
  { id: "word", num: "05", title: "今日单词", source: "Datamuse", load: loadWord },
  { id: "anime", num: "06", title: "番剧推荐", source: "AniList", load: loadAnime },
  { id: "deal", num: "07", title: "游戏特惠", source: "CheapShark", load: loadDeal },
  { id: "meme", num: "08", title: "今日一图", source: "Bing / ACG 代理", load: loadMeme },
  { id: "advice", num: "09", title: "今日建议", source: "Advice Slip", load: loadAdvice }
];

const DEFAULT_CITY = { name: "温州", lat: 27.99, lon: 120.70 };
const CACHE_TTL = 5 * 60 * 1000;
const WEATHER_TTL = 20 * 60 * 1000;

module.exports = { BOARDS, DEFAULT_CITY, CACHE_TTL, WEATHER_TTL, loadWeather, loadBingArchiveImage, fetchImage, safeImageUrl };
