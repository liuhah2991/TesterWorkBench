/**
 * 文档导出 PDF：把前端准备好的打印版 HTML 交给本机 Chrome/Edge 的无头打印引擎，
 * 输出矢量 PDF（中文、表格、代码均可选中）。不引入额外 npm 依赖。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const MAX_HTML = 8 * 1024 * 1024;
const TIMEOUT_MS = 20000;

/** 常见安装位置；也可用 CHROME_PATH 环境变量指定。 */
function findBrowser() {
  const env = process.env.CHROME_PATH;
  if (env && existsSync(env)) return env;
  const candidates = process.platform === 'win32'
    ? [
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    ]
    : process.platform === 'darwin'
      ? [
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
        '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
        '/Applications/Chromium.app/Contents/MacOS/Chromium',
      ]
      : [
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/microsoft-edge',
        '/snap/bin/chromium',
      ];
  return candidates.find((p) => p && existsSync(p)) || '';
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_HTML) {
        reject(Object.assign(new Error('导出内容超过 8MB 限制'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(Object.assign(new Error('请求体不是合法 JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

/** 基础清洗：避免导出页执行脚本或读取本地文件。前端已清洗，这里做纵深防御。 */
function sanitize(html) {
  return String(html)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
    .replace(/<(iframe|object|embed|link|base|form)\b[^>]*>/gi, '')
    .replace(/<meta\b(?![^>]*charset=)[^>]*>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*(javascript|vbscript|file):[^"']*("|')/gi, '');
}

function runBrowser(browser, args, timeoutMs = TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const child = spawn(browser, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let stderr = '';
    let done = false;
    const timer = setTimeout(() => {
      if (done) return;
      done = true;
      try { child.kill(); } catch { /* 忽略 */ }
      reject(new Error('生成 PDF 超时，请稍后重试'));
    }, timeoutMs);
    child.stderr?.on('data', (d) => { stderr += String(d); if (stderr.length > 4000) stderr = stderr.slice(-4000); });
    child.on('error', (err) => {
      if (done) return;
      done = true; clearTimeout(timer); reject(err);
    });
    child.on('close', (code) => {
      if (done) return;
      done = true; clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`浏览器打印失败（退出码 ${code}）${stderr ? `：${stderr.trim().slice(-300)}` : ''}`));
    });
  });
}

function asciiName(name) {
  const clean = String(name).replace(/[\\/:*?"<>|\r\n]/g, '_').trim().slice(0, 80);
  const ascii = clean.replace(/[^\x20-\x7E]/g, '').replace(/_+/g, '_').replace(/^_|_$/g, '');
  return `${ascii || 'document'}.pdf`;
}

export async function handlePdfExport(req, res) {
  let dir = '';
  try {
    if (req.method !== 'POST') {
      res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: '仅支持 POST' }));
      return;
    }
    const body = await readBody(req);
    const title = String(body.title || '未命名文档').trim() || '未命名文档';
    const html = sanitize(body.html || '');
    if (!html.trim()) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: '没有可导出的内容' }));
      return;
    }
    const browser = findBrowser();
    if (!browser) {
      res.writeHead(501, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: '未找到 Chrome 或 Edge，无法生成 PDF。可设置 CHROME_PATH 环境变量后重启服务。' }));
      return;
    }

    dir = await mkdtemp(join(tmpdir(), 'wb-pdf-'));
    const htmlPath = join(dir, 'document.html');
    const pdfPath = join(dir, 'document.pdf');
    const profileDir = join(dir, 'profile');
    await writeFile(htmlPath, html, 'utf8');

    await runBrowser(browser, [
      '--headless=new',
      '--disable-gpu',
      '--disable-extensions',
      '--no-first-run',
      '--no-default-browser-check',
      '--no-pdf-header-footer',
      '--run-all-compositor-stages-before-draw',
      '--virtual-time-budget=4000',
      `--user-data-dir=${profileDir}`,
      `--print-to-pdf=${pdfPath}`,
      pathToFileURL(htmlPath).href,
    ]);

    if (!existsSync(pdfPath)) throw new Error('浏览器没有生成 PDF 文件');
    const pdf = await readFile(pdfPath);
    if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('生成的文件不是有效 PDF');

    const encoded = encodeURIComponent(`${title}.pdf`).replace(/'/g, '%27');
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Length': pdf.length,
      'Content-Disposition': `attachment; filename="${asciiName(title)}"; filename*=UTF-8''${encoded}`,
      'Cache-Control': 'no-store',
    });
    res.end(pdf);
  } catch (err) {
    if (!res.headersSent) {
      res.writeHead(err?.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: err?.message || 'PDF 导出失败' }));
    } else {
      res.end();
    }
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
