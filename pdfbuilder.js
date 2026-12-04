/*
 * pdfbuilder.js — 极简 PDF 生成器（纯 JS，零依赖）
 *
 * 按排版计划把 JPEG 图片嵌入多页 A4 PDF。
 *
 * 只需要浏览器/Node 都支持的 Uint8Array 与基础运算，不含任何外部库。
 *
 * 对外暴露：PDFGen.buildPdf(images, opts) -> Uint8Array（完整的 PDF 字节）
 *   images: 数组，元素形如 { width, height, jpeg: Uint8Array }
 *     - width/height: 图片像素宽高（请用“已按方向纠正”后的尺寸）
 *     - jpeg: JPEG 解码后的原始字节（例如 canvas.toBlob('image/jpeg')）
 *   opts: 可选 { producer: 生成者名称(默认 "minimal-jpeg-to-pdf"), creationDate: 可选 Date }
 *
 * buildPdfPages(pages, opts) 接收页面数组。每页是 { image, x, y, dw, dh } 的数组，
 * 坐标和绘制尺寸使用 PDF 点，原点在页面左下角。
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.PDFGen = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PAGE_W = 595.2756; // A4 宽（点）
  var PAGE_H = 841.8898; // A4 高（点）
  var MARGIN = 36;       // 四周留白（点），约 0.5 英寸

  // 把 ASCII 字符串转成字节流（PDF 对象正文全是 ASCII）
  function ascii(s) {
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  }

  // 数字保留小数点后 3 位
  function fmt(n) {
    var r = Math.round(n * 1000) / 1000;
    return String(r);
  }

  // 解析 JPEG 头：宽、高、颜色分量数
  // 返回 { width, height, components }；解析失败返回 null
  function jpegInfo(u8) {
    var n = u8.length;
    if (n < 4 || u8[0] !== 0xff || u8[1] !== 0xd8) return null; // 不是 JPEG
    var i = 2;
    while (i < n - 1) {
      if (u8[i] !== 0xff) { i++; continue; }
      var marker = u8[i + 1];
      if (marker === 0xff) { i++; continue; }
      if (marker === 0xd8 || marker === 0x01) { i += 2; continue; }  // SOI / TEM
      if (marker === 0xd9) break;                                    // EOI
      if (i + 3 >= n) break;
      var len = (u8[i + 2] << 8) | u8[i + 3];
      // SOF0~SOF15（排除 DHT/C4、JPG/C8、DAC/CC）
      var isSOF = marker >= 0xc0 && marker <= 0xcf &&
                  marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isSOF && len >= 8) {
        var height = (u8[i + 5] << 8) | u8[i + 6];
        var width  = (u8[i + 7] << 8) | u8[i + 8];
        var comp   = u8[i + 9];
        return { width: width, height: height, components: comp };
      }
      i += 2 + Math.max(len, 2);
    }
    return null;
  }

  // 由颜色分量数得出 PDF 色彩空间
  function colorSpace(components) {
    if (components === 1) return '/DeviceGray';
    if (components === 4) return '/DeviceCMYK';
    return '/DeviceRGB';
  }

  // 计算图片在当前页面上的绘制布局
  // 注意：PDF 图像 XObject 是 1×1 用户空间单位，cm 的第 1、4 个元素必须是
  // 最终的“绘制宽/高（单位：点）”，而不是缩放系数——否则图像会被画成亚像素微粒。
  function layoutFor(width, height) {
    var availW = PAGE_W - 2 * MARGIN;
    var availH = PAGE_H - 2 * MARGIN;
    var s = Math.min(availW / width, availH / height);
    var dw = width * s;
    var dh = height * s;
    var tx = (PAGE_W - dw) / 2;
    var ty = (PAGE_H - dh) / 2;
    return { s: s, dw: dw, dh: dh, tx: tx, ty: ty };
  }

  // PDF 日期格式：D:YYYYMMDDHHmmss
  function pdfDate(d) {
    var p = function (n) { return n < 10 ? '0' + n : String(n); };
    return 'D:' + d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) +
           p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  function singleImagePage(image) {
    var layout = layoutFor(image.width, image.height);
    return [{ image: image, x: layout.tx, y: layout.ty, dw: layout.dw, dh: layout.dh }];
  }

  function buildPdf(images, opts) {
    if (!images || images.length === 0) {
      throw new Error('没有可嵌入的图片（images 为空）');
    }
    return buildPdfPages(images.map(singleImagePage), opts);
  }

  // 排版数据由 PDF 写入器和网页预览共用。
  function reimbursementPages(records, invoice, mode) {
    if (records.length !== 2 || !invoice || (mode !== 'pc' && mode !== 'mobile')) {
      throw new Error('请选择两张记录、一张发票和一种排版模式');
    }
    var margin = 24;
    var gap = 12;
    var contentW = PAGE_W - 2 * margin;
    var contentH = PAGE_H - 2 * margin;
    var placements;
    if (mode === 'pc') {
      placements = computeTileLayouts(records, 1, margin, gap, gap);
      placements.forEach(function (placement) {
        placement.x = (PAGE_W - placement.dw) / 2;
      });
    } else {
      var ratios = records.map(function (image) { return image.width / image.height; });
      var height = Math.min(contentH, (contentW - gap) / (ratios[0] + ratios[1]));
      var x = (PAGE_W - (ratios[0] + ratios[1]) * height - gap) / 2;
      placements = ratios.map(function (ratio, id) {
        var width = ratio * height;
        var placement = { id: id, x: x, y: PAGE_H - margin - height, dw: width, dh: height };
        x += width + gap;
        return placement;
      });
    }
    return [placeImages(records, placements), singleImagePage(invoice)];
  }

  function placeImages(images, placements) {
    return placements.map(function (placement) {
      return {
        image: images[placement.id],
        x: placement.x, y: placement.y, dw: placement.dw, dh: placement.dh
      };
    });
  }

  function buildPdfPages(pages, opts) {
    if (!pages || pages.length === 0) {
      throw new Error('没有可生成的 PDF 页面');
    }
    opts = opts || {};
    var producer = opts.producer || 'minimal-jpeg-to-pdf';
    var creationDate = opts.creationDate || new Date();
    var chunks = [];
    var offsets = {};
    var totalBytes = 0;

    function push(u8) {
      chunks.push(u8);
      totalBytes += u8.length;
    }
    function pushStr(s) { push(ascii(s)); }
    function beginObject(num) {
      offsets[num] = totalBytes;
      pushStr(num + ' 0 obj\n');
    }

    push(new Uint8Array([
      0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a,
      0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a
    ]));

    // 每页依次分配页对象、图像对象和内容流对象。
    var nextObject = 4;
    var pageNumbers = pages.map(function (placements) {
      var pageNum = nextObject;
      nextObject += placements.length + 2;
      return pageNum;
    });
    var total = nextObject - 1;
    var kids = pageNumbers.map(function (num) { return num + ' 0 R'; });

    beginObject(1);
    pushStr('<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

    beginObject(3);
    pushStr('<< /Producer (' + producer + ') /CreationDate (' + pdfDate(creationDate) + ') >>\nendobj\n');

    beginObject(2);
    pushStr('<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' +
            pages.length + ' >>\nendobj\n');

    pages.forEach(function (placements, pageIndex) {
      var pageNum = pageNumbers[pageIndex];
      var contentNum = pageNum + placements.length + 1;
      var resources = '';
      var content = '';
      placements.forEach(function (placement, i) {
        resources += '/Im' + i + ' ' + (pageNum + i + 1) + ' 0 R ';
        content += 'q\n' + fmt(placement.dw) + ' 0 0 ' + fmt(placement.dh) + ' ' +
                   fmt(placement.x) + ' ' + fmt(placement.y) + ' cm\n/Im' + i + ' Do\nQ\n';
      });

      beginObject(pageNum);
      pushStr('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
              fmt(PAGE_W) + ' ' + fmt(PAGE_H) + '] /CropBox [0 0 ' +
              fmt(PAGE_W) + ' ' + fmt(PAGE_H) + '] /Resources << /XObject << ' +
              resources + '>> /ProcSet [/PDF /Text /ImageB /ImageC /ImageI] >> /Contents ' +
              contentNum + ' 0 R >>\nendobj\n');

      placements.forEach(function (placement, i) {
        var image = placement.image;
        var info = jpegInfo(image.jpeg) || { width: image.width, height: image.height, components: 3 };
        beginObject(pageNum + i + 1);
        pushStr('<< /Type /XObject /Subtype /Image /Width ' + info.width +
                ' /Height ' + info.height + ' /ColorSpace ' + colorSpace(info.components) +
                ' /BitsPerComponent 8 /Filter /DCTDecode /Length ' + image.jpeg.length + ' >>\nstream\n');
        push(image.jpeg);
        pushStr('\nendstream\nendobj\n');
      });

      var contentBytes = ascii(content);
      beginObject(contentNum);
      pushStr('<< /Length ' + contentBytes.length + ' >>\nstream\n');
      push(contentBytes);
      pushStr('\nendstream\nendobj\n');
    });

    // 6) 交叉引用表 + 尾部
    var xrefOffset = totalBytes;
    pushStr('xref\n0 ' + (total + 1) + '\n');
    pushStr('0000000000 65535 f \n');
    for (var o = 1; o <= total; o++) {
      var s = String(offsets[o]);
      while (s.length < 10) s = '0' + s;
      pushStr(s + ' 00000 n \n');
    }
    pushStr('trailer\n<< /Size ' + (total + 1) + ' /Root 1 0 R /Info 3 0 R >>\n');
    pushStr('startxref\n' + xrefOffset + '\n%%EOF\n');

    // 合并所有段
    var out = new Uint8Array(totalBytes);
    var pos = 0;
    for (var c = 0; c < chunks.length; c++) {
      out.set(chunks[c], pos);
      pos += chunks[c].length;
    }
    return out;
  }

  // =====================================================================
  // buildPdfTiled(images, opts) —— 把多张图拼到【单个 A4 页】的网格里
  //   opts = {
  //     cols:   每行几张（默认 2）
  //     margin: 页面四周边距（点，默认 24）
  //     gap:    单元格间隙（点，默认 12）
  //     producer / creationDate: 同 buildPdf
  //   }
  // 每张图按宽高比“适当伸缩”填充各自单元格（小图会放大到能填满），
  // 保持宽高比、不变形；最后一行未放满时该行整体居中。
  // =====================================================================
  // 行式排版 + 按宽高比分组：
  // 先把朝向相近的图分到同一行（例如“两竖”同行、“一横”单独整行），
  // 行内各图等高、按宽高比定宽，尽量占满整行宽（单张时占满整页宽），
  // 再整体缩放/垂直居中让多行尽量占满 A4。-> 图片更大、更省空间
  function computeTileLayouts(images, cols, margin, gapX, gapY) {
    var n = images.length;
    var i, r, j, id;
    var idx = [];
    for (i = 0; i < n; i++) idx.push(i);
    if (cols > 1) {
      // 按宽高比排序，让朝向相近的图尽量同一行（单列时保持原顺序）
      idx.sort(function (a, b) {
        return (images[a].width / images[a].height) -
               (images[b].width / images[b].height);
      });
    }
    var rows = Math.ceil(n / cols);
    var rowIdx = new Array(rows);
    for (r = 0; r < rows; r++) {
      var slice = idx.slice(r * cols, (r + 1) * cols);
      slice.sort(function (a, b) { return a - b; }); // 行内保持原顺序
      rowIdx[r] = slice;
    }

    var contentW = PAGE_W - 2 * margin;
    var contentH = PAGE_H - 2 * margin;
    var rowH = new Array(rows);
    var totalH = (rows - 1) * gapY;
    for (r = 0; r < rows; r++) {
      var row = rowIdx[r];
      var sumA = 0;
      for (j = 0; j < row.length; j++) {
        sumA += images[row[j]].width / images[row[j]].height;
      }
      rowH[r] = (contentW - (row.length - 1) * gapX) / sumA;
      totalH += rowH[r];
    }

    // 垂直方向：超了就整体缩小到能放下；否则保持占满宽，版块整体垂直居中
    var scale = Math.min(1, contentH / totalH);
    var usedH = totalH * scale;
    var startTop = margin + (contentH - usedH) / 2; // 版块顶距页面顶（显示坐标）
    var effGapX = gapX * scale;
    var effGapY = gapY * scale;

    var out = [];
    var yCum = 0; // 自顶向下的累计偏移
    for (r = 0; r < rows; r++) {
      var rowi = rowIdx[r];
      var hgt = rowH[r] * scale;
      var topPdf = PAGE_H - (startTop + yCum); // 本行顶部（PDF 底部坐标系）
      var x = margin;
      for (j = 0; j < rowi.length; j++) {
        id = rowi[j];
        var dw = (images[id].width / images[id].height) * hgt;
        out.push({ id: id, dw: dw, dh: hgt, x: x, y: topPdf - hgt });
        x += dw + effGapX;
      }
      yCum += hgt + effGapY;
    }
    return out;
  }

  // 等大网格排版：固定列数、行数随图片数量自动；每张图等比缩放“塞进”单元格（居中、保持比例）
  function computeGridLayouts(images, cols, margin, gapX, gapY) {
    var n = images.length;
    var rows = Math.ceil(n / cols);
    var contentW = PAGE_W - 2 * margin;
    var contentH = PAGE_H - 2 * margin;
    var cellW = (contentW - (cols - 1) * gapX) / cols;
    var cellH = (contentH - (rows - 1) * gapY) / rows;
    var out = [];
    for (var i = 0; i < n; i++) {
      var r = Math.floor(i / cols);
      var c = i % cols;
      var w = images[i].width;
      var h = images[i].height;
      var s = Math.min(cellW / w, cellH / h);
      var dw = w * s;
      var dh = h * s;
      var x = margin + c * (cellW + gapX) + (cellW - dw) / 2;
      var yTop = margin + (rows - 1 - r) * (cellH + gapY);
      var y = yTop + (cellH - dh) / 2;
      out.push({ id: i, dw: dw, dh: dh, x: x, y: y });
    }
    return out;
  }

  function buildPdfTiled(images, opts) {
    opts = opts || {};
    var cols = opts.cols || 2;
    var margin = opts.margin != null ? opts.margin : 24;
    var gap = opts.gap != null ? opts.gap : 12;
    if (!images || images.length === 0) {
      throw new Error('没有可拼的图片（images 为空）');
    }
    var layouts = (opts.mode === 'grid')
      ? computeGridLayouts(images, cols, margin, gap, gap)
      : computeTileLayouts(images, cols, margin, gap, gap);
    return buildPdfPages([placeImages(images, layouts)], opts);
  }

  return {
    PAGE_W: PAGE_W, PAGE_H: PAGE_H,
    reimbursementPages: reimbursementPages, buildPdfPages: buildPdfPages,
    buildPdf: buildPdf, buildPdfTiled: buildPdfTiled,
    computeTileLayouts: computeTileLayouts, computeGridLayouts: computeGridLayouts,
    jpegInfo: jpegInfo, layoutFor: layoutFor
  };
});
