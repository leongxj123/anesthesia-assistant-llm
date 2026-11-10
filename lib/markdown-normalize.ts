/**
 * CommonMark / GFM 强调 flanking：开闭标记后紧跟 Unicode 标点/符号（≥【等）
 * 且前面不是空白/标点时，不会识别为 strong/em/del，星号或波浪线会原样显示。
 *
 * 另：医学文本常用 ASCII `~` 表示范围（2~4周、III~IV、2周~3个月、130~140）。
 * remark-gfm 默认 singleTilde=true，marked GFM 也会把成对单 `~` 当成删除线
 * → 数字叠字/贯穿线。将「范围用单波浪」换成全角 `～`；保留真正的 `~~删除线~~`。
 *
 * 不改动 fenced / 行内 code。
 */

const STARTS_PUNCT_OR_SYMBOL = /^[\p{P}\p{S}]/u;
const ENDS_PUNCT_OR_SYMBOL = /[\p{P}\p{S}]$/u;

/**
 * 范围波浪 → 全角：2~4、61%~98%、III~IV、1:2~1:3、2周~3个月
 * 不碰成对的 ~~strikethrough~~（先占位保护）
 */
function normalizeRangeTildes(segment: string): string {
  const stubs: string[] = [];
  const protectedDoubles = segment.replace(/~~(?:(?!~~)[\s\S])+?~~/g, (m) => {
    const i = stubs.length;
    stubs.push(m);
    return `\uE000${i}\uE001`;
  });

  // 左右为数字/字母/%/小数点/冒号/汉字时，视为范围符（避开邮箱等极少见场景可接受）
  const converted = protectedDoubles.replace(
    /(?<=[\w.%:\u4e00-\u9fa5])\s*~\s*(?=[\w\u4e00-\u9fa5])/g,
    '～'
  );

  return converted.replace(/\uE000(\d+)\uE001/g, (_, i) => stubs[Number(i)] ?? '');
}

function needsFlankFix(inner: string): boolean {
  const t = inner.trim();
  if (!t) return false;
  return STARTS_PUNCT_OR_SYMBOL.test(t) || ENDS_PUNCT_OR_SYMBOL.test(t);
}

function padMarkers(open: string, inner: string, close: string): string {
  return ` ${open}${inner}${close} `;
}

/** 全角星号 → ASCII，避免模型偶发输出 ＊＊加粗＊＊ */
function normalizeFullwidthAsterisks(segment: string): string {
  return segment.replace(/\uFF0A/g, '*');
}

function rewriteEmphasisOutsideCode(segment: string): string {
  let out = normalizeFullwidthAsterisks(segment);
  // 先于删除线解析：把范围 ~ 换成全角（聊天 ReactMarkdown + 打印 marked 共用）
  out = normalizeRangeTildes(out);

  // 1) 删除线 ~~...~~（GFM；先于 * 处理）
  out = out.replace(/~~((?:(?!~~)[\s\S])+?)~~/g, (full, inner: string) => {
    if (!needsFlankFix(inner)) return full;
    return padMarkers('~~', inner, '~~');
  });

  // 2) 加粗 **...** / __...__
  out = out.replace(/(\*\*|__)((?:(?!\1).)+?)\1/g, (full, marker: string, inner: string) => {
    if (!needsFlankFix(inner)) return full;
    return padMarkers(marker, inner, marker);
  });

  // 3) 斜体 *...*（避开 **）；不处理单下划线，以免误伤 snake_case / 英文词间 _
  out = out.replace(/(?<!\*)\*(?!\*)((?:(?!\*).)+?)(?<!\*)\*(?!\*)/g, (full, inner: string) => {
    if (!needsFlankFix(inner)) return full;
    return padMarkers('*', inner, '*');
  });

  return out;
}

/** 保护代码块与行内 code，其余修复易失败的强调/删除线 */
export function normalizeMarkdownEmphasis(md: string): string {
  if (!md) return md;
  if (!md.includes('*') && !md.includes('_') && !md.includes('~') && !md.includes('\uFF0A')) {
    return md;
  }

  const parts = md.split(/(```[\s\S]*?```|`[^`\n]+`)/g);
  return parts
    .map((part, i) => {
      if (i % 2 === 1) return part;
      return rewriteEmphasisOutsideCode(part);
    })
    .join('')
    .replace(/([^\S\n]){2,}/g, ' ');
}
