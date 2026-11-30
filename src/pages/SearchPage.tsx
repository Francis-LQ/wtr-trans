import { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Download, Search, X } from 'lucide-react';
import type { Notify, SourceRecord, Term } from '../types';
import { downloadCsv } from '../lib/data';
import StatusBadge from '../components/StatusBadge';
import TermDetail from '../components/TermDetail';

const PAGE_SIZE = 20;
function norm(value: unknown) { return String(value ?? '').toLowerCase().normalize('NFKC').trim(); }
function rank(term: Term, query: string) {
  if (!query) return 1;
  const q = norm(query);
  const abbr = norm(term.abbr);
  const en = norm(term.en);
  const zh = norm(term.zh);
  if (abbr === q || norm(term.id) === q) return 100;
  if (en === q || zh === q) return 95;
  if (abbr.startsWith(q)) return 85;
  if (en.startsWith(q) || zh.startsWith(q)) return 75;
  if (`${abbr} ${en} ${zh} ${term.id} ${term.version} ${term.domain || ''}`.includes(q)) return 50;
  return 0;
}

export default function SearchPage({ terms, legalTerms, sources, notify }: { terms: Term[]; legalTerms: Term[]; sources: SourceRecord[]; notify: Notify }) {
  const [query, setQuery] = useState('');
  const [includeLegal, setIncludeLegal] = useState(false);
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Term | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key === '/' && !['INPUT', 'TEXTAREA'].includes(target.tagName)) {
        event.preventDefault(); inputRef.current?.focus();
      }
      if (event.key === 'Escape' && document.activeElement === inputRef.current) setQuery('');
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
  useEffect(() => setPage(1), [query, includeLegal, status]);
  const filtered = useMemo(() => {
    let data = includeLegal ? [...terms, ...legalTerms] : terms;
    if (status === 'reviewed') data = data.filter((term) => term.reviewed);
    if (status === 'candidate') data = data.filter((term) => term.kind === 'abbreviation' && !term.reviewed);
    if (status === 'legal') data = data.filter((term) => term.kind === 'legal_ocr');
    return data.map((term) => ({ term, score: rank(term, query) })).filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score || a.term.abbr.localeCompare(b.term.abbr) || a.term.id.localeCompare(b.term.id)).map((item) => item.term);
  }, [terms, legalTerms, includeLegal, status, query]);
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const exportResults = () => {
    downloadCsv('WTO_术语检索结果.csv', ['ID', '缩略语', '英文', '中文', '状态', '版本', '页码', '来源'], filtered.map((term) => [term.id, term.abbr, term.en, term.zh, term.status, term.version, term.page, term.sourceIds.join(';')]));
    notify(`已导出 ${filtered.length} 条检索结果`, 'success');
  };
  return <div className="page-stack">
    <section className="page-heading split-heading">
      <div><span className="section-label">TERM SEARCH</span><h1>查术语，也查证据。</h1><p>统一检索英文、中文、缩略语与条目 ID；默认排除大辞典 OCR 历史候选。</p></div>
      <button className="button secondary" onClick={exportResults} disabled={!filtered.length}><Download size={16} />导出当前结果</button>
    </section>
    <section className="search-panel">
      <div className="search-box"><Search size={20} /><input ref={inputRef} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="输入 DFQF、CPTPP、中文译名或 AB0185…" aria-label="检索术语" />{query && <button className="icon-button" onClick={() => setQuery('')} aria-label="清空检索"><X size={17} /></button>}<kbd>/</kbd></div>
      <div className="filter-row">
        <label className="checkbox-label"><input type="checkbox" checked={includeLegal} onChange={(event) => setIncludeLegal(event.target.checked)} />纳入 4,437 条大辞典 OCR 候选</label>
        <label className="select-label">状态<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">全部状态</option><option value="reviewed">专业复核完成</option><option value="candidate">其他缩略语候选</option><option value="legal">仅大辞典 OCR 候选</option></select></label>
      </div>
    </section>
    <div className="result-summary"><span><strong>{filtered.length.toLocaleString()}</strong> 条结果</span><span>主表 {terms.length} 条｜来源 {sources.length} 项｜当前第 {currentPage} / {totalPages} 页</span></div>
    {visible.length ? <section className="table-shell">
      <table className="data-table search-table"><thead><tr><th>缩略语</th><th>英文全称</th><th>中文候选</th><th>状态与版本</th><th>页码</th><th>操作</th></tr></thead>
        <tbody>{visible.map((term) => <tr key={term.id} onClick={() => setSelected(term)}>
          <td><button className="term-link" onClick={() => setSelected(term)}>{term.abbr || '—'}</button><span className="cell-id">{term.id}</span></td>
          <td>{term.en}</td><td className="zh-cell">{term.zh || '—'}</td>
          <td><div className="badge-cell"><StatusBadge>{term.kind === 'legal_ocr' ? 'OCR历史候选' : term.reviewed ? '专业复核完成' : '候选条目'}</StatusBadge><span>{term.version}</span></div></td>
          <td>{term.page || '—'}</td><td><button className="button small secondary" onClick={(event) => { event.stopPropagation(); setSelected(term); }}><BookOpen size={15} />证据</button></td>
        </tr>)}</tbody></table>
    </section> : <section className="empty-state"><Search size={28} /><h2>没有匹配条目</h2><p>尝试缩短关键词，或纳入大辞典 OCR 候选。</p><button className="button secondary" onClick={() => { setQuery(''); setStatus('all'); setIncludeLegal(true); }}>清除筛选并纳入历史库</button></section>}
    <div className="pagination"><button className="button secondary" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={16} />上一页</button><span>第 {currentPage} 页，共 {totalPages} 页</span><button className="button secondary" disabled={currentPage >= totalPages} onClick={() => setPage(currentPage + 1)}>下一页<ChevronRight size={16} /></button></div>
    {selected && <TermDetail term={selected} sources={sources} onClose={() => setSelected(null)} notify={notify} />}
  </div>;
}
