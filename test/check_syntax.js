/* 提取 HTML 内 <script> 并做语法编译检查 */
'use strict';
const fs = require('fs');
const html = fs.readFileSync(process.argv[2], 'utf8');
const re = /<script>([\s\S]*?)<\/script>/g;
let m, n = 0, ok = true, total = 0;
while ((m = re.exec(html)) !== null) {
  n++;
  total += m[1].length;
  try {
    new Function(m[1]);
    console.log('[OK] 第' + n + '个<script> 语法通过, 长度=' + m[1].length);
  } catch (e) {
    ok = false;
    console.log('[FAIL] 第' + n + '个<script>: ' + e.message);
  }
}
console.log('script块数量=' + n + ', 总长度=' + total);
process.exit(ok ? 0 : 1);
