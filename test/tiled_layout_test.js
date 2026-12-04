/* 行式+朝向分组 布局不变量单测（直接调用 computeTileLayouts） */
'use strict';
const path = require('path');
const PDFGen = require(path.join(__dirname, '..', 'pdfbuilder.js'));

const PAGE_W = 595.2756;
const PAGE_H = 841.8898;
const margin = 24, gapX = 12, gapY = 12;
const contentW = PAGE_W - 2 * margin;

let pass = 0, fail = 0;
function check(n, c, extra) {
  console.log((c ? '[PASS] ' : '[FAIL] ') + n + (extra ? '  ' + extra : ''));
  c ? pass++ : fail++;
}

function run(specs, label) {
  const imgs = specs.map(([w, h]) => ({ width: w, height: h }));
  const lay = PDFGen.computeTileLayouts(imgs, 2, margin, gapX, gapY);

  // 1) 不越界 + 尺寸>0
  let inb = true;
  for (const L of lay) {
    if (L.x < margin - 0.01 || L.x + L.dw > PAGE_W - margin + 0.01 ||
        L.y < margin - 0.01 || L.y + L.dh > PAGE_H - margin + 0.01) inb = false;
    if (L.dw <= 0 || L.dh <= 0) inb = false;
  }
  check(label + ': 不越界且尺寸>0', inb);

  // 2) 两两不重叠
  let over = false;
  for (let a = 0; a < lay.length; a++)
    for (let b = a + 1; b < lay.length; b++) {
      const A = lay[a], B = lay[b];
      if (A.x < B.x + B.dw && A.x + A.dw > B.x && A.y < B.y + B.dh && A.y + A.dh > B.y) over = true;
    }
  check(label + ': 两两不重叠', !over);

  // 3) 同一行内等高（同一 topPdf）
  const tops = {};
  for (const L of lay) {
    const k = Math.round(L.y + L.dh);
    (tops[k] = tops[k] || []).push(L);
  }
  let rowEq = true;
  for (const k in tops) {
    const row = tops[k];
    for (const L of row) if (Math.abs(L.dh - row[0].dh) > 0.01) rowEq = false;
  }
  check(label + ': 同一行内等高', rowEq);

  // 4) 若恰有一张横图 + 多张竖图：所有竖图同行、横图单独一行
  const portraitIds = [];
  for (let i = 0; i < imgs.length; i++) if (imgs[i].width < imgs[i].height) portraitIds.push(i);
  const portEntries = lay.filter(L => portraitIds.indexOf(L.id) >= 0);
  if (portraitIds.length >= 2 && imgs.length - portraitIds.length === 1) {
    const allSameRow = portEntries.every(L => Math.abs(L.dh - portEntries[0].dh) < 0.01);
    check(label + ': 多张竖图同一行', allSameRow);
    const hEntry = lay.find(L => portraitIds.indexOf(L.id) < 0);
    if (hEntry && portEntries[0]) {
      check(label + ': 横图单独一行(与竖图行高不同)', Math.abs(hEntry.dh - portEntries[0].dh) > 0.01);
    }
  }

  // 5) 面积利用率：图内容面积 > 版区一半
  let area = 0;
  for (const L of lay) area += L.dw * L.dh;
  const available = contentW * (PAGE_H - 2 * margin);
  check(label + ': 内容面积占比>55%', area / available > 0.55, (area / available * 100).toFixed(1) + '%');
}

// 用例（重点：两竖一横，且故意打乱顺序）
run([[1200, 2000], [1500, 2500], [2200, 1100]], '两竖一横-[竖,竖,横]');
run([[2200, 1100], [1200, 2000], [1500, 2500]], '两竖一横-[横,竖,竖]');
run([[1200, 2000], [2200, 1100], [1500, 2500]], '两竖一横-[竖,横,竖]');
run([[1000, 1500], [900, 1400], [1800, 900], [1600, 1000]], '两竖两横(4张)');
run([[900, 900], [900, 900], [900, 900]], '三张方形');
run([[800, 3000], [800, 2400]], '两张竖图');

console.log('结果: PASS=' + pass + ', FAIL=' + fail);
process.exit(fail ? 1 : 0);
