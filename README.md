# 报销图片转 PDF

用桌面或手机浏览器打开 [报销图片转PDF.html](报销图片转PDF.html)，即可把两张记录图和一张发票图合成两页 A4 PDF。图片在浏览器本地处理，支持离线使用。

## 使用方法

1. 选择三张图片。桌面端也可以把文件拖入「拖入图片」区域。
2. 在列表里点「设为发票」。用上下箭头调整两条记录的顺序。
3. 选择版面并生成 PDF。第 2 页始终单独放置发票。

   | 版面 | 第 1 页 |
   | --- | --- |
   | For PC | 两条记录按顺序上下叠放，整组垂直居中 |
   | For Mobile | 两条记录等高并排，从页顶开始排版 |

4. 可修改 PDF 文件名。生成后可以预览、保存，或在支持文件分享的浏览器里分享。

如果图片无法解码，页面会指出需要替换的文件。可以先转为 JPG 或 PNG 后再导入。调整布局、顺序或发票标记后，需要重新生成。

## 维护

- `template.html` 包含界面、导入、解码和预览。
- `pdfbuilder.js` 计算页面布局并把 JPEG 嵌入 PDF。
- `报销图片转PDF.html` 是生成的单文件交付版。日常使用只需要这一个文件。

构建和自测只需要 Node.js，测试图片由几何图形合成。

```sh
node build.js
node build.js --check
node test/check_syntax.js "报销图片转PDF.html"
node test/reimbursement_layout_test.js
node test/test.js
node test/grid_test.js
node test/tiled_layout_test.js
```
