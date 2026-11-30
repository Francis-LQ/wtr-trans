import { useMemo, useState } from 'react';
import { BookCopy, Copy, ExternalLink, FilePlus2, Languages, Library, Link2 } from 'lucide-react';
import type { Notify, ResourceRecord } from '../types';
import { copyText } from '../lib/data';
import StatusBadge from '../components/StatusBadge';

export default function ResourcesPage({ resources, onImport, notify }: { resources: ResourceRecord[]; onImport: () => void; notify: Notify }) {
  const [category, setCategory] = useState('all');
  const [query, setQuery] = useState('');
  const categories = Array.from(new Set(resources.map((item) => item.category)));
  const filtered = useMemo(() => resources.filter((item) => (category === 'all' || item.category === category) && `${item.title} ${item.year} ${item.languages} ${item.status}`.toLowerCase().includes(query.toLowerCase())), [resources, category, query]);
  const copyPath = async (path: string) => {
    try { await copyText(path); notify('资源路径已复制', 'success'); } catch (error) { notify(error instanceof Error ? error.message : '复制失败', 'error'); }
  };
  return <div className="page-stack">
    <section className="page-heading split-heading"><div><span className="section-label">SOURCES & CORPORA</span><h1>每个年度版本，都有自己的证据链。</h1><p>登记 WTR 英中资产、官方语言资源与工具书；不把不同来源和语种混成同一语料库。</p></div><button className="button primary" onClick={onImport}><FilePlus2 size={16} />导入新的双语报告</button></section>
    <div className="notice"><Languages size={18} /><span>WTO 公共三语语料库不含中文；历年 WTR 的中文版本须逐项登记来源，不能推定为官方中文。</span></div>
    <div className="toolbar"><div className="search-box compact"><Library size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="检索年份、报告或资源状态" aria-label="检索资源" /></div><label className="select-label">资源类型<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="all">全部</option>{categories.map((item) => <option key={item}>{item}</option>)}</select></label></div>
    <section className="resource-list">{filtered.map((resource) => <article className="resource-row" key={resource.id}>
      <div className="resource-icon">{resource.category === 'WTR双语资产' ? <BookCopy size={22} /> : resource.category === '工具书' ? <Library size={22} /> : <Link2 size={22} />}</div>
      <div className="resource-main"><div className="resource-title"><span className="resource-year">{resource.year}</span><h2>{resource.title}</h2></div><div className="badge-row"><StatusBadge>{resource.languages}</StatusBadge><StatusBadge>{resource.status}</StatusBadge></div><p>{resource.stats}</p><p className="muted-text">{resource.notes}</p></div>
      <div className="resource-actions">{resource.url && <a className="button secondary" href={resource.url} target="_blank" rel="noreferrer">官方来源<ExternalLink size={15} /></a>}{resource.path && <button className="button ghost" onClick={() => void copyPath(resource.path)}><Copy size={15} />复制本地路径</button>}</div>
    </article>)}</section>
    {!filtered.length && <section className="empty-state compact"><h2>没有匹配资源</h2><button className="button secondary" onClick={() => { setCategory('all'); setQuery(''); }}>清除筛选</button></section>}
    <section className="workflow-section"><h2>年度增量处理接口</h2><div className="workflow-steps"><div><strong>01</strong><span>登记英文、中文版本与译文来源</span></div><div><strong>02</strong><span>优先复用 TMX／对齐资产</span></div><div><strong>03</strong><span>生成新增、改名和用法变化候选</span></div><div><strong>04</strong><span>审核后发布年度术语增量包</span></div></div></section>
  </div>;
}
