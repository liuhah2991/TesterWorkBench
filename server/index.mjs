/**
 * 单进程入口：开发期把 Vite 以 middlewareMode 挂到同一个 server，
 * 生产期静态托管 dist/；/api/* 由 routes.mjs 处理。
 * 支持 HTTPS：带证书时同时起 HTTPS 服务与 HTTP 301 跳转口。
 * 运行时零依赖（仅 Node 内置模块 + 开发期 Vite）。
 */
import http from 'node:http';
import https from 'node:https';
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join, normalize, sep, extname } from 'node:path';
import { ROOT } from './db.mjs';
import { handleApi, sendJson } from './routes.mjs';
import { handlePdfExport } from './pdf.mjs';
import { config, describeConfig } from './config.mjs';

const { isProd, host, https: tls } = config;
const distDir = join(ROOT, 'dist');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
};

let vite = null;

/** 基础安全响应头：API、静态资源、Vite 中间件产出的响应都带上 */
function applySecurityHeaders(res, secure) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (secure && tls.hstsMaxAge) res.setHeader('Strict-Transport-Security', `max-age=${tls.hstsMaxAge}`);
}

async function devIndex(req, res) {
  let html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  if (vite) html = await vite.transformIndexHtml(req.url || '/', html);
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
  res.end(html);
}

function serveStatic(req, res) {
  const indexFile = join(distDir, 'index.html');
  if (!existsSync(indexFile)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h2>尚未构建前端</h2><p>请先执行 <code>npm run build</code>，或使用 <code>npm run dev</code> 启动开发模式。</p>');
    return;
  }
  const pathname = decodeURIComponent(new URL(req.url || '/', 'http://localhost').pathname);
  let file = normalize(join(distDir, pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')));
  if (!file.startsWith(distDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = indexFile;
  const body = readFileSync(file);
  res.writeHead(200, {
    'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
    'Content-Length': body.length,
    'Cache-Control': file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  res.end(body);
}

function createHandler(secure) {
  return (req, res) => {
    applySecurityHeaders(res, secure);
    (async () => {
      const url = new URL(req.url || '/', `${secure ? 'https' : 'http'}://${req.headers.host || 'localhost'}`);
      if (url.pathname === '/api/export/pdf') {
        await handlePdfExport(req, res);
        return;
      }
      if (await handleApi(req, res, url)) return;
      if (!isProd && vite) {
        vite.middlewares(req, res, () => {
          devIndex(req, res).catch((err) => sendJson(res, 500, { success: false, error: err.message }));
        });
        return;
      }
      serveStatic(req, res);
    })().catch((err) => {
      if (!res.headersSent) sendJson(res, 500, { success: false, error: err.message });
      else res.end();
    });
  };
}

/** TLS 参数：优先 PFX，其次 cert/key；最低版本与安全套件都在这里收紧 */
function tlsOptions() {
  const options = {
    minVersion: tls.minVersion,
    honorCipherOrder: true,
  };
  if (tls.pfx && existsSync(tls.pfx)) {
    options.pfx = readFileSync(tls.pfx);
    if (tls.passphrase) options.passphrase = tls.passphrase;
  } else if (tls.cert && tls.key) {
    const certPath = tls.cert.startsWith('/') || /^[A-Za-z]:/.test(tls.cert) ? tls.cert : join(ROOT, tls.cert);
    const keyPath = tls.key.startsWith('/') || /^[A-Za-z]:/.test(tls.key) ? tls.key : join(ROOT, tls.key);
    options.cert = readFileSync(certPath);
    options.key = readFileSync(keyPath);
    if (tls.passphrase) options.passphrase = tls.passphrase;
  }
  return options;
}

function resolveTls() {
  if (!tls.enabled) return null;
  const options = tlsOptions();
  if (!options.pfx && !options.cert) {
    console.warn('[workbench] 已要求启用 HTTPS，但没找到可用证书（PFX 或 cert/key），本次按 HTTP 启动');
    return null;
  }
  return options;
}

const httpsOptions = resolveTls();
const secure = Boolean(httpsOptions);
const server = secure ? https.createServer(httpsOptions, createHandler(true)) : http.createServer(createHandler(false));

if (!isProd) {
  const { createServer } = await import('vite');
  vite = await createServer({
    root: ROOT,
    configFile: join(ROOT, 'vite.config.ts'),
    appType: 'custom',
    server: { middlewareMode: true, hmr: { server } },
  });
}

const scheme = secure ? 'https' : 'http';
const listenPort = secure ? tls.port : config.port;

server.listen(listenPort, host, () => {
  console.log(`[workbench] ${isProd ? '生产' : '开发'}模式  ${scheme}://${host}:${listenPort}  数据：${join(ROOT, 'data', 'workbench.db')}`);
  console.log(`[workbench] ${describeConfig()}`);
});

// HTTPS 开启时，HTTP 端口只负责 301 跳到 HTTPS，避免明文通道继续可访问
let redirectServer = null;
if (secure && tls.redirect) {
  redirectServer = http.createServer((req, res) => {
    const hostname = String(req.headers.host || host).replace(/:\d+$/, '');
    res.writeHead(301, {
      Location: `https://${hostname}:${tls.port}${req.url || '/'}`,
      'Cache-Control': 'no-store',
      Connection: 'close',
    });
    res.end();
  });
  redirectServer.on('error', (err) => {
    console.warn(`[workbench] HTTP ${tls.redirectPort} 跳转口启动失败（可能已被占用）：${err.message}`);
  });
  redirectServer.listen(tls.redirectPort, host, () => {
    console.log(`[workbench] http://${host}:${tls.redirectPort} → https://${host}:${tls.port}（301）`);
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (vite) await vite.close();
    redirectServer?.close();
    server.close(() => process.exit(0));
  });
}
