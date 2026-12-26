/**
 * 工具算法向量测试（Node 22 可直接 --experimental-strip-types 加载 logic.ts）。
 * 重点验证 PLAN 第 13 节列出的 AES 密文兼容性与 MD5 实现正确性。
 * 运行：npm run test:vectors
 */
import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import {
  runTransform, md5, diffLines, matchRegex, bytesToBase64, base64ToBytes,
} from '../src/features/tools/logic.ts';

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
};

// ── MD5 标准向量（Web Crypto 不支持，纯 JS 实现） ──────────
await check('MD5 三组标准向量', () => {
  assert.equal(md5(''), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(md5('abc'), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(md5('hello world'), '5eb63bbbe01eeed093cb22bb8f5acdc3');
  assert.equal(md5('测试工程师工作台'), createHash('md5').update('测试工程师工作台').digest('hex'));
});

// ── AES-256-CBC 与参考项目 Python 规则交叉验证 ────────────
function keyBytes(key) {
  const k = Buffer.alloc(32);
  Buffer.from(key || '0'.repeat(32), 'utf8').copy(k, 0, 0, 32);
  return k;
}
function nodeEncrypt(text, key) {
  const iv = randomBytes(16);
  const cipher = createCipheriv('aes-256-cbc', keyBytes(key), iv);
  const ct = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, ct]).toString('base64');
}
function nodeDecrypt(b64, key) {
  const raw = Buffer.from(b64, 'base64');
  const decipher = createDecipheriv('aes-256-cbc', keyBytes(key), raw.subarray(0, 16));
  return Buffer.concat([decipher.update(raw.subarray(16)), decipher.final()]).toString('utf8');
}
await check('AES：Node crypto 密文可被 TS 工具解密（IV 前置 + Base64 + PKCS#7）', async () => {
  for (const [text, key] of [
    ['这是一条测试报文', 'my-secret-key'],
    ['', '0'.repeat(32)],
    ['a'.repeat(200), '短密钥'],
    ['unicode ✓ emoji 😀', ''],
  ]) {
    const ct = nodeEncrypt(text, key);
    const out = await runTransform('aes', ct, { op: 'decrypt', key });
    assert.equal(out.text, text === '' ? '' : text, `文本不一致：${text.slice(0, 12)}`);
  }
});
await check('AES：TS 工具密文可被 Node crypto 解密', async () => {
  for (const [text, key] of [['hello AES', 'k'], ['中文内容', '0123456789abcdef0123456789abcdef'], ['x', '']]) {
    const out = await runTransform('aes', text, { op: 'encrypt', key });
    assert.equal(nodeDecrypt(out.text, key), text);
    assert.equal(Buffer.from(out.text, 'base64').subarray(0, 16).length, 16);
  }
});
await check('AES：错误密钥解密应报错', async () => {
  const ct = (await runTransform('aes', 'sensitive', { op: 'encrypt', key: 'key-a' })).text;
  await assert.rejects(() => runTransform('aes', ct, { op: 'decrypt', key: 'key-b' }));
});

