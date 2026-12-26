/* 零依赖 PDF 导出：每页是一张 JPEG（DCTDecode）。页面先画到 canvas 再导出，所以中文字体不用嵌入。 */
(function () {
  "use strict";
  function u8(str) { return new TextEncoder().encode(str); }
  function fromCanvases(canvases, title) {
    var objs = []; // 1-based
    var pageIds = [], imgIds = [];
    canvases.forEach(function () { pageIds.push(objs.length + 1 + pageIds.length * 3); });
    // 预分配编号：每页 3 个对象（page, content, image）
    var n = canvases.length;
    for (var i = 0; i < n; i++) { pageIds[i] = 3 + i * 3; }
    for (i = 0; i < n; i++) { imgIds[i] = pageIds[i] + 2; }
    var kids = pageIds.map(function (id) { return id + " 0 R"; }).join(" ");
    var body = [];
    body.push(u8("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n"));
    var offsets = [];
    function push(id, bytes) { offsets[id] = body.reduce(function (a, b) { return a + b.length; }, 0); body.push(bytes); }
    function obj(id, inner) { return u8(id + " 0 obj\n" + inner + "\nendobj\n"); }
    // 1 catalog
    push(1, obj(1, "<< /Type /Catalog /Pages 2 0 R >>"));
    // 2 pages
    push(2, obj(2, "<< /Type /Pages /Kids [" + kids + "] /Count " + n + " >>"));
    canvases.forEach(function (cv, i) {
      var w = cv.width, h = cv.height;
      var jpg = cv.toDataURL("image/jpeg", 0.9);
      var bin = atob(jpg.split(",")[1]); var arr = new Uint8Array(bin.length); for (var k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
      var pid = pageIds[i];
      // page
      push(pid, obj(pid, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + w + " " + h + "] /Resources << /XObject << /Im" + i + " " + imgIds[i] + " 0 R >> >> /Contents " + (pid + 1) + " 0 R >>"));
      // content
      var cs = "q " + w + " 0 0 " + h + " 0 0 cm /Im" + i + " Do Q";
      push(pid + 1, obj(pid + 1, "<< /Length " + cs.length + " >>\nstream\n" + cs + "\nendstream"));
      // image
      var head = "<< /Type /XObject /Subtype /Image /Width " + w + " /Height " + h + " /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " + arr.length + " >>\nstream\n";
      var tail = "\nendstream";
      var hb = u8(head), tb = u8(tail);
      var all = new Uint8Array(hb.length + arr.length + tb.length); all.set(hb, 0); all.set(arr, hb.length); all.set(tb, hb.length + arr.length);
      push(imgIds[i], obj(imgIds[i], "__BIN__").slice(0, 0)); // 占位，下面直接推二进制
      body.pop(); offsets[imgIds[i]] = body.reduce(function (a, b) { return a + b.length; }, 0);
      body.push(u8(imgIds[i] + " 0 obj\n")); body.push(all); body.push(u8("\nendobj\n"));
    });
    var xref = body.reduce(function (a, b) { return a + b.length; }, 0);
    var count = 3 + n * 3;
    var x = "xref\n0 " + (count) + "\n0000000000 65535 f \n";
    for (var id = 1; id < count; id++) x += String(offsets[id] || 0).padStart(10, "0") + " 00000 n \n";
    x += "trailer\n<< /Size " + count + " /Root 1 0 R /Info << /Title (" + (title || "").replace(/[()\\]/g, " ") + ") >> >>\nstartxref\n" + xref + "\n%%EOF";
    body.push(u8(x));
    return new Blob(body, { type: "application/pdf" });
  }
  window.pdfLite = { fromCanvases: fromCanvases };
})();
