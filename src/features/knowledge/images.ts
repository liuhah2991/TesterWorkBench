/**
 * 知识库图片工具：把本地 / 剪贴板图片转成可随文档一起保存的 data URL。
 * 大图会等比缩到最长边 1600px 并重新编码，避免 SQLite 单条文档被原图撑得过大。
 */
import { defaultUrlTransform } from 'react-markdown';

const MAX_SOURCE_BYTES = 12 * 1024 * 1024;
const MAX_EDGE = 1600;
const KEEP_ORIGINAL_BYTES = 700 * 1024;

/** 从粘贴 / 拖拽事件里取出图片文件，优先用 files，兼容只有 items 的浏览器。 */
export function imageFilesFromDataTransfer(data: DataTransfer | null): File[] {
  if (!data) return [];
  const direct = Array.from(data.files || []).filter((file) => file.type.startsWith('image/'));
  if (direct.length) return direct;
  return Array.from(data.items || [])
    .filter((item) => item.kind === 'file' && item.type.startsWith('image/'))
    .map((item) => item.getAsFile())
    .filter((file): file is File => !!file);
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('图片解码失败'));
    img.src = src;
  });
}

/** 把图片文件转成适合直接嵌入文档内容的 data URL。 */
export async function imageFileToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('请选择图片文件');
  if (file.type === 'image/svg+xml') throw new Error('暂不支持 SVG 图片，请改用 PNG / JPG');
  if (file.size > MAX_SOURCE_BYTES) throw new Error('单张图片不能超过 12MB');
  if (file.type === 'image/gif') {
    if (file.size > 3 * 1024 * 1024) throw new Error('GIF 图片不能超过 3MB');
    return readAsDataUrl(file);
  }

  const original = await readAsDataUrl(file);
  if (file.size <= KEEP_ORIGINAL_BYTES) return original;

  const img = await loadImage(original);
  const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('当前浏览器无法处理图片');
  // JPEG 不支持透明通道，先铺白底，避免截图透明区域打印成黑色。
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.82);
}

/** ReactMarkdown 默认会拦掉 data: 协议；这里只放行内嵌图片，其余仍走默认安全规则。 */
export function markdownUrlTransform(url: string): string {
  if (/^data:image\/(?:png|jpe?g|gif|webp|bmp|avif);base64,/i.test(url)) return url;
  return defaultUrlTransform(url);
}
