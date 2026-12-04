/* node 端到端测试：用 pdfbuilder.js 生成 PDF 并做结构校验 */
'use strict';
const fs = require('fs');
const path = require('path');
const PDFGen = require(path.join(__dirname, '..', 'pdfbuilder.js'));

const files = ['A_landscape.jpg', 'B_portrait.jpg', 'C_square.jpg', 'D_gray.jpg'];
const images = [];
for (const f of files) {
  const jpeg = new Uint8Array(fs.readFileSync(path.join(__dirname, f)));
  const info = PDFGen.jpegInfo(jpeg);
  if (!info) throw new Error('jpegInfo 解析失败: ' + f);
  images.push({ width: info.width, height: info.height, jpeg });
  console.log(f, JSON.stringify(info));
}
if (images.length !== 4) throw new Error('测试图加载数量不符');

const t0 = Date.now();
const pdf = PDFGen.buildPdf(images);
const ms = Date.now() - t0;
console.log('生成耗时 ' + ms + 'ms，PDF 大小 ' + pdf.length + ' 字节');

let pass = 0, fail = 0;
const check = (name, cond) => { if (cond) { pass++; console.log('[PASS] ' + name); } else { fail++; console.log('[FAIL] ' + name); } };

// 1) 文件头
check('文件头 %PDF-1.4', pdf[0] === 0x25 && pdf[1] === 0x50 && pdf[2] === 0x44 && pdf[3] === 0x46 && pdf[4] === 0x2d);
// 2) 尾部 EOF
const s = Buffer.from(pdf).toString('latin1');
check('%EOF 结尾', s.trimEnd().endsWith('%%EOF'));
// 3) 页数
const countMatch = s.match(/\/Type \/Pages[\s\S]*?\/Count (\d+)/);
check('Pages Count = 4', countMatch && parseInt(countMatch[1], 10) === 4);
// 4) xref 起点
const xs = s.lastIndexOf('startxref');
const xrefOff = parseInt(s.substring(xs + 'startxref'.length).trim().split('\n')[0], 10);
check('startxref 数字正确', xrefOff === s.indexOf('xref'));
check('xref 段落存在', s.substring(xrefOff, xrefOff + 4) === 'xref');
// 5) 每个对象偏移都能回溯到 "N 0 obj"
const lines = s.slice(xrefOff).split('\n');
let objOk = 0, totalObj;
const trailerIdx = lines.findIndex(l => l.includes('trailer'));
const nLines = lines.slice(2, trailerIdx);
totalObj = parseInt(lines[1].split(' ')[1], 10);
for (let j = 0; j < nLines.length; j++) {
  const ln = nLines[j].trim();
  if (!/^\d{10} \d{5} [nf]/.test(ln)) { if (/^0 \d+$/.test(ln)) { continue; } }
  const off = parseInt(ln.substring(0, 10), 10);
  const num = j;  // nLines[0] 是对象 0（free），nLines[k] 是对象 k
  if (num === 0) { objOk++; continue; }
  const expect = num + ' 0 obj';
  const seg = s.substring(off, off + expect.length + 1).replace(/\r/g, '');
  if (seg.startsWith(expect)) objOk++;
}
check('交叉引用表可回溯（' + objOk + '/' + nLines.length + '）', objOk === nLines.length && nLines.length === totalObj);
// 6) 页对象与图像对象检查：每页应有 /MediaBox A4 与 /Im0
const A4m = s.match(/\/MediaBox \[0 0 595\.2\d+ 841\.8\d+\]/g);
check('4 个 A4 MediaBox', A4m && A4m.length === 4);
const im0c = s.match(/\/Im0 \d+ 0 R/g);
check('4 处 /Im0 引用', im0c && im0c.length === 4);
// 7) DCT / DeviceRGB / DeviceGray 存在
check('DCTDecode x4', (s.match(/\/Filter \/DCTDecode/g) || []).length === 4);
check('DeviceRGB 存在', s.includes('/DeviceRGB'));
check('DeviceGray 存在（灰度页）', s.includes('/DeviceGray'));
// 8) 每个流对象的 /Length 与实际字节数一致（含图像流尾部 EOL 不计入）
const streamRe = /\/Length (\d+) >>\nstream\n/g;
let m2, streamLenOk = 0, streamTotal = 0;
while ((m2 = streamRe.exec(s)) !== null) {
  const len = parseInt(m2[1], 10);
  const dataStart = s.indexOf('stream\n', m2.index) + 'stream\n'.length;
  const streamEnd = s.indexOf('endstream', dataStart);
  let realLen = streamEnd - dataStart;
  if (realLen > 0 && s.charCodeAt(streamEnd - 1) === 10) realLen -= 1; // 尾部 EOL 是分隔符，不算数据
  streamTotal++;
  if (realLen === len) streamLenOk++;
}
check('流长度精确（' + streamLenOk + '/' + streamTotal + '）', streamLenOk === streamTotal);

console.log('\n结果: PASS=' + pass + ', FAIL=' + fail);
process.exit(fail > 0 ? 1 : 0);
