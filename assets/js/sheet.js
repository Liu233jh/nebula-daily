/* ===== 合订本：把九格绘成一张长图 ===== */
function proxiedImg(u) {
  if (!u) return "";
  if (u.charAt(0) === "/") return u;
  return (window.ND?ND.state.apiBase:"")+"/api/image?url=" + encodeURIComponent(u);
}
function loadImg(src) {
  return new Promise(function (resolve) {
    if (!src) return resolve(null);
    var im = new Image(), done = false;
    im.onload = function () { if (!done) { done = true; resolve(im); } };
    im.onerror = function () { if (!done) { done = true; resolve(null); } };
    im.src = proxiedImg(src);
    setTimeout(function () { if (!done) { done = true; resolve(null); } }, 9000);
  });
}
function wrapLines(ctx, text, maxW) {
  var out = [];
  String(text == null ? "" : text).split(/\n/).forEach(function (par) {
    var line = "";
    if (/\s/.test(par)) {
      par.split(/\s+/).forEach(function (word) {
        var t = line ? line + " " + word : word;
        if (line && ctx.measureText(t).width > maxW) {
          out.push(line);
          line = word;
          while (ctx.measureText(line).width > maxW && line.length > 1) {
            var cut = line.length;
            while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > maxW) cut--;
            out.push(line.slice(0, cut));
            line = line.slice(cut);
          }
        } else {
          line = t;
        }
      });
      if (line) out.push(line);
      return;
    }
    for (var i = 0; i < par.length; i++) {
      var c = line + par.charAt(i);
      if (line && ctx.measureText(c).width > maxW) { out.push(line); line = par.charAt(i); }
      else { line = c; }
    }
    if (line) out.push(line);
  });
  return out;
}
function sheetContent(id, s) {
  if (!s) return { text: "此格空 · 上游未响应" };
  if (id === "weather") return {
    head: String(s.temp) + "°　" + (s.desc || s.condition || ""),
    sub: [s.city, s.humidity != null ? "湿度 " + s.humidity + "%" : "", s.wind != null ? "风 " + s.wind + " m/s" : ""].filter(Boolean).join("　·　")
  };
  if (id === "pet") return { img: imageOf(s), cap: s.headline || "随机汪星人" };
  if (id === "joke") return { text: s.headline || "" };
  if (id === "buzz") return { text: s.headline || "", sub: s.note || "" };
  if (id === "word") return { head: (s.word || "") + (s.partOfSpeech ? "　" + s.partOfSpeech : ""), text: s.definition || "" };
  if (id === "anime") return { img: imageOf(s), cap: [s.title, s.score != null ? s.score + " 分" : "", s.episodes ? s.episodes + " 集" : ""].filter(Boolean).join("　") };
  if (id === "deal") {
    var cur = Number(s.salePrice != null ? s.salePrice : (s.price || 0));
    var low = (s.cheapestEver && s.cheapestEver.price != null) ? Number(s.cheapestEver.price) : null;
    return {
      img: s.img || s.thumb,
      text: (s.title || "") + "　$" + cur.toFixed(2) + (s.saving != null ? "（省 " + Math.round(Number(s.saving)) + "%）" : ""),
      sub: low == null ? "" : (cur <= low + 0.011
        ? "史低 · 当前价即历史最低"
        : "史低 $" + low.toFixed(2) + " · 当前高 " + Math.round((cur - low) / low * 100) + "%")
    };
  }
  if (id === "meme") return { img: imageOf(s), cap: s.headline || "今日一图" };
  if (id === "advice") {
    var q = s.headline || "";
    var ascii = !/[\u4e00-\u9fa5]/.test(q);
    return { big: ascii ? ("\u201c" + q + "\u201d") : ("\u300c" + q + "\u300d") };
  }
  return { text: s.headline || "" };
}
function exportSheet() {
  var btn = document.getElementById("exportBtn");
  if (!btn || state.busy) return;
  var label = btn.textContent;
  state.busy = true; btn.disabled = true; btn.textContent = "排版中";

  var items = [];
  ROWS.forEach(function (row) { row.items.forEach(function (it) { items.push(it); }); });
  var blocks = items.map(function (it) { return { it: it, c: sheetContent(it.id, state.data[it.id]), img: null }; });
  var loads = blocks.map(function (b) { return b.c.img ? loadImg(b.c.img) : Promise.resolve(null); });
  var fontsReady = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();

  fontsReady.then(function () { return Promise.all(loads); }).then(function (imgs) {
    var W = 1080, M = 74, CW = W - M * 2;
    var SERIF = '"Noto Serif SC","Songti SC",serif';
    var SANS = '"Noto Sans SC","PingFang SC",sans-serif';
    var cv = document.createElement("canvas");
    var ctx = cv.getContext("2d");

    var totalH = 0;
    blocks.forEach(function (b, i) {
      var c = b.c;
      ctx.font = "600 30px " + SERIF; b.headLines = c.head ? wrapLines(ctx, c.head, CW - 44) : [];
      ctx.font = "500 25px " + SERIF; b.textLines = c.text ? wrapLines(ctx, c.text, CW - 44) : [];
      ctx.font = "500 36px " + SERIF; b.bigLines = c.big ? wrapLines(ctx, c.big, CW - 44) : [];
      ctx.font = "400 21px " + SANS; b.subLines = c.sub ? wrapLines(ctx, c.sub, CW - 44) : [];
      ctx.font = "400 20px " + SANS; b.capLines = c.cap ? wrapLines(ctx, c.cap, CW - 44) : [];
      b.img = imgs[i];
      b.imgH = c.img ? (b.it.id === "anime" ? 330 : 290) : 0;
      var h = 52;
      h += b.headLines.length * 46;
      if (b.imgH) h += b.imgH + 14;
      h += b.bigLines.length * 56;
      h += b.textLines.length * 40;
      h += b.subLines.length * 32;
      h += b.capLines.length * 30;
      h += 30;
      b.h = h;
      totalH += h;
    });

    var HEAD = 300, FOOT = 92;
    var H = HEAD + totalH + FOOT;
    cv.width = W; cv.height = H;
    ctx = cv.getContext("2d");
    ctx.fillStyle = "#f3ede1"; ctx.fillRect(0, 0, W, H);

    /* 报头 */
    ctx.fillStyle = "#171c19"; ctx.font = "900 60px " + SERIF;
    ctx.fillText("星日报", M, 104);
    ctx.fillStyle = "#6c736c"; ctx.font = "500 17px " + SANS;
    ctx.fillText("D A I L Y   M A S H U P", M, 136);
    ctx.textAlign = "right"; ctx.fillStyle = "#6c736c"; ctx.font = "400 19px " + SANS;
    ctx.fillText(ISSUE.iso + "　星期" + ISSUE.wd, W - M, 96);
    ctx.fillText("第 " + ISSUE.no + " 期 · 定价 ¥0", W - M, 124);
    ctx.textAlign = "left";
    ctx.strokeStyle = "rgba(23,28,25,.4)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(M, 162); ctx.lineTo(W - M, 162); ctx.stroke();
    ctx.strokeStyle = "rgba(23,28,25,.14)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(M, 168); ctx.lineTo(W - M, 168); ctx.stroke();
    ctx.fillStyle = "#6c736c"; ctx.font = "400 21px " + SANS;
    ctx.fillText("九格，每格一枚公开接口抓来的今日份。", M, 212);
    ctx.fillText("抓取时刻 " + (state.captured ? clockOf(state.captured) : clockOf(new Date())) + " · 免密钥上游 · 逐格可重排", M, 244);

    /* 报头邮戳 */
    (function () {
      var d = new Date();
      var md = String(d.getMonth() + 1).padStart(2, "0") + "." + String(d.getDate()).padStart(2, "0");
      var cx = W - M - 54, cy = 210, r = 46;
      ctx.save();
      ctx.translate(cx, cy); ctx.rotate(-9 * Math.PI / 180);
      ctx.strokeStyle = "rgba(180,58,33,.8)"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = .5; ctx.lineWidth = 1; ctx.setLineDash([4, 5]);
      ctx.beginPath(); ctx.arc(0, 0, r - 8, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = .9;
      ctx.fillStyle = "rgba(180,58,33,.92)"; ctx.textAlign = "center";
      ctx.font = "500 13px " + SANS; ctx.fillText("NO. " + ISSUE.no, 0, -13);
      ctx.font = "700 22px " + SERIF; ctx.fillText("星日报", 0, 11);
      ctx.font = "500 12px " + SANS; ctx.fillText(md, 0, 31);
      ctx.restore();
      ctx.textAlign = "left"; ctx.fillStyle = "#6c736c";
    })();

    /* 九块 */
    var y = HEAD;
    blocks.forEach(function (b) {
      ctx.fillStyle = "#b43a21"; ctx.font = "600 19px " + SERIF;
      ctx.fillText(b.it.num, M, y + 26);
      ctx.fillStyle = "#171c19"; ctx.font = "600 23px " + SERIF;
      ctx.fillText(b.it.title, M + 48, y + 26);
      var sd = state.data[b.it.id];
      var realSrc = String((sd && sd.note) || b.it.src).split("·")[0].trim().toUpperCase();
      ctx.fillStyle = "#6c736c"; ctx.font = "400 17px " + SANS; ctx.textAlign = "right";
      ctx.fillText(realSrc, W - M, y + 26);
      ctx.textAlign = "left";

      var cy = y + 54;
      if (b.imgH) {
        if (b.img && b.img.naturalWidth) {
          var ir = b.img.naturalWidth / b.img.naturalHeight, r = CW / b.imgH;
          var sx = 0, sy = 0, sw = b.img.naturalWidth, sh = b.img.naturalHeight;
          if (ir > r) { sw = sh * r; sx = (b.img.naturalWidth - sw) / 2; }
          else { sh = sw / r; sy = (b.img.naturalHeight - sh) / 2; }
          ctx.drawImage(b.img, sx, sy, sw, sh, M, cy, CW, b.imgH);
        } else {
          ctx.fillStyle = "#e5dac4"; ctx.fillRect(M, cy, CW, b.imgH);
          ctx.fillStyle = "#6c736c"; ctx.font = "400 20px " + SANS; ctx.textAlign = "center";
          ctx.fillText("图未取到", M + CW / 2, cy + b.imgH / 2 + 7);
          ctx.textAlign = "left";
        }
        cy += b.imgH + 12;
      }
      if (b.headLines.length) {
        ctx.fillStyle = "#171c19"; ctx.font = "600 30px " + SERIF;
        b.headLines.forEach(function (ln) { ctx.fillText(ln, M, cy + 26); cy += 46; });
        cy += 2;
      }
      if (b.bigLines.length) {
        ctx.fillStyle = "#171c19"; ctx.font = "500 36px " + SERIF;
        b.bigLines.forEach(function (ln) { ctx.fillText(ln, M, cy + 30); cy += 56; });
      }
      if (b.textLines.length) {
        ctx.fillStyle = "#171c19"; ctx.font = "500 25px " + SERIF;
        b.textLines.forEach(function (ln) { ctx.fillText(ln, M, cy + 24); cy += 40; });
      }
      if (b.subLines.length) {
        ctx.fillStyle = "#6c736c"; ctx.font = "400 21px " + SANS;
        b.subLines.forEach(function (ln) { ctx.fillText(ln, M, cy + 20); cy += 32; });
      }
      if (b.capLines.length) {
        ctx.fillStyle = "#3b423c"; ctx.font = "400 20px " + SANS;
        b.capLines.forEach(function (ln) { ctx.fillText(ln, M, cy + 18); cy += 30; });
      }
      ctx.strokeStyle = "rgba(23,28,25,.16)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(M + 48, y + b.h - 10); ctx.lineTo(W - M, y + b.h - 10); ctx.stroke();
      y += b.h;
    });

    /* 报脚 */
    ctx.strokeStyle = "rgba(23,28,25,.3)"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(M, H - FOOT + 22); ctx.lineTo(W - M, H - FOOT + 22); ctx.stroke();
    ctx.fillStyle = "#6c736c"; ctx.font = "400 18px " + SANS;
    ctx.fillText("daily-mashup.liu233jh.workers.dev", M, H - 40);
    ctx.textAlign = "right";
    ctx.fillText("九格 · 每日一期 · 存图即分享", W - M, H - 40);
    ctx.textAlign = "left";

    cv.toBlob(function (blob) {
      if (!blob) { alert("存图没成功：画布导出为空"); return; }
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "星日报_第" + ISSUE.no + "期_" + ISSUE.iso.replace(/\./g, "-") + ".png";
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); if (a.parentNode) a.parentNode.removeChild(a); }, 5000);
    }, "image/png");
  }).catch(function (e) {
    alert("存图没成功：" + ((e && e.message) || "未知原因"));
  }).then(function () {
    state.busy = false; btn.disabled = false; btn.textContent = label;
  });
}
