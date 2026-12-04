export const RISK_TAG_LABELS: Record<string, string> = {
  non_dialogue: '非对白内容',
  lyrics: '歌词/吟唱',
  formatting_tokens: '格式标记密集',
  repeated_short_lines: '短句重复较多',
  punctuation_heavy: '符号密集',
  speaker_labels: '说话人标签',
  mixed_language: '多语言混杂',
  long_lines: '长句较多'
}

export const RESPONSE_ISSUE_LABELS: Record<string, string> = {
  empty: '空响应',
  refusal: '疑似拒答',
  filtered: '已被过滤',
  structured: '结构化输出',
  plain: '文本输出(正常)'
}

export function riskTagLabel(tag: string) {
  return RISK_TAG_LABELS[tag] || tag
}

export function responseIssueLabel(issue: string) {
  return RESPONSE_ISSUE_LABELS[issue] || issue
}
