'use strict';

const fs = require('node:fs');
const path = require('node:path');

const template = fs.readFileSync(path.join(__dirname, 'template.html'), 'utf8');
const builder = fs.readFileSync(path.join(__dirname, 'pdfbuilder.js'), 'utf8');
const marker = '/*__PDFBUILDER_JS__*/';
const output = path.join(__dirname, '报销图片转PDF.html');

if (template.split(marker).length !== 2) {
  throw new Error('template.html 必须包含一个 PDF 生成器占位符');
}

const html = template.replace(marker, () => builder.trim());
if (process.argv.includes('--check')) {
  if (fs.readFileSync(output, 'utf8') !== html) {
    console.error('交付版需要重新构建，请运行 node build.js');
    process.exitCode = 1;
  } else {
    console.log('交付版与源码一致');
  }
} else {
  fs.writeFileSync(output, html, 'utf8');
  console.log('已生成报销图片转PDF.html');
}
