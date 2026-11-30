import { useState } from 'react';
import { Bot, CheckCircle2, Copy, Download, FlaskConical, Play, RotateCcw, TriangleAlert } from 'lucide-react';
import type { Notify, Term } from '../types';
import { copyText, downloadCsv } from '../lib/data';
import StatusBadge from '../components/StatusBadge';

interface RuleResult { term: Term; matched: string; status: 'consistent' | 'review'; message: string; }
const SOURCE_EXAMPLE = 'Members shall provide duty-free and quota-free market access to products originating in least-developed countries.';
const TARGET_EXAMPLE = '各成员应为原产于最不发达国家的产品提供免税免配额的市场准入。';
function norm(value: string) { return value.toLowerCase().normalize('NFKC').replace(/[^a-z0-9\u3400-\u9fff]/g, ''); }
function escapeRegExp(value: string) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
export default function AiReviewPage({ terms, notify }: { terms: Term[]; notify: Notify }) {
  const [sourceText, setSourceText] = useState(SOURCE_EXAMPLE);
  const [targetText, setTargetText] = useState(TARGET_EXAMPLE);
  const [results, setResults] = useState<RuleResult[]>([]);
  const [ran, setRan] = useState(false);
  const run = () => {
    const found: RuleResult[] = [];
    for (const term of terms) {
      const abbrMatch = term.abbr.length >= 2 && new RegExp(`\\b${escapeRegExp(term.abbr)}\\b`, 'i').test(sourceText);
      const cleanedEnglish = term.en.replace(/\([^)]*\)/g, ' ').replace(/\[[^\]]*\]/g, ' ').trim();
      const fullMatch = norm(cleanedEnglish).length >= 8 && norm(sourceText).includes(norm(cleanedEnglish));
      if (!abbrMatch && !fullMatch) continue;
      const expected = norm(term.zh.replace(/[《》]/g, ''));
      const consistent = expected.length > 0 && norm(targetText).includes(expected);
      found.push({ term, matched: abbrMatch ? term.abbr : cleanedEnglish, status: consistent ? 'consistent' : 'review', message: consistent ? '中文包含当前建议译法' : `中文未完整包含建议译法“${term.zh}”，请结合语境复核` });
    }
    setResults(found.slice(0, 50)); setRan(true);
    notify(`本地规则预检完成：命中 ${found.length} 个术语`, found.some((item) => item.status === 'review') ? 'info' : 'success');
  };
  const exportResults = () => {
    downloadCsv('WTO_本地规则预检.csv', ['条目ID', '缩略语', '英文命中', '建议中文', '状态', '说明', '证据'], results.map((item) => [item.term.id, item.term.abbr, item.matched, item.term.zh, item.status, item.message, item.term.evidence]));
    notify('预检结果已导出', 'success');
  };
  const apiExample = JSON.stringify({ source_document_id: 'WTR26-EXEC', target_document_id: 'WTR26-EXEC-ZH', rulepack: 'wto-zh-v1', termbase_snapshot: '2026-11-30', requires_human_review: true }, null, 2);
  return <div className="page-stack">
    <section className="page-heading"><span className="section-label">AI-READY REVIEW</span><h1>先让规则找问题，再让 AI 解释。</h1><p>当前为可验证的本地术语规则预检，不调用外部模型，也不把模型输出直接写回术语库。</p></section>
    <div className="notice"><FlaskConical size={18} /><span><strong>演示范围：</strong>识别英文原句中的缩略语／全称，并检查中文是否包含当前建议译法。结果不替代语义审校。</span></div>
    <section className="review-input-grid">
      <label className="input-panel"><span>英文原文</span><textarea value={sourceText} onChange={(event) => setSourceText(event.target.value)} /></label>
      <label className="input-panel"><span>中文译文</span><textarea value={targetText} onChange={(event) => setTargetText(event.target.value)} /></label>
    </section>
    <div className="button-row"><button className="button primary" onClick={run} disabled={!sourceText.trim() || !targetText.trim()}><Play size={16} />运行本地规则预检</button><button className="button ghost" onClick={() => { setSourceText(SOURCE_EXAMPLE); setTargetText(TARGET_EXAMPLE); setResults([]); setRan(false); }}><RotateCcw size={16} />恢复示例</button></div>
    {ran && <section className="rule-results"><div className="toolbar"><div><h2>预检结果</h2><p>命中 {results.length} 个术语｜需复核 {results.filter((item) => item.status === 'review').length} 个</p></div><button className="button secondary" onClick={exportResults} disabled={!results.length}><Download size={16} />导出结果</button></div>
      {results.length ? <div className="table-shell"><table className="data-table"><thead><tr><th>术语</th><th>英文命中</th><th>当前建议中文</th><th>状态</th><th>说明</th></tr></thead><tbody>{results.map((item) => <tr key={item.term.id}><td><strong>{item.term.abbr}</strong><span className="cell-id">{item.term.id}</span></td><td>{item.matched}</td><td>{item.term.zh}</td><td><StatusBadge>{item.status === 'consistent' ? '译法一致' : '需人工复核'}</StatusBadge></td><td>{item.message}</td></tr>)}</tbody></table></div> : <div className="empty-state compact"><CheckCircle2 size={26} /><h2>未识别到库内术语</h2><p>这不代表译文无问题，只表示当前规则没有命中。</p></div>}
    </section>}
    <section className="api-section"><div className="subsection-heading"><Bot size={21} /><div><h2>AI／CAT 接入契约预览</h2><p>后续由服务端执行批量审校；必须返回证据和人工复核状态。</p></div></div><pre><code>{apiExample}</code></pre><div className="button-row"><button className="button secondary" onClick={async () => { try { await copyText(apiExample); notify('接口示例已复制', 'success'); } catch (error) { notify(error instanceof Error ? error.message : '复制失败', 'error'); } }}><Copy size={16} />复制接口示例</button><span className="inline-warning"><TriangleAlert size={15} />当前未连接服务器或 AI 模型</span></div></section>
  </div>;
}
