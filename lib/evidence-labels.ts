import type { EvidenceCheck } from './types';

export function draftReviewNotice(count: number) {
  return `以下为待核对草稿。自动复核提出 ${count} 条意见，原文尚未修改，请勿直接用于临床决策。`;
}

export const evidenceLabels: Record<EvidenceCheck['status'], string> = {
  direct: '已核对',
  partial: '仅部分支持',
  excerpt: '仅摘要或摘录支持',
  conflict: '与所引资料冲突',
  unknown: '待核实',
};

export const evidenceBasisLabels: Record<EvidenceCheck['basis'], string> = {
  pdf: '文献原文',
  abstract: '文献摘要',
  snippet: '检索摘录',
  none: '未定位到引句',
};
