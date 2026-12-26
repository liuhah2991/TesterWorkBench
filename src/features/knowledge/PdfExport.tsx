/**
 * PDF 打印页：用应用内同一套 Markdown 渲染生成静态 HTML，
 * 再由服务端交给 Chrome/Edge 无头打印，输出 A4 矢量 PDF。
 */
import type { RefObject } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { DOC_FORMAT_MAP, type EditorMode } from '../../types';
import { formatTs } from '../../lib/utils';
import { markdownUrlTransform } from './images';

export interface PdfDoc { title: string; content: string; mode: EditorMode }

/** 清洗富文本 HTML：去掉脚本、内嵌页、事件属性与本地文件引用。 */
export function sanitizeRichHtml(html: string): string {
  const blocked = 'script,style,iframe,object,embed,link,meta,base,form,svg,math,audio,video,source,track';
  const doc = new DOMParser().parseFromString(`<body>${html || ''}</body>`, 'text/html');
  doc.body.querySelectorAll(blocked).forEach((el) => el.remove());
  doc.body.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value.trim();
      if (name.startsWith('on') || name === 'srcdoc' || name === 'srcset') el.removeAttribute(attr.name);
      else if ((name === 'href' || name === 'src') && /^(javascript|vbscript|file|data:text\/html)/i.test(value)) el.removeAttribute(attr.name);
      else if (name === 'style' && /url\s*\(/i.test(value)) el.removeAttribute(attr.name);
    }
    if (el.tagName === 'A' && !el.getAttribute('href')) el.removeAttribute('target');
  });
  return doc.body.innerHTML;
}

const PRINT_CSS = `
@page { size: A4; margin: 16mm 15mm 17mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; color: #1b2533; }
body {
  font-family: "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Segoe UI", Arial, sans-serif;
  font-size: 10.5pt; line-height: 1.72;
  -webkit-print-color-adjust: exact; print-color-adjust: exact;
}
.pdf-head { border-bottom: 1px solid #dfe5ee; padding-bottom: 9pt; margin-bottom: 14pt; }
.pdf-eyebrow { font-size: 8pt; color: #6b7787; letter-spacing: .12em; margin-bottom: 6pt; }
.pdf-title { font-size: 19pt; line-height: 1.35; font-weight: 700; margin: 0 0 6pt; color: #111827; word-break: break-word; }
.pdf-meta { display: flex; flex-wrap: wrap; gap: 3pt 14pt; font-size: 8.5pt; color: #6b7787; }
.pdf-body { font-size: 10.5pt; line-height: 1.75; color: #243041; word-break: break-word; }
.pdf-body p { margin: 0 0 8pt; }
.pdf-body h1 { font-size: 16pt; margin: 14pt 0 7pt; }
.pdf-body h2 { font-size: 14pt; margin: 13pt 0 6pt; }
.pdf-body h3 { font-size: 12pt; margin: 11pt 0 5pt; }
.pdf-body h4, .pdf-body h5, .pdf-body h6 { font-size: 10.5pt; margin: 9pt 0 4pt; }
.pdf-body h1, .pdf-body h2, .pdf-body h3, .pdf-body h4 { color: #111827; break-after: avoid; }
.pdf-body a { color: #2563eb; text-decoration: none; word-break: break-all; }
.pdf-body ul, .pdf-body ol { margin: 0 0 8pt; padding-left: 18pt; }
.pdf-body li { margin: 2pt 0; }
.pdf-body blockquote { margin: 8pt 0; padding: 6pt 10pt; border-left: 2.5pt solid #2563eb; background: #f5f8ff; color: #445266; }
.pdf-body blockquote p { margin: 0; }
.pdf-body pre {
  margin: 8pt 0; padding: 8pt 10pt; background: #f6f8fb; border: .6pt solid #e4e9f0; border-radius: 3pt;
  font-family: Consolas, "Cascadia Mono", "Courier New", monospace;
  font-size: 8.8pt; line-height: 1.55; white-space: pre-wrap; word-break: break-word; overflow-wrap: anywhere;
}
.pdf-body code {
  font-family: Consolas, "Cascadia Mono", "Courier New", monospace;
  font-size: 9pt; background: #f2f5f9; padding: 1pt 3pt; border-radius: 2pt;
}
.pdf-body pre code { background: transparent; padding: 0; font-size: inherit; }
.pdf-body table { width: 100%; border-collapse: collapse; margin: 9pt 0; font-size: 9pt; }
.pdf-body thead { display: table-header-group; }
.pdf-body th, .pdf-body td { border: .6pt solid #dbe2ec; padding: 4pt 6pt; vertical-align: top; text-align: left; }
.pdf-body th { background: #f4f6f9; font-weight: 600; }
.pdf-body tr { break-inside: avoid; }
.pdf-body img { max-width: 100%; height: auto; }
.pdf-body hr { border: 0; border-top: .6pt solid #e4e9f0; margin: 12pt 0; }
.pdf-body input[type="checkbox"] { width: 9pt; height: 9pt; margin: 0 4pt 0 0; vertical-align: -1pt; }
.pdf-body > .pdf-code { margin: 0; }
.pdf-body > .pdf-richtext > :first-child { margin-top: 0; }
`;

/** 把打印页片段包成完整 HTML，附带固定的 A4 打印样式。 */
export function buildPdfHtml(inner: string, title: string): string {
  const safeTitle = String(title).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${safeTitle}</title><style>${PRINT_CSS}</style></head><body>${inner}</body></html>`;
}

export function PdfSheet({ doc, innerRef }: { doc: PdfDoc; innerRef: RefObject<HTMLDivElement | null> }) {
  const label = DOC_FORMAT_MAP[doc.mode]?.label || '文档';
  // Markdown 首行一级标题与文档标题相同时，用页眉标题代替，避免 PDF 里重复出现两次大标题。
  let markdownBody = doc.content || '*（空文档）*';
  if (doc.mode === 'markdown' && doc.content) {
    const firstHeading = doc.content.match(/^\s*#\s+(.+?)\s*(?:\r?\n|$)/);
    if (firstHeading && firstHeading[1].trim() === (doc.title || '').trim()) {
      markdownBody = doc.content.slice(firstHeading[0].length).trimStart() || '*（正文为空）*';
    }
  }
  return (
    <div ref={innerRef} className="pdf-offscreen" aria-hidden="true">
      <header className="pdf-head">
        <div className="pdf-eyebrow">测试工程师工作台 · 知识库</div>
        <h1 className="pdf-title">{doc.title || '未命名文档'}</h1>
        <div className="pdf-meta">
          <span>{label}</span>
          <span>{formatTs(Date.now(), false)} 导出</span>
          <span>{doc.content.length} 字符</span>
        </div>
      </header>
      <main className="pdf-body">
        {doc.mode === 'markdown' ? (
          <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={markdownUrlTransform}>{markdownBody}</ReactMarkdown>
        ) : doc.mode === 'richtext' ? (
          <div className="pdf-richtext" dangerouslySetInnerHTML={{ __html: sanitizeRichHtml(doc.content) }} />
        ) : (
          <pre className="pdf-code">{doc.content || '（空文档）'}</pre>
        )}
      </main>
    </div>
  );
}
