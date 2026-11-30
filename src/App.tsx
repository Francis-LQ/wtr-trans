import { useCallback, useEffect, useRef, useState } from 'react';
import { BookOpenCheck, Bot, CheckSquare, Database, Library, LoaderCircle, Menu, ShieldCheck, Upload, X } from 'lucide-react';
import { loadAppData } from './lib/data';
import type { PageKey, ResourceRecord, ReviewTask, SignoffItem, SourceRecord, Term } from './types';
import SearchPage from './pages/SearchPage';
import ReviewPage from './pages/ReviewPage';
import ImportPage from './pages/ImportPage';
import ResourcesPage from './pages/ResourcesPage';
import AiReviewPage from './pages/AiReviewPage';
import StatusBadge from './components/StatusBadge';
import './App.css';

const NAV: { key: PageKey; label: string; icon: typeof BookOpenCheck }[] = [
  { key: 'search', label: '术语检索', icon: BookOpenCheck },
  { key: 'review', label: '审核队列', icon: CheckSquare },
  { key: 'import', label: '批量导入', icon: Upload },
  { key: 'resources', label: '资源与版本', icon: Library },
  { key: 'ai', label: 'AI 审校预检', icon: Bot },
];
const STORAGE_KEY = 'wto-terminology-review-v1';
function fromSignoff(items: SignoffItem[]): ReviewTask[] {
  return items.map((item) => ({ taskId: `SIGNOFF-${item.id}`, termId: item.id, entry: item.entry, original: item.original, proposed: item.proposed, priority: item.priority, basis: item.basis, note: item.note, status: '待本地确认', source: '现有签发' }));
}

export default function App() {
  const [active, setActive] = useState<PageKey>('search');
  const [terms, setTerms] = useState<Term[]>([]);
  const [legalTerms, setLegalTerms] = useState<Term[]>([]);
  const [sources, setSources] = useState<SourceRecord[]>([]);
  const [resources, setResources] = useState<ResourceRecord[]>([]);
  const [signoff, setSignoff] = useState<SignoffItem[]>([]);
  const [tasks, setTasks] = useState<ReviewTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; tone: string } | null>(null);
  const initialized = useRef(false);
  useEffect(() => {
    loadAppData().then((data) => {
      setTerms(data.terms); setLegalTerms(data.legalTerms); setSources(data.sources); setResources(data.resources); setSignoff(data.signoff);
      let restored: ReviewTask[] | null = null;
      try {
        const stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
          const parsed = JSON.parse(stored);
          if (Array.isArray(parsed)) restored = parsed;
        }
      } catch { /* corrupted local demo state falls back to the reviewed queue */ }
      setTasks(restored || fromSignoff(data.signoff));
      initialized.current = true; setLoading(false);
    }).catch((reason) => { setError(reason instanceof Error ? reason.message : '数据加载失败'); setLoading(false); });
  }, []);
  useEffect(() => {
    if (!initialized.current) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); } catch { /* storage may be disabled; the UI still works in-memory */ }
  }, [tasks]);
  useEffect(() => {
    if (!mobileOpen) return;
    const listener = (event: KeyboardEvent) => { if (event.key === 'Escape') setMobileOpen(false); };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [mobileOpen]);
  const notify = useCallback((message: string, tone: 'success' | 'error' | 'info' = 'info') => setToast({ message, tone }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const navigate = (page: PageKey) => { setActive(page); setMobileOpen(false); window.scrollTo({ top: 0, behavior: 'auto' }); };
  const resetTasks = () => setTasks(fromSignoff(signoff));
  const addTasks = (incoming: ReviewTask[]) => setTasks((current) => {
    const existing = new Set(current.map((item) => item.taskId));
    return [...current, ...incoming.filter((item) => !existing.has(item.taskId))];
  });
  const pageTitle = NAV.find((item) => item.key === active)?.label || '术语检索';
  return <div className="app-shell">
    <header className="topbar">
      <button className="brand" onClick={() => navigate('search')} aria-label="返回术语检索首页"><span className="brand-mark">W</span><span><strong>WTO TERMS</strong><small>贸易术语工作台</small></span></button>
      <div className="topbar-meta"><StatusBadge>本地 MVP</StatusBadge><span>数据快照 2026-11-30</span><span className="nonofficial">非官方术语协作原型</span></div>
      <button className="icon-button mobile-menu-button" onClick={() => setMobileOpen(true)} aria-label="打开导航菜单"><Menu size={22} /></button>
    </header>
    <div className="app-body">
      <aside className="sidebar">
        <div className="sidebar-label">工作区</div>
        <nav aria-label="主导航">{NAV.map((item) => { const Icon = item.icon; return <button key={item.key} className={`nav-item ${active === item.key ? 'active' : ''}`} onClick={() => navigate(item.key)} aria-current={active === item.key ? 'page' : undefined}><Icon size={19} /><span>{item.label}</span>{item.key === 'review' && tasks.filter((task) => task.status === '待本地确认').length > 0 && <span className="nav-count">{tasks.filter((task) => task.status === '待本地确认').length}</span>}</button>; })}</nav>
        <div className="sidebar-bottom"><div><Database size={16} /><span>{terms.length + legalTerms.length} 条可用数据</span></div><div><ShieldCheck size={16} /><span>审核后才允许发布</span></div><p>本地优先 · 证据可追溯<br />专业版与公众版分离</p></div>
      </aside>
      <main className="main-content" aria-label={pageTitle}>
        {loading ? <div className="loading-state"><LoaderCircle className="spin" size={30} /><h1>正在载入术语与证据</h1><p>读取主表、历史候选、来源和审核任务…</p></div> : error ? <div className="empty-state"><X size={28} /><h1>数据加载失败</h1><p>{error}</p><button className="button primary" onClick={() => window.location.reload()}>重新加载</button></div> : <>
          {active === 'search' && <SearchPage terms={terms} legalTerms={legalTerms} sources={sources} notify={notify} />}
          {active === 'review' && <ReviewPage tasks={tasks} setTasks={setTasks} resetTasks={resetTasks} notify={notify} />}
          {active === 'import' && <ImportPage terms={terms} onAddTasks={addTasks} notify={notify} />}
          {active === 'resources' && <ResourcesPage resources={resources} onImport={() => navigate('import')} notify={notify} />}
          {active === 'ai' && <AiReviewPage terms={terms} sources={sources} notify={notify} />}
        </>}
        <footer className="app-footer">WTO 贸易术语工作台 · 本地 MVP · 不表示 WTO 官方中文标准</footer>
      </main>
    </div>
    {mobileOpen && <div className="mobile-nav-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setMobileOpen(false); }}><div className="mobile-nav" role="dialog" aria-modal="true" aria-label="移动导航"><div className="dialog-header"><strong>工作区导航</strong><button className="icon-button" onClick={() => setMobileOpen(false)} aria-label="关闭导航"><X size={20} /></button></div>{NAV.map((item) => { const Icon = item.icon; return <button key={item.key} className={`nav-item ${active === item.key ? 'active' : ''}`} onClick={() => navigate(item.key)}><Icon size={19} />{item.label}</button>; })}</div></div>}
    {toast && <div className={`toast toast-${toast.tone}`} role="status"><span>{toast.message}</span><button className="icon-button" onClick={() => setToast(null)} aria-label="关闭提示"><X size={16} /></button></div>}
  </div>;
}
