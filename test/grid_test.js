/* 等大网格布局 computeGridLayouts 不变量单测 */
'use strict';
const path = require('path');
const PDFGen = require(path.join(__dirname, '..', 'pdfbuilder.js'));
let pass = 0, fail = 0;
function check(n, c, e) { console.log((c ? '[PASS] ' : '[FAIL] ') + n + (e ? '  ' + e : '')); c ? pass++ : fail++; }

function runGrid(specs, cols, label) {
  const arr = specs.map(([w, h]) => ({ width: w, height: h }));
  const lay = PDFGen.computeGridLayouts(arr, cols, 24, 12, 12);
  let inb = true, over = false, ar = true;
  for (let a = 0; a < lay.length; a++) {
    const L = lay[a];
    if (L.x < 24 - 0.01 || L.x + L.dw > 595.2756 - 24 + 0.01 || L.y < 24 - 0.01 || L.y + L.dh > 841.8898 - 24 + 0.01) inb = false;
    if (L.dw <= 0 || L.dh <= 0) inb = false;
    if (Math.abs((L.dw / L.dh) - (arr[L.id].width / arr[L.id].height)) > 0.01) ar = false;
    for (let b = a + 1; b < lay.length; b++) {
      const B = lay[b];
      if (L.x < B.x + B.dw && L.x + L.dw > B.x && L.y < B.y + B.dh && L.y + L.dh > B.y) over = true;
    }
  }
  check(label + ': 不越界且尺寸>0', inb);
  check(label + ': 保持宽高比', ar);
  check(label + ': 两两不重叠', !over);
}

runGrid([[1200, 2000], [1500, 2500], [2200, 1100]], 2, '网格2列-3张');
runGrid([[800, 800], [800, 800], [800, 800], [800, 800], [800, 800]], 2, '网格2列-5张');
runGrid([[1000, 1000], [1200, 800], [900, 1400], [1100, 1100], [700, 500], [1500, 900], [800, 1000], [1300, 700], [900, 900]], 3, '网格3列-9张');
console.log('结果: PASS=' + pass + ', FAIL=' + fail);
process.exit(fail ? 1 : 0);
