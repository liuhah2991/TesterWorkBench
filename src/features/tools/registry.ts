/**
 * 工具注册表：配置驱动，26 个在线工具。
 * 25 个工具纯浏览器计算，其余走本地能力：http-tester 走 /api/http-proxy，串口调试走 Web Serial 本机直连。
 */
export type ToolCategory = '数据处理' | '数据编码' | '加解密' | '测试辅助' | '开发者工具' | '二维码';

export interface ToolOption {
  key: string;
  label: string;
  type: 'select' | 'text' | 'number' | 'checkbox' | 'password';
  choices?: { value: string; label: string }[];
  default?: string | number | boolean;
  placeholder?: string;
  hint?: string;
  /** 在配置表单中占满两列，适合 JSONPath、过滤表达式等长文本 */
  wide?: boolean;
}

export interface ToolDef {
  slug: string;
  name: string;
  category: ToolCategory;
  description: string;
  phase: 1 | 2;
  /** transform = 配置驱动 ToolRunner；special = 独立交互组件 */
  kind: 'transform' | 'special';
  icon: string;
  placeholder?: string;
  sample?: string;
  options?: ToolOption[];
  note?: string;
}

export const CATEGORIES: { name: ToolCategory; description: string; icon: string }[] = [
  { name: '数据处理', description: '格式化、校验、正则与差异对比', icon: 'Braces' },
  { name: '数据编码', description: 'Base64 / URL / Unicode / 时间戳', icon: 'Binary' },
  { name: '加解密', description: '哈希、AES、JWT 解析', icon: 'LockKeyhole' },
  { name: '测试辅助', description: '测试数据、UUID、HTTP 请求', icon: 'FlaskConical' },
  { name: '开发者工具', description: 'SQL 格式化与颜色转换', icon: 'Code2' },
  { name: '二维码', description: '生成与解析，本地完成', icon: 'QrCode' },
];

const OPS = (choices: [string, string][], def = choices[0][0]): ToolOption => ({
  key: 'op', label: '操作', type: 'select', default: def,
  choices: choices.map(([value, label]) => ({ value, label })),
});

