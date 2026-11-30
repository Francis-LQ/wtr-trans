import type { CSSProperties } from 'react';

export default function StatusBadge({ children, tone, style }: { children: React.ReactNode; tone?: string; style?: CSSProperties }) {
  const value = String(children);
  const inferred = tone || (
    value.includes('退回') || value.includes('疑误') || value.includes('冲突') ? 'red' :
    value.includes('OCR') || value.includes('待') || value.includes('候选') ? 'amber' :
    value.includes('同意') || value.includes('批准') || value.includes('复核完成') ? 'green' : 'slate'
  );
  return <span className={`status-badge status-${inferred}`} style={style}>{children}</span>;
}