// ── 其余 18 个纯浏览器工具的 Representative 向量 ──────────
await check('SHA-256 与 Node crypto 一致', async () => {
  const out = await runTransform('hash', 'hello world', { algo: 'SHA-256' });
  assert.equal(out.text, createHash('sha256').update('hello world').digest('hex'));
});
await check('Base64 UTF-8 中文 / URL-Safe 往返', async () => {
  const text = '测试 ✓ 😀';
  const enc = await runTransform('base64', text, { op: 'encode' });
  assert.equal((await runTransform('base64', enc.text, { op: 'decode' })).text, text);
  const safe = await runTransform('base64', text, { op: 'encode', urlSafe: true });
  assert.ok(!/[+/=]/.test(safe.text));
  assert.equal((await runTransform('base64', safe.text, { op: 'decode', urlSafe: true })).text, text);
  assert.deepEqual([...base64ToBytes(bytesToBase64(new Uint8Array([0, 127, 255])))], [0, 127, 255]);
});
await check('JSON 美化 / 压缩 / 校验 / 反转义', async () => {
  const src = '{"a":1,"b":[true,null]}';
  assert.equal((await runTransform('json-format', src, { op: 'minify' })).text, src);
  assert.ok((await runTransform('json-format', src, { op: 'beautify', indent: 2 })).text.includes('\n  "a"'));
  assert.ok((await runTransform('json-format', src, { op: 'validate' })).text.includes('合法 JSON'));
  assert.equal((await runTransform('json-format', '"{\\"a\\":1}"', { op: 'unescape' })).text, '{"a":1}');
  await assert.rejects(() => runTransform('json-format', '{oops}', { op: 'beautify' }));
});
await check('XML 格式化与压缩', async () => {
  const xml = '<root><device id="1"><name>桩</name></device></root>';
  const pretty = (await runTransform('xml-format', xml, { op: 'beautify', indent: 2 })).text;
  assert.ok(pretty.includes('\n  <device'));
  assert.equal((await runTransform('xml-format', xml, { op: 'minify' })).text, xml);
});
await check('CSV 表格 / JSON / 统计', async () => {
  const csv = 'case_id,result\nTC-001,PASS\nTC-002,FAIL';
  assert.ok((await runTransform('csv-format', csv, { op: 'table', delimiter: ',', hasHeader: true })).text.includes('TC-001'));
  const json = JSON.parse((await runTransform('csv-format', csv, { op: 'json', delimiter: ',', hasHeader: true })).text);
  assert.equal(json.length, 2);
  assert.equal(json[1].result, 'FAIL');
  assert.ok((await runTransform('csv-format', csv, { op: 'stats', delimiter: ',', hasHeader: true })).text.includes('数据行数：2'));
});
await check('URL 编解码（组件 / 完整）', async () => {
  assert.equal((await runTransform('url-encode', '测试 用例', { op: 'encode', mode: 'component' })).text, encodeURIComponent('测试 用例'));
  assert.equal((await runTransform('url-encode', 'https://example.com/a?b=测试 用例', { op: 'encode', mode: 'full' })).text, encodeURI('https://example.com/a?b=测试 用例'));
  assert.equal((await runTransform('url-encode', '%E6%B5%8B%E8%AF%95', { op: 'decode', mode: 'component' })).text, '测试');
});
await check('Unicode \\uXXXX 往返（含代理对）', async () => {
  const text = '测试ABC😀';
  const enc = (await runTransform('unicode', text, { op: 'encode', asciiOnly: true })).text;
  assert.ok(enc.includes('\\u6d4b'));
  assert.equal((await runTransform('unicode', enc, { op: 'decode' })).text, text);
});
await check('时间戳双向转换', async () => {
  const now = await runTransform('timestamp', '', { op: 'now' });
  assert.ok(now.text.includes('秒级时间戳'));
  const d = await runTransform('timestamp', '1700000000', { op: 'toDate' });
  assert.ok(d.text.includes('2023-11-14T22:13:20.000Z'));
  const back = await runTransform('timestamp', '2023-11-14T22:13:20Z', { op: 'toTimestamp' });
  assert.ok(back.text.includes('1700000000'));
});
await check('JWT 解析（Header / Payload / 过期状态）', async () => {
  const token = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6InRlc3RlciIsImV4cCI6MTgwMDAwMDAwMH0.signature';
  const out = await runTransform('jwt-parser', token, { op: 'all' });
  assert.ok(out.text.includes('HS256'));
  assert.ok(out.text.includes('tester'));
  assert.ok(['已过期', '未过期'].includes(out.meta['状态']));
});
await check('UUID / 密码 / 随机数据生成', async () => {
  const uuid = (await runTransform('uuid', '', { count: 3, uppercase: true, noHyphen: true })).text.split('\n');
  assert.equal(uuid.length, 3);
  assert.ok(uuid.every((v) => /^[0-9A-F]{32}$/.test(v)));
  const pwd = (await runTransform('password-gen', '', { length: 20, count: 2, lower: true, upper: true, digits: true, symbols: false })).text.split('\n');
  assert.ok(pwd.every((v) => v.length === 20));
  const phones = (await runTransform('random-data', '', { kind: 'phone', count: 5 })).text.split('\n');
  assert.equal(phones.length, 5);
  assert.ok(phones.every((v) => /^1[3-9]\d{9}$/.test(v)));
  const idcard = (await runTransform('random-data', '', { kind: 'idcard', count: 1 })).text.trim();
  assert.equal(idcard.length, 18);
});
await check('SQL 格式化与颜色转换', async () => {
  const sql = await runTransform('sql-format', 'select id,name from devices where status="online" order by id desc;', { op: 'beautify', keywordCase: 'upper', indent: 2 });
  assert.ok(sql.text.includes('\nFROM'));
  assert.ok(sql.text.includes('  AND') === false);
  const color = await runTransform('color-convert', '#0D9488', { to: 'all' });
  assert.equal(color.meta.HEX, '#0D9488');
  assert.ok(color.text.includes('rgb(13, 148, 136)'));
  const hsl = await runTransform('color-convert', 'hsl(175, 84%, 31%)', { to: 'hex' });
  assert.ok(/^#[0-9A-F]{6}$/.test(hsl.text));
});
await check('数据对比 LCS 与正则标志位', () => {
  const diff = diffLines('a\nb\nc', 'a\nB\nc\nd');
  assert.ok(diff.some((d) => d.type === 'del' && d.text === 'b'));
  assert.ok(diff.some((d) => d.type === 'add' && d.text === 'B'));
  assert.ok(diff.some((d) => d.type === 'add' && d.text === 'd'));
  const global = matchRegex('\\d+', 'g', 'a1b2c3');
  assert.equal(global.count, 3);
  assert.equal(matchRegex('\\d+', '', 'a1b2c3').count, 1);
  assert.equal(matchRegex('(a)(b)', 'g', 'ab ab').groups.length, 2);
});

await check('时间格式化：时间戳 / ISO / 自定义模板与时区', async () => {
  const out = await runTransform('time-format', '1700000000', { pattern: 'yyyy/MM/dd HH:mm:ss E', tz: 'Asia/Shanghai' });
  assert.ok(out.text.includes('2023/11/15 06:13:20 星期三'));
  assert.ok(out.text.includes('秒级时间戳：1700000000'));
  const iso = await runTransform('time-format', '2026-11-29T07:30:00+08:00', { pattern: 'yyyy-MM-dd HH:mm:ss Z', tz: 'Asia/Shanghai' });
  assert.ok(iso.text.includes('2026-11-29 07:30:00 +08:00'));
  const utc = await runTransform('time-format', '2026-11-29T07:30:00+08:00', { pattern: 'yyyy-MM-dd HH:mm:ss', tz: 'UTC' });
  assert.ok(utc.text.includes('2026-11-28 23:30:00'));
  const dateOnly = await runTransform('time-format', '2026-11-29', { pattern: 'yyyy-MM-dd HH:mm:ss', tz: 'Asia/Shanghai' });
  assert.ok(dateOnly.text.includes('2026-11-29 00:00:00'));
  await assert.rejects(() => runTransform('time-format', 'not-a-time', {}));
});
await check('JSONPath：属性 / 下标 / 通配 / 递归 / 切片 / 联合 / 路径', async () => {
  const src = '{"code":0,"data":{"items":[{"id":1,"name":"设备管理","status":"PASS"},{"id":2,"name":"消息推送","status":"FAIL"}]}}';
  const names = JSON.parse((await runTransform('json-path', src, { path: '$.data.items[*].name' })).text);
  assert.deepEqual(names, ['设备管理', '消息推送']);
  assert.ok((await runTransform('json-path', src, { path: '$.data.items[0].name' })).text.includes('设备管理'));
  assert.equal(JSON.parse((await runTransform('json-path', src, { path: '$.data.items[0:1].id' })).text), 1);
  assert.deepEqual(JSON.parse((await runTransform('json-path', src, { path: '$.data.items[0,1].id' })).text), [1, 2]);
  const statuses = JSON.parse((await runTransform('json-path', src, { path: '$..status' })).text);
  assert.deepEqual(statuses, ['PASS', 'FAIL']);
  const withPath = JSON.parse((await runTransform('json-path', src, { path: '$.data.items[*].name', withPath: true })).text);
  assert.equal(withPath.length, 2);
  assert.equal(withPath[1].path, '$.data.items[1].name');
  await assert.rejects(() => runTransform('json-path', src, { path: '$.data.items[?(@.id>1)]' }));
});
await check('JSON 数组：排序 / 去重 / 过滤 / 提取 / 扁平化 / 分组', async () => {
  const src = JSON.stringify([
    { id: 1, name: '设备管理', status: 'done', progress: 100 },
    { id: 2, name: '消息推送', status: 'doing', progress: 60 },
    { id: 3, name: '设备管理', status: 'todo', progress: 0 },
  ]);
  assert.equal(JSON.parse((await runTransform('json-array', src, { op: 'sort', field: 'progress', order: 'desc' })).text)[0].id, 1);
  assert.equal(JSON.parse((await runTransform('json-array', src, { op: 'dedupe', field: 'name' })).text).length, 2);
  assert.deepEqual(JSON.parse((await runTransform('json-array', src, { op: 'filter', filter: 'status=done' })).text).map((x) => x.id), [1]);
  assert.deepEqual(JSON.parse((await runTransform('json-array', src, { op: 'filter', field: 'progress', filter: 'progress>=60' })).text).map((x) => x.id), [1, 2]);
  assert.equal(JSON.parse((await runTransform('json-array', src, { op: 'filter', field: 'name', filter: 'name contains 设备' })).text).length, 2);
  assert.deepEqual(JSON.parse((await runTransform('json-array', src, { op: 'pluck', field: 'status' })).text), ['done', 'doing', 'todo']);
  assert.deepEqual(JSON.parse((await runTransform('json-array', '[1,[2,[3]]]', { op: 'flatten', depth: 1 })).text), [1, 2, [3]]);
  assert.deepEqual(JSON.parse((await runTransform('json-array', src, { op: 'group', field: 'status' })).text), { done: 1, doing: 1, todo: 1 });
  await assert.rejects(() => runTransform('json-array', '{"a":1}', { op: 'sort' }));
});
await check('CSV / JSON 双向转换（分隔符 / 表头 / 输出列 / 转义）', async () => {
  const csv = 'case_id,scene,result\nTC-001,正向推送,PASS\nTC-002,设备离线,FAIL';
  const json = JSON.parse((await runTransform('csv-convert', csv, { direction: 'csv2json', delimiter: ',', hasHeader: true })).text);
  assert.equal(json.length, 2);
  assert.equal(json[1].result, 'FAIL');
  const back = (await runTransform('csv-convert', JSON.stringify(json), { direction: 'json2csv', delimiter: ';', hasHeader: true })).text;
  assert.ok(back.startsWith('case_id;scene;result'));
  assert.ok(back.includes('TC-002;设备离线;FAIL'));
  const subset = (await runTransform('csv-convert', JSON.stringify(json), { direction: 'json2csv', fields: 'case_id,result', hasHeader: false })).text;
  assert.ok(!subset.includes('场景') && subset.split('\n')[0].startsWith('TC-001'));
  const quoted = (await runTransform('csv-convert', JSON.stringify([{ id: 1, note: 'a,b', meta: { ok: true } }]), { direction: 'json2csv', delimiter: ',', hasHeader: true })).text;
  assert.ok(quoted.includes('"a,b"'));
  assert.ok(quoted.includes('"{""ok"":true}"'));
});

console.log(`\n向量测试全部通过：${passed} 组`);
