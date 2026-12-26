/**
 * 运行配置：命令行 > 环境变量 > server.config.json > 默认值。
 * 证书、端口这类易变参数都放配置文件里，启动命令保持短，便于注册成计划任务 / 服务。
 */
import { readFileSync, existsSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { ROOT } from './db.mjs';

const CONFIG_FILE = process.env.WORKBENCH_CONFIG || join(ROOT, 'server.config.json');

function readConfigFile() {
  if (!existsSync(CONFIG_FILE)) return {};
  try {
    return JSON.parse(readFileSync(CONFIG_FILE, 'utf8'));
  } catch (err) {
    console.warn(`[workbench] 配置文件解析失败，按默认配置启动：${err.message}`);
    return {};
  }
}

const file = readConfigFile();
const env = process.env;
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);

const pick = (...values) => values.find((v) => v !== undefined && v !== null && v !== '');
const num = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const bool = (v, fallback = false) => {
  if (v === undefined || v === null || v === '') return fallback;
  if (typeof v === 'boolean') return v;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
};

const tlsFile = file.tls || {};
const pfxRaw = pick(env.TLS_PFX, tlsFile.pfx);
const pfx = pfxRaw ? (isAbsolute(pfxRaw) ? pfxRaw : join(ROOT, pfxRaw)) : '';
const enabledRaw = pick(env.HTTPS, tlsFile.enabled);
// 显式配置优先；完全没配置时，只要证书存在就自动走 HTTPS
const httpsEnabled = flag('https')
  || (enabledRaw === undefined
    ? Boolean(pfx && existsSync(pfx))
    : bool(enabledRaw));

export const config = {
  configFile: CONFIG_FILE,
  isProd: flag('prod') || env.NODE_ENV === 'production',
  host: String(pick(env.HOST, file.host, '127.0.0.1')),
  /** HTTPS 关闭时的唯一端口 */
  port: num(pick(env.PORT, file.port), 5000),
  https: {
    enabled: httpsEnabled,
    port: num(pick(env.HTTPS_PORT, tlsFile.port), 5443),
    pfx,
    passphrase: String(pick(env.TLS_PFX_PASSWORD, tlsFile.passphrase, '')),
    cert: pick(env.TLS_CERT, tlsFile.cert),
    key: pick(env.TLS_KEY, tlsFile.key),
    /** 开启后 HTTP 端口只做 301 跳转，不再提供页面 */
    redirectPort: num(pick(env.HTTP_PORT, tlsFile.redirectPort), 5000),
    redirect: bool(pick(env.HTTPS_REDIRECT, tlsFile.redirect), true),
    hstsMaxAge: num(pick(env.HSTS_MAX_AGE, tlsFile.hstsMaxAge), 15552000),
    minVersion: String(pick(env.TLS_MIN_VERSION, tlsFile.minVersion, 'TLSv1.2')),
  },
};

export function describeConfig() {
  const lines = [`配置文件：${existsSync(config.configFile) ? config.configFile : '未使用（全默认）'}`];
  if (config.https.enabled) {
    lines.push(`HTTPS 端口：${config.https.port}`);
    if (config.https.pfx) lines.push(`证书：${config.https.pfx}`);
    if (config.https.redirect) lines.push(`HTTP ${config.https.redirectPort} → HTTPS 301 跳转`);
    lines.push(`TLS 最低版本：${config.https.minVersion}`);
  } else {
    lines.push(`HTTP 端口：${config.port}`);
  }
  return lines.join('  ·  ');
}
