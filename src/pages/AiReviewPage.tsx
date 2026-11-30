import { useRef, useState } from 'react';
import { BookOpen, Bot, CheckCircle2, Copy, Download, FlaskConical, KeyRound, ListOrdered, LoaderCircle, Play, RotateCcw, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { Notify, SourceRecord, Term } from '../types';
import { copyText, downloadCsv } from '../lib/data';
import { requestLocalRerank, selectRerankCandidates, type RerankResponse } from '../lib/rerank';
import StatusBadge from '../components/StatusBadge';
import TermDetail from '../components/TermDetail';
import './AiReviewPage.css';

interface RuleResult { term: Term; matched: string; status: 'consistent' | 'review'; message: string; }
interface EvidenceResult { term: Term; score: number; }

const SOURCE_EXAMPLE = 'Members shall provide duty-free and quota-free market access to products originating in least-developed countries.';
const TARGET_EXAMPLE = '各成员应为原产于最不发达国家的产品提供免税免配额的市场准入。';

function norm(value: string) { return value.toLowerCase().normalize('NFKC').replace(/[^a-z0-9\u3400-\u9fff]/g, ''); }
function escapeRegExp(value: string) { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

export default function AiReviewPage({ terms, sources, notify }: { terms: Term[]; sources: SourceRecord[]; notify: Notify }) {
  const [sourceText, setSourceText] = useState(SOURCE_EXAMPLE);
  const [targetText, setTargetText] = useState(TARGET_EXAMPLE);
  const [results, setResults] = useState<RuleResult[]>([]);
  const [ran, setRan] = useState(false);
  const [accessToken, setAccessToken] = useState('');
  const [evidenceResults, setEvidenceResults] = useState<EvidenceResult[]>([]);
  const [rerankMeta, setRerankMeta] = useState<RerankResponse | null>(null);
  const [rerankLoading, setRerankLoading] = useState(false);
  const [rerankError, setRerankError] = useState('');
  const [rerankRan, setRerankRan] = useState(false);
  const [selectedTerm, setSelectedTerm] = useState<Term | null>(null);
  const runId = useRef(0);
  const localRerankEnabled = import.meta.env.DEV;

  const updateSource = (value: string) => {
    runId.current += 1;
    setSourceText(value);
    setEvidenceResults([]);
    setRerankMeta(null);
    setRerankError('');
    setRerankRan(false);
  };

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
    setResults(found.slice(0, 50));
    setRan(true);
    notify(`本地规则预检完成：命中 ${found.length} 个术语`, found.some((item) => item.status === 'review') ? 'info' : 'success');
  };

  const runRerank = async () => {
    const candidates = selectRerankCandidates(terms, sourceText, 12);
    if (!candidates.length) {
      setRerankError('本地候选召回为 0；请缩短原文或先使用术语检索确认关键词');
      setRerankRan(true);
      return;
    }
    const currentRun = ++runId.current;
    setRerankLoading(true);
    setRerankError('');
    setRerankRan(false);
    try {
      const response = await requestLocalRerank({ query: sourceText, candidates, topN: 5, accessToken });
      const byId = new Map(terms.map((term) => [term.id, term]));
      const ranked = response.results.map((result) => {
        const term = byId.get(result.id);
        if (!term) throw new Error(`无法回查词条 ${result.id}，结果已阻止显示`);
        return { term, score: result.relevance_score };
      });
      if (currentRun !== runId.current) return;
      setEvidenceResults(ranked);
      setRerankMeta(response);
      setRerankRan(true);
      notify(`Pro 证据重排完成：返回 ${ranked.length} 条可追溯术语`, 'success');
    } catch (error) {
      if (currentRun !== runId.current) return;
      const message = error instanceof Error ? error.message : '重排序失败';
      setRerankError(message);
      setRerankRan(true);
      notify(message, 'error');
    } finally {
      if (currentRun === runId.current) setRerankLoading(false);
    }
  };

  const exportResults = () => {
    downloadCsv('WTO_本地规则预检.csv', ['条目ID', '缩略语', '英文命中', '建议中文', '状态', '说明', '证据'], results.map((item) => [item.term.id, item.term.abbr, item.matched, item.term.zh, item.status, item.message, item.term.evidence]));
    notify('预检结果已导出', 'success');
  };

  const apiExample = JSON.stringify({ source_document_id: 'WTR26-EXEC', target_document_id: 'WTR26-EXEC-ZH', rulepack: 'wto-zh-v1', termbase_snapshot: '2026-11-30', requires_human_review: true }, null, 2);

  return <div className="page-stack">
    <section className="page-heading"><span className="section-label">AI-READY REVIEW</span><h1>先让规则找问题，再让 AI 找证据。</h1><p>本地规则预检始终可用；本地专业版可主动调用 Pro 重排序。任何模型结果都不会直接写回术语库。</p></section>
    <div className="notice"><FlaskConical size={18} /><span><strong>双轨预检：</strong>规则预检不调用外部模型；Pro 重排只在点击后运行，用于发现语义相关证据，不替代专业审校。</span></div>
    <section className="review-input-grid">
      <label className="input-panel"><span>英文原文</span><textarea value={sourceText} onChange={(event) => updateSource(event.target.value)} /></label>
      <label className="input-panel"><span>中文译文</span><textarea value={targetText} onChange={(event) => setTargetText(event.target.value)} /></label>
    </section>
    <div className="button-row"><button className="button primary" onClick={run} disabled={!sourceText.trim() || !targetText.trim()}><Play size={16} />运行本地规则预检</button><button className="button ghost" onClick={() => { updateSource(SOURCE_EXAMPLE); setTargetText(TARGET_EXAMPLE); setResults([]); setRan(false); }}><RotateCcw size={16} />恢复示例</button></div>
    {ran && <section className="rule-results"><div className="toolbar"><div><h2>预检结果</h2><p>命中 {results.length} 个术语｜需复核 {results.filter((item) => item.status === 'review').length} 个</p></div><button className="button secondary" onClick={exportResults} disabled={!results.length}><Download size={16} />导出结果</button></div>
      {results.length ? <div className="table-shell"><table className="data-table"><thead><tr><th>术语</th><th>英文命中</th><th>当前建议中文</th><th>状态</th><th>说明</th></tr></thead><tbody>{results.map((item) => <tr key={item.term.id}><td><strong>{item.term.abbr}</strong><span className="cell-id">{item.term.id}</span></td><td>{item.matched}</td><td>{item.term.zh}</td><td><StatusBadge>{item.status === 'consistent' ? '译法一致' : '需人工复核'}</StatusBadge></td><td>{item.message}</td></tr>)}</tbody></table></div> : <div className="empty-state compact"><CheckCircle2 size={26} /><h2>未识别到库内术语</h2><p>这不代表译文无问题，只表示当前规则没有命中。</p></div>}
    </section>}

    <section className="api-section rerank-section">
      <div className="subsection-heading"><ListOrdered size={21} /><div><h2>Pro 语义证据重排</h2><p>本地生成 12 条以内候选，按语义相关性排序，再回查本地证据。</p></div></div>
      {localRerankEnabled ? <>
        <div className="notice"><ShieldCheck size={18} /><span>英文原文与候选术语会发送至硅基流动；<strong>中文译文框不会上传</strong>。硅基流动密钥仅由本机服务读取，网页令牌不写入本地存储。</span></div>
        <div className="rerank-controls">
          <label className="rerank-token"><span>本地访问令牌</span><div className="rerank-input"><KeyRound size={17} /><input type="password" value={accessToken} onChange={(event) => setAccessToken(event.target.value)} placeholder="复制 .env.local 中的 WTR_API_ACCESS_TOKEN" aria-label="本地访问令牌" autoComplete="off" disabled={rerankLoading} /></div></label>
          <button className="button secondary" onClick={runRerank} disabled={rerankLoading || !sourceText.trim() || !accessToken.trim()}>{rerankLoading ? <LoaderCircle className="spin" size={16} /> : <ListOrdered size={16} />}{rerankLoading ? '正在重排证据…' : '运行 Pro 证据重排'}</button>
        </div>
        <p className="format-note">令牌仅保存在当前页面内存，刷新后清空；单次查询最多 2,000 字符。</p>
        {rerankError && <div className="notice error" role="alert"><TriangleAlert size={18} /><span>{rerankError}</span></div>}
        {rerankRan && !rerankLoading && !rerankError && evidenceResults.length > 0 && <div className="rule-results">
          <div className="toolbar"><div><h2>重排证据</h2><p>{rerankMeta?.model}｜返回 {evidenceResults.length} 条</p></div></div>
          <div className="table-shell"><table className="data-table rerank-table"><thead><tr><th>术语</th><th>英文与中文</th><th>相关性</th><th>状态与来源</th><th>操作</th></tr></thead><tbody>{evidenceResults.map((item) => <tr key={item.term.id}>
            <td><button className="term-link" onClick={() => setSelectedTerm(item.term)}>{item.term.abbr || '—'}</button><span className="cell-id">{item.term.id}</span></td>
            <td><strong>{item.term.en}</strong><span className="cell-note">{item.term.zh || '暂无中文候选'}</span></td>
            <td><strong className="score-value">{item.score.toFixed(4)}</strong></td>
            <td><div className="badge-cell"><StatusBadge>{item.term.reviewed ? '专业复核完成' : '候选条目'}</StatusBadge><span>{item.term.sourceIds.join(' · ') || '无来源 ID'}</span></div></td>
            <td><button className="button small secondary" onClick={() => setSelectedTerm(item.term)}><BookOpen size={15} />证据</button></td>
          </tr>)}</tbody></table></div>
          {rerankMeta && <details className="trace-details"><summary>请求与追踪信息</summary><dl><div><dt>请求 ID</dt><dd>{rerankMeta.request_id || '未返回'}</dd></div><div><dt>追踪 ID</dt><dd>{rerankMeta.trace_id || '未返回'}</dd></div><div><dt>Token 用量</dt><dd>{JSON.stringify(rerankMeta.meta?.tokens || {})}</dd></div></dl></details>}
        </div>}
      </> : <div className="notice"><TriangleAlert size={18} /><span>当前为公开静态版，未启用外部模型。请在本机运行 <code>npm run dev</code> 使用 Pro 证据重排。</span></div>}
    </section>

    <section className="api-section"><div className="subsection-heading"><Bot size={21} /><div><h2>AI／CAT 接入契约预览</h2><p>后续由服务端执行批量审校；必须返回证据和人工复核状态。</p></div></div><pre><code>{apiExample}</code></pre><div className="button-row"><button className="button secondary" onClick={async () => { try { await copyText(apiExample); notify('接口示例已复制', 'success'); } catch (error) { notify(error instanceof Error ? error.message : '复制失败', 'error'); } }}><Copy size={16} />复制接口示例</button><span className="inline-warning"><TriangleAlert size={15} />{localRerankEnabled ? '本地重排已可用；翻译生成模型尚未连接' : '当前公开版未连接服务器或 AI 模型'}</span></div></section>
    {selectedTerm && <TermDetail term={selectedTerm} sources={sources} onClose={() => setSelectedTerm(null)} notify={notify} />}
  </div>;
}
