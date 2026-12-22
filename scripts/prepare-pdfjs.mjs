import { cp, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// 只发布浏览器端需要的资源。模块和 worker 必须来自同一版本。
const require = createRequire(import.meta.url);
const root = dirname(require.resolve('pdfjs-dist/package.json'));
const { version } = require('pdfjs-dist/package.json');
const target = fileURLToPath(new URL(`../public/pdfjs/${version}/`, import.meta.url));
await mkdir(target, { recursive: true });
await Promise.all([
  ...['pdf.min.mjs', 'pdf.worker.min.mjs'].map((name) =>
    cp(join(root, 'legacy', 'build', name), join(target, name))),
  ...['LICENSE', 'cmaps', 'standard_fonts', 'wasm'].map((name) =>
    cp(join(root, name), join(target, name), { recursive: true })),
]);
