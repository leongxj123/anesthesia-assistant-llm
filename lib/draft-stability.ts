/**
 * 草稿稳定性：生成完成后的临床正文不得被复核/补检流程改写。
 * 仅允许插入划线符 ⟪⟫；去掉划线后须与复核前逐字一致。
 */

export function stripFactCheckMarks(text: string): string {
  return (text || '').replace(/⟪([^⟫]*)⟫/g, '$1');
}

/** 去掉划线后的正文；用于断言「复核未改稿」 */
export function draftWithoutAnnotations(text: string): string {
  return stripFactCheckMarks(text);
}

/**
 * 复核/标注后正文是否仍等于原稿（允许仅增加 ⟪⟫）。
 * prune 重编号会改 [参考文献 k]，不在本函数范围内。
 */
export function isDraftProsePreserved(before: string, afterAnnotated: string): boolean {
  return draftWithoutAnnotations(afterAnnotated) === before;
}

/**
 * 模拟「生成后 → 复核划线」管线的纯函数步骤（不含 LLM）。
 * 供测试锁定：annotate 不得改动非划线字符。
 */
export function applyReviewAnnotationsOnly(
  draft: string,
  annotate: (content: string) => string
): { before: string; after: string; preserved: boolean } {
  const before = draft;
  const after = annotate(before);
  return { before, after, preserved: isDraftProsePreserved(before, after) };
}