export const TOOLS: ToolDef[] = [
  {
    slug: 'json-format', name: 'JSON 格式化', category: '数据处理', phase: 1, kind: 'transform', icon: 'Braces',
    description: '美化 / 压缩 / 校验 JSON，支持转义字符串解析',
    placeholder: '粘贴 JSON 或 JSON 字符串…',
    sample: '{"project":"DH3.RDA000935","modules":["设备管理","消息推送"],"passed":true,"cases":12}',
    options: [
      OPS([['beautify', '美化'], ['minify', '压缩'], ['validate', '校验'], ['unescape', '反转义']]),
      { key: 'indent', label: '缩进空格数', type: 'number', default: 2 },
    ],
  },
  {
    slug: 'json-path', name: 'JSONPath 查询', category: '数据处理', phase: 1, kind: 'transform', icon: 'Search',
    description: '按 JSONPath 表达式提取节点，支持属性、下标、通配、递归与切片',
    placeholder: '粘贴 JSON…',
    sample: '{"code":0,"data":{"total":2,"items":[{"id":1,"name":"设备管理","status":"PASS"},{"id":2,"name":"消息推送","status":"FAIL"}]}}',
    options: [
      { key: 'path', label: 'JSONPath 表达式', type: 'text', default: '$.data.items[*].name', placeholder: '如 $.data.items[0].name', hint: '支持 .key、[0]、[*]、..key、[0:2]、[0,2]', wide: true },
      { key: 'withPath', label: '同时输出匹配路径', type: 'checkbox', default: false },
    ],
  },
  {
    slug: 'json-array', name: 'JSON 数组处理', category: '数据处理', phase: 1, kind: 'transform', icon: 'Table2',
    description: '排序、去重、条件过滤、字段提取、扁平化与分组统计',
    placeholder: '粘贴 JSON 数组…',
    sample: '[{"id":1,"name":"设备管理","status":"done","progress":100},{"id":2,"name":"消息推送","status":"doing","progress":60},{"id":3,"name":"设备管理","status":"todo","progress":0}]',
    options: [
      OPS([['sort', '排序'], ['dedupe', '去重'], ['filter', '条件过滤'], ['pluck', '提取字段'], ['flatten', '扁平化'], ['group', '分组统计']]),
      { key: 'field', label: '字段路径', type: 'text', default: '', placeholder: '如 status / user.name', hint: '排序、去重、过滤、提取、分组使用；过滤时留空会自动取表达式左侧字段' },
      { key: 'order', label: '排序方向', type: 'select', default: 'asc', choices: [{ value: 'asc', label: '升序' }, { value: 'desc', label: '降序' }] },
      { key: 'filter', label: '过滤表达式', type: 'text', default: '', placeholder: '如 status=done', hint: '支持 =、!=、>、>=、<、<=、contains', wide: true },
      { key: 'depth', label: '扁平化深度', type: 'number', default: 1 },
    ],
  },
  {
    slug: 'xml-format', name: 'XML 格式化', category: '数据处理', phase: 1, kind: 'transform', icon: 'FileCode2',
    description: '按标签层级缩进或压缩 XML',
    placeholder: '粘贴 XML…',
    sample: '<root><device id="1"><name>充电桩</name><status>online</status></device></root>',
    options: [OPS([['beautify', '美化'], ['minify', '压缩']]), { key: 'indent', label: '缩进空格数', type: 'number', default: 2 }],
  },
  {
    slug: 'csv-format', name: 'CSV 格式化', category: '数据处理', phase: 1, kind: 'transform', icon: 'Table2',
    description: '分隔符可选，输出对齐表格 / JSON / 列统计',
    placeholder: '粘贴 CSV 文本…',
    sample: 'case_id,scene,result\nTC-001,正向推送,PASS\nTC-002,设备离线,FAIL',
    options: [
      OPS([['table', '对齐表格'], ['json', '转 JSON'], ['stats', '列统计']]),
      { key: 'delimiter', label: '分隔符', type: 'text', default: ',', placeholder: '如 , 或 \\t' },
      { key: 'hasHeader', label: '首行为表头', type: 'checkbox', default: true },
    ],
  },
  {
    slug: 'csv-convert', name: 'CSV / JSON 转换', category: '数据处理', phase: 1, kind: 'transform', icon: 'Shuffle',
    description: 'CSV 与 JSON 数组双向转换，分隔符、表头与输出列可配置',
    placeholder: 'CSV 方向粘贴 CSV 文本；JSON 方向粘贴对象数组…',
    sample: 'case_id,scene,result\nTC-001,正向推送,PASS\nTC-002,设备离线,FAIL',
    options: [
      { key: 'direction', label: '转换方向', type: 'select', default: 'csv2json', choices: [
        { value: 'csv2json', label: 'CSV → JSON' }, { value: 'json2csv', label: 'JSON → CSV' },
      ] },
      { key: 'delimiter', label: '分隔符', type: 'text', default: ',', placeholder: '如 , 或 \\t' },
      { key: 'hasHeader', label: '首行为表头（JSON → CSV 时输出表头）', type: 'checkbox', default: true },
      { key: 'fields', label: 'JSON → CSV 输出列', type: 'text', default: '', placeholder: '留空自动汇总，如 id,name,status', hint: '仅 JSON → CSV 使用，支持 user.name 形式', wide: true },
    ],
  },
  {
    slug: 'regex', name: '正则表达式测试器', category: '数据处理', phase: 1, kind: 'special', icon: 'Regex',
    description: 'g / i / m / s 标志、匹配高亮、分组与常用模板',
  },
  {
    slug: 'data-compare', name: '数据对比', category: '数据处理', phase: 1, kind: 'special', icon: 'GitCompare',
    description: '按行对比文本 / JSON，新增绿、删除红',
  },
  {
    slug: 'base64', name: 'Base64 编解码', category: '数据编码', phase: 1, kind: 'transform', icon: 'Binary',
    description: 'UTF-8 安全，支持中文与 URL-Safe 变体',
    placeholder: '输入文本或 Base64 串…', sample: '测试工程师工作台 ✓',
    options: [OPS([['encode', '编码'], ['decode', '解码']]), { key: 'urlSafe', label: 'URL-Safe 变体', type: 'checkbox', default: false }],
  },
  { slug: 'image-base64', name: '图片 Base64 互转', category: '数据编码', phase: 1, kind: 'special', icon: 'Image', description: '图片转 Data URL / Base64 还原并预览下载' },
  {
    slug: 'url-encode', name: 'URL 编解码', category: '数据编码', phase: 1, kind: 'transform', icon: 'Link2',
    description: 'encodeURIComponent / 完整 URL 编码',
    placeholder: '输入 URL 或待编码文本…', sample: 'https://example.com/api?q=测试 用例&page=1',
    options: [
      OPS([['encode', '编码'], ['decode', '解码']]),
      { key: 'mode', label: '编码范围', type: 'select', default: 'component', choices: [
        { value: 'component', label: '组件模式（encodeURIComponent）' },
        { value: 'full', label: '完整 URL（encodeURI）' },
      ] },
    ],
  },
  {
    slug: 'unicode', name: 'Unicode 编解码', category: '数据编码', phase: 1, kind: 'transform', icon: 'Type',
    description: '中文与 \\uXXXX 互转，可选仅转换非 ASCII',
    placeholder: '输入文本或 \\uXXXX 序列…', sample: '测试 Test 123',
    options: [OPS([['encode', '编码'], ['decode', '解码']]), { key: 'asciiOnly', label: '保留 ASCII 字符', type: 'checkbox', default: true }],
  },
  {
    slug: 'timestamp', name: '时间戳转换', category: '数据编码', phase: 1, kind: 'transform', icon: 'Clock',
    description: '秒 / 毫秒时间戳与本地时间双向转换',
    placeholder: '输入时间戳或日期时间，留空取当前时间…', sample: '1700000000',
    options: [OPS([['now', '当前时间'], ['toDate', '时间戳 → 时间'], ['toTimestamp', '时间 → 时间戳']])],
  },
  {
    slug: 'time-format', name: '时间格式化', category: '数据编码', phase: 1, kind: 'transform', icon: 'Clock',
    description: '按自定义模板与时区格式化时间，支持时间戳、日期串与当前时间',
    placeholder: '输入 10 / 13 位时间戳、日期时间或 ISO；留空取当前时间…',
    sample: '2026-11-29T07:30:00+08:00',
    options: [
      { key: 'pattern', label: '输出模板', type: 'text', default: 'yyyy-MM-dd HH:mm:ss', placeholder: 'yyyy-MM-dd HH:mm:ss', hint: 'yyyy yy MM M dd d HH H mm m ss s SSS E a Z' },
      { key: 'tz', label: '时区', type: 'select', default: 'local', choices: [
        { value: 'local', label: '本机时区' }, { value: 'Asia/Shanghai', label: '北京时间（UTC+8）' }, { value: 'UTC', label: 'UTC' },
      ] },
    ],
  },
  {
    slug: 'hash', name: 'MD5 / SHA 哈希', category: '加解密', phase: 1, kind: 'transform', icon: 'Hash',
    description: 'MD5 为轻量纯 JS 实现，SHA 系列使用 Web Crypto',
    placeholder: '输入待摘要的文本…', sample: 'hello world',
    options: [{
      key: 'algo', label: '算法', type: 'select', default: 'SHA-256',
      choices: [{ value: 'MD5', label: 'MD5（纯 JS）' }, { value: 'SHA-1', label: 'SHA-1' }, { value: 'SHA-256', label: 'SHA-256' }, { value: 'SHA-512', label: 'SHA-512' }],
    }, { key: 'uppercase', label: '输出大写', type: 'checkbox', default: false }],
    note: 'Web Crypto 不支持 MD5，此处使用内置轻量纯 JS 实现，仅用于测试数据校验，不适用于安全场景。',
  },
  {
    slug: 'aes', name: 'AES 加解密', category: '加解密', phase: 1, kind: 'transform', icon: 'LockKeyhole',
    description: 'AES-256-CBC，IV(16) 前置 + Base64，PKCS#7 填充',
    placeholder: '输入明文或 Base64 密文…', sample: '这是一条测试报文',
    options: [
      OPS([['encrypt', '加密'], ['decrypt', '解密']]),
      { key: 'key', label: '密钥（UTF-8，截断/补零至 32 字节）', type: 'text', default: '', placeholder: '留空则使用 32 个 0' },
    ],
    note: '对齐参考项目 views.py：key.encode("utf-8")[:32].ljust(32, b"\\0")，密文为 Base64(IV || ciphertext)，Web Crypto 的 AES-CBC 默认 PKCS#7 填充，因此双向兼容。',
  },
  {
    slug: 'jwt-parser', name: 'JWT 解析', category: '加解密', phase: 1, kind: 'transform', icon: 'KeyRound',
    description: '解析 Header / Payload，展示过期时间（不校验签名）',
    placeholder: '粘贴 JWT Token…',
    sample: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6InRlc3RlciIsImV4cCI6MTgwMDAwMDAwMH0.signature',
    options: [OPS([['all', '全部'], ['header', '仅 Header'], ['payload', '仅 Payload']])],
    note: '沿用参考项目行为：仅做 Base64URL 解码，不校验签名，请勿据此判断令牌可信度。',
  },
  {
    slug: 'uuid', name: 'UUID 生成器', category: '测试辅助', phase: 1, kind: 'transform', icon: 'Fingerprint',
    description: 'crypto.randomUUID()，批量生成 v4',
    placeholder: '无需输入，直接运行', sample: '',
    options: [
      { key: 'count', label: '数量（1-200）', type: 'number', default: 5 },
      { key: 'uppercase', label: '大写', type: 'checkbox', default: false },
      { key: 'noHyphen', label: '去掉连字符', type: 'checkbox', default: false },
    ],
  },
  {
    slug: 'password-gen', name: '随机密码生成', category: '测试辅助', phase: 1, kind: 'transform', icon: 'KeyRound',
    description: '长度 / 字符规则可选，附强度提示',
    placeholder: '无需输入，直接运行', sample: '',
    options: [
      { key: 'length', label: '长度（4-128）', type: 'number', default: 16 },
      { key: 'count', label: '数量（1-50）', type: 'number', default: 5 },
      { key: 'lower', label: '小写字母', type: 'checkbox', default: true },
      { key: 'upper', label: '大写字母', type: 'checkbox', default: true },
      { key: 'digits', label: '数字', type: 'checkbox', default: true },
      { key: 'symbols', label: '特殊字符', type: 'checkbox', default: false },
    ],
  },
  {
    slug: 'random-data', name: '随机数据生成', category: '测试辅助', phase: 1, kind: 'transform', icon: 'Shuffle',
    description: '姓名、手机、邮箱、时间、身份证号、公司等测试数据',
    placeholder: '无需输入，直接运行', sample: '',
    options: [
      { key: 'kind', label: '数据类型', type: 'select', default: 'name', choices: [
        { value: 'name', label: '中文姓名' }, { value: 'phone', label: '手机号' }, { value: 'email', label: '邮箱' },
        { value: 'datetime', label: '日期时间' }, { value: 'idcard', label: '身份证号（测试用）' },
        { value: 'company', label: '公司名称' }, { value: 'mixed', label: '混合记录（JSON）' },
      ] },
      { key: 'count', label: '数量（1-200）', type: 'number', default: 10 },
    ],
    note: '身份证号按校验位算法生成，仅用于测试环境，不代表真实身份信息。',
  },
  {
    slug: 'http-tester', name: 'HTTP 请求测试', category: '测试辅助', phase: 1, kind: 'special', icon: 'Globe',
    description: '已升级为独立 API 调试模块：集合、历史、变量、请求构建与响应查看',
    note: '服务端逐跳校验 DNS 解析结果，禁止内网 / 环回 / 保留地址，限制超时与响应体大小。',
  },
  {
    slug: 'sql-format', name: 'SQL 格式化', category: '开发者工具', phase: 1, kind: 'transform', icon: 'Database',
    description: '关键字大小写统一、子句缩进、压缩',
    placeholder: '粘贴 SQL…', sample: 'select id,name,status from devices where status="online" and org_id=1 order by created_at desc;',
    options: [
      OPS([['beautify', '格式化'], ['minify', '压缩']]),
      { key: 'keywordCase', label: '关键字', type: 'select', default: 'upper', choices: [{ value: 'upper', label: '大写' }, { value: 'lower', label: '小写' }] },
      { key: 'indent', label: '缩进空格数', type: 'number', default: 2 },
    ],
  },
  {
    slug: 'color-convert', name: '颜色转换器', category: '开发者工具', phase: 1, kind: 'transform', icon: 'Palette',
    description: 'HEX / RGB / HSL / HSV 互转，附色块预览',
    placeholder: '输入颜色值，如 #0D9488 / rgb(13,148,136) / hsl(175,84%,31%)…', sample: '#0D9488',
    options: [{ key: 'to', label: '输出格式', type: 'select', default: 'all', choices: [
      { value: 'all', label: '全部格式' }, { value: 'hex', label: 'HEX' }, { value: 'rgb', label: 'RGB' },
      { value: 'hsl', label: 'HSL' }, { value: 'hsv', label: 'HSV' },
    ] }],
  },
  {
    slug: 'radix', name: '进制转换', category: '数据编码', phase: 1, kind: 'transform', icon: 'Binary',
    description: '2 / 8 / 10 / 16 / 36 进制互转，支持 0x、0b 前缀与位宽对齐',
    placeholder: '输入待转换的数字，如 0xFF 或 255…', sample: '0xFF 0b1010 255 777',
    options: [
      { key: 'from', label: '输入进制', type: 'select', default: 'auto', choices: [
        { value: 'auto', label: '自动识别（按 0x / 0b / 0o 前缀）' },
        { value: '2', label: '2 进制' }, { value: '8', label: '8 进制' }, { value: '10', label: '10 进制' },
        { value: '16', label: '16 进制' }, { value: '36', label: '36 进制' },
      ] },
      { key: 'to', label: '输出进制', type: 'select', default: 'all', choices: [
        { value: 'all', label: '全部进制对照' }, { value: '2', label: '2 进制' }, { value: '8', label: '8 进制' },
        { value: '10', label: '10 进制' }, { value: '16', label: '16 进制' }, { value: '36', label: '36 进制' },
      ] },
      { key: 'uppercase', label: '十六进制大写', type: 'checkbox', default: true },
      { key: 'bitWidth', label: '位宽对齐（0 为不对齐）', type: 'number', default: 0, hint: '如填 8 会把 0b1010 补成 00001010，方便看位' },
    ],
    note: '一次可粘贴多个值（空格 / 换行 / 逗号分隔），逐行输出。',
  },
  {
    slug: 'serial', name: '串口调试', category: '测试辅助', phase: 1, kind: 'special', icon: 'Cable',
    description: 'Web Serial 直连本机 COM 口，文本 / HEX 收发、定时发送',
    note: '只走浏览器 Web Serial 本机直连，不经服务端转发；需 Chrome / Edge 等支持 Web Serial 的浏览器，且通过 HTTPS 或 localhost 访问。',
  },
  {
    slug: 'qrcode', name: '二维码生成 / 解析', category: '二维码', phase: 1, kind: 'special', icon: 'QrCode',
    description: '双 Tab：qrcode 生成、jsQR 纯 JS 解析',
    note: '解析使用 jsQR 替代参考项目的 pyzbar（无需系统 zbar 动态库），识别率受图片质量影响。',
  },
];

export const PHASE1_TOOLS = TOOLS.filter((t) => t.phase === 1);
export const getTool = (slug: string) => TOOLS.find((t) => t.slug === slug && t.phase === 1);
export const toolsByCategory = (category: ToolCategory) => PHASE1_TOOLS.filter((t) => t.category === category);
