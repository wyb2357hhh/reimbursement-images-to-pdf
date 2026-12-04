'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const PDFGen = require('../pdfbuilder.js');

const { PAGE_W, PAGE_H, reimbursementPages, buildPdfPages, jpegInfo } = PDFGen;

function closeTo(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 0.001, `${actual} differs from ${expected}`);
}

function checkPages(pages, records, invoice) {
  assert.deepEqual(pages.map(page => page.map(rect => rect.image)), [records, [invoice]]);
  for (const page of pages) {
    for (const { image, x, y, dw, dh } of page) {
      assert.ok(dw > 0 && dh > 0);
      assert.ok(x >= 0 && y >= 0 && x + dw <= PAGE_W && y + dh <= PAGE_H);
      closeTo(dw / dh, image.width / image.height);
    }
  }
  const [last] = pages[1];
  closeTo(last.x, (PAGE_W - last.dw) / 2);
  closeTo(last.y, (PAGE_H - last.dh) / 2);
}

const invoice = { width: 1191, height: 794 };
const pcRecords = [{ width: 1994, height: 156 }, { width: 2070, height: 276 }];
const pcPages = reimbursementPages(pcRecords, invoice, 'pc');
checkPages(pcPages, pcRecords, invoice);
const [top, bottom] = pcPages[0];
closeTo(top.x, 24);
closeTo(bottom.x, 24);
closeTo(top.dw, PAGE_W - 48);
closeTo(bottom.dw, PAGE_W - 48);
closeTo(top.y - bottom.y - bottom.dh, 12);
closeTo(PAGE_H - top.y - top.dh, bottom.y);

const mobileRecords = [{ width: 1196, height: 2600 }, { width: 1400, height: 2600 }];
const mobilePages = reimbursementPages(mobileRecords, invoice, 'mobile');
checkPages(mobilePages, mobileRecords, invoice);
const [left, right] = mobilePages[0];
closeTo(left.x, 24);
closeTo(right.x - left.x - left.dw, 12);
closeTo(right.x + right.dw, PAGE_W - 24);
closeTo(PAGE_H - left.y - left.dh, 24);
closeTo(left.y, right.y);
closeTo(left.dh, right.dh);

const narrow = [{ width: 1, height: 2600 }, { width: 2, height: 2600 }];
const narrowPages = reimbursementPages(narrow, invoice, 'mobile');
checkPages(narrowPages, narrow, invoice);
closeTo(narrowPages[0][0].dh, PAGE_H - 48);
closeTo(narrowPages[0][0].x, PAGE_W - narrowPages[0][1].x - narrowPages[0][1].dw);
assert.throws(() => reimbursementPages([pcRecords[0]], invoice, 'pc'));
assert.throws(() => reimbursementPages(pcRecords, undefined, 'mobile'));

const fixtures = ['A_landscape.jpg', 'B_portrait.jpg', 'C_square.jpg'].map(name => {
  const jpeg = fs.readFileSync(path.join(__dirname, name));
  return { ...jpegInfo(jpeg), jpeg };
});
for (const mode of ['pc', 'mobile']) {
  const pages = reimbursementPages(fixtures.slice(0, 2), fixtures[2], mode);
  const pdf = Buffer.from(buildPdfPages(pages)).toString('latin1');
  assert.match(pdf, /^%PDF-1\.4/);
  assert.match(pdf, /\/Kids \[4 0 R 8 0 R\] \/Count 2/);
  assert.match(pdf, /\/MediaBox \[0 0 595\.276 841\.89\]/);
  assert.equal(pdf.match(/\/Subtype \/Image/g).length, 3);
  const [, xref] = pdf.match(/startxref\n(\d+)\n%%EOF\n$/);
  const entries = pdf.slice(Number(xref)).split('\n');
  assert.equal(entries[0], 'xref');
  for (const [i, entry] of entries.slice(3, 13).entries()) {
    const offset = Number(entry.slice(0, 10));
    assert.ok(pdf.startsWith(`${i + 1} 0 obj\n`, offset));
  }
}
console.log('PASS PC and Mobile layout, narrow images, invoice page and PDF structure');
