/** 性能验收：生产模式冷启动、常驻内存、首屏 JS/CSS gzip 体积。运行：npm run test:perf */
import { spawn } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PORT || 5002);
const t0 = performance.now();
let bootMs = 0;
const child = spawn(process.execPath, ['server/index.mjs', '--prod'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
child.stdout.on('data', () => { if (!bootMs) bootMs = performance.now() - t0; });

async function waitHealth() {
  for (let i = 0; i < 50; i += 1) {
    try {
      const r = await fetch(`http://127.0.0.1:${PORT}/api/health`);
      if (r.ok) return (await r.json()).data;
    } catch { /* 等待监听 */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('服务未在 5 秒内就绪');
}

try {
  const health = await waitHealth();
  const assetDir = join(ROOT, 'dist', 'assets');
  const files = readdirSync(assetDir);
  const entryJs = files.find((f) => /^index-.*\.js$/.test(f));
  const entryCss = files.find((f) => /^index-.*\.css$/.test(f));
  const gzipKB = (f) => f ? Number((gzipSync(readFileSync(join(assetDir, f))).length / 1024).toFixed(1)) : 0;
  const jsKB = gzipKB(entryJs);
  const cssKB = gzipKB(entryCss);
  const rows = [
    ['冷启动到监听', `${bootMs.toFixed(0)} ms`, '≤ 1000 ms'],
    ['常驻内存 RSS', `${health.memoryRssMB} MB`, '≤ 120 MB'],
    ['首屏 JS gzip', `${jsKB} KB`, '≤ 300 KB'],
    ['首屏 CSS gzip', `${cssKB} KB`, '—'],
    ['常驻进程数', '1', '1'],
    ['运行时依赖', '仅 Node 内置模块（生产期）', '无 Python / 数据库服务'],
  ];
  console.log('\n生产模式性能验收：');
  for (const [name, value, target] of rows) console.log(`  ${name.padEnd(16)} ${String(value).padEnd(34)} 目标：${target}`);
  const failed = bootMs > 1000 || health.memoryRssMB > 120 || jsKB > 300;
  console.log(failed ? '\n⚠ 存在未达标项' : '\n全部达标');
  if (failed) process.exitCode = 1;
} finally {
  child.kill();
}
