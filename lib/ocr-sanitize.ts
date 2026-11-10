/**
 * Vision OCR 偶发把指令复述 / 思维链写进 content。
 * 清洗后只保留病历正文，避免污染标题、检索与会诊上下文。
 */

const LEAK_MARKERS =
  /我们需要回答用户|需要提取图片文字|需要仔细读图|按原文排列|只输出提取文本|图片有蓝色背景|需要确认细节|让我们放大|需要判断|需要按原文|需要确保不添加|可以保留换行|不要额外解释|文本内容大概|你是医学病历|OCR 助手|注意原文中有|查看图片|图像分辨率|我会提供文本/;

const CLINICAL_START = /患者[，,：:\s]|姓名[：:]\s*|主诉[：:]|既往史[：:]|拟行.{0,12}术/;

const COT_CUT =
  /\n\s*(?:需要确认|需要按原文|需要确保|需要仔细|让我们|注意第一行|可以按图片|我们需要回答|需要判断|注意标点|可以复制|最后不添加|是否用全角)/;

/** 判断文本是否像被思维链污染的 OCR 结果 */
export function looksLikeOcrLeak(text: string): boolean {
  return LEAK_MARKERS.test(text);
}

/**
 * 清洗 OCR 原始输出：去掉指令回声与思维链，尽量保留病例可见正文。
 */
export function sanitizeOcrText(raw: string): string {
  let t = (raw || '').replace(/\r\n/g, '\n').trim();
  if (!t) return '';

  t = t
    .replace(/```[\s\S]*?```/g, (block) => {
      // 保留代码块内正文极少见；OCR 场景直接去掉围栏标记
      return block.replace(/^```\w*\n?/, '').replace(/\n?```$/, '');
    })
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<\/?think>/gi, '')
    .trim();

  if (!looksLikeOcrLeak(t)) {
    return collapseBlank(t);
  }

  const start = t.search(CLINICAL_START);
  if (start >= 0) {
    let body = t.slice(start);
    const cut = body.search(COT_CUT);
    if (cut >= 40) body = body.slice(0, cut);
    // 去掉尾部残留分析句
    body = body
      .split('\n')
      .filter((line) => !LEAK_MARKERS.test(line))
      .join('\n');
    return collapseBlank(body);
  }

  // 无明确病例起点：丢掉明显指令/分析行，保留其余
  const kept = t
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !LEAK_MARKERS.test(l) && !/^[-*•]\s*模式：/.test(l))
    .join('\n');
  return collapseBlank(kept || t);
}

function collapseBlank(s: string): string {
  return s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
