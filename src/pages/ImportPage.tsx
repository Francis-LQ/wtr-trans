import { useRef, useState } from 'react';
import { AlertCircle, ClipboardPaste, Download, FileSpreadsheet, FileUp, LoaderCircle, Plus, Trash2, UploadCloud } from 'lucide-react';
import type { ImportCandidate, ImportResult, Notify, ReviewTask, Term } from '../types';
import { candidateLabel, matchCandidates, parseBatchText, parseImportFile } from '../lib/importUtils';
import { downloadCsv } from '../lib/data';
import StatusBadge from '../components/StatusBadge';

const EXAMPLE = 'abbr,en,zh,source\nDFQF,"Duty-Free and Quota-Free (DFQF) Market Access",免关税和免配额市场准入,S24;S25\nFVM,Focused Value Method,聚焦价值法,S27';
export default function ImportPage({ terms, onAddTasks, notify }: { terms: Term[]; onAddTasks: (tasks: ReviewTask[]) => void; notify: Notify }) {
  const [candidates, setCandidates] = useState<ImportCandidate[]>([]);
  const [fileInfo, setFileInfo] = useState<ImportResult | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const process = async (file: File) => {
    setBusy(true); setError(''); setCandidates([]); setFileInfo(null);
    try {
      const result = await parseImportFile(file);
      setFileInfo(result);
      setCandidates(matchCandidates(result.rows, terms));
      if (!result.requiresBackend) notify(`已解析 ${result.rows.length} 行并完成匹配`, 'success');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '文件解析失败');
    } finally { setBusy(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  const parseText = () => {
    setError(''); setFileInfo(null);
    try {
      if (!text.trim()) { setError('请先粘贴批量条目'); return; }
      const parsed = parseBatchText(text);
      setCandidates(matchCandidates(parsed, terms));
      notify(`已生成 ${parsed.length} 条导入预览`, 'success');
    } catch (reason) { setError(reason instanceof Error ? reason.message : '文本解析失败'); }
  };
  const toggle = (id: string) => setCandidates((current) => current.map((item) => item.candidateId === id && item.matchStatus !== 'duplicate' ? { ...item, selected: !item.selected } : item));
  const selected = candidates.filter((item) => item.selected && item.matchStatus !== 'duplicate');
  const addSelected = () => {
    const tasks: ReviewTask[] = selected.map((item) => ({ taskId: item.candidateId, termId: item.candidateId, entry: item.abbr || item.en, original: '新增导入候选', proposed: item.zh, priority: '导入', basis: item.source, note: `${item.en}｜${item.message}`, status: '待本地确认', source: '本地上传' }));
    onAddTasks(tasks);
    notify(`已将 ${tasks.length} 条候选加入审核队列`, 'success');
    setCandidates((current) => current.filter((item) => !item.selected));
  };
  const exportPreview = () => {
    downloadCsv('WTO_导入预览.csv', ['候选ID', '缩略语', '英文', '中文', '来源', '匹配状态', '说明'], candidates.map((item) => [item.candidateId, item.abbr, item.en, item.zh, item.source, candidateLabel(item.matchStatus), item.message]));
    notify('导入预览已导出', 'success');
  };
  return <div className="page-stack">
    <section className="page-heading"><span className="section-label">BATCH IMPORT</span><h1>先预览冲突，再进入审核。</h1><p>上传或粘贴只生成候选；系统不会让自动解析结果直接写入主库。</p></section>
    <section className="import-grid">
      <div className="import-column">
        <div className="subsection-heading"><FileUp size={20} /><div><h2>上传文件</h2><p>Excel、CSV、JSON、TBX／TMX 可直接解析。</p></div></div>
        <div className={`drop-zone ${dragging ? 'dragging' : ''}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); const file = event.dataTransfer.files[0]; if (file) void process(file); }}>
          <UploadCloud size={32} /><strong>拖拽文件到此处</strong><span>或从本地选择文件，单次仅处理一个文件</span>
          <label className="button primary">选择文件<input ref={fileRef} type="file" hidden accept=".xlsx,.csv,.tsv,.json,.jsonl,.tbx,.tmx,.txt,.pdf,.docx" onChange={(event) => { const file = event.target.files?.[0]; if (file) void process(file); }} /></label>
        </div>
        <div className="format-note"><strong>PDF／DOCX：</strong>本原型只登记文件；正式上线需接入后台 OCR 和结构解析服务。</div>
      </div>
      <div className="import-column">
        <div className="subsection-heading"><ClipboardPaste size={20} /><div><h2>批量粘贴</h2><p>支持带表头的 CSV／TSV，或无表头的“缩略语，英文，中文，来源”。</p></div></div>
        <textarea className="batch-input" value={text} onChange={(event) => setText(event.target.value)} placeholder="abbr,en,zh,source&#10;FVM,Focused Value Method,聚焦价值法,S27" />
        <div className="button-row"><button className="button primary" onClick={parseText}><ClipboardPaste size={16} />解析批量文本</button><button className="button secondary" onClick={() => setText(EXAMPLE)}>载入示例</button><button className="button ghost" onClick={() => { setText(''); setCandidates([]); setFileInfo(null); setError(''); }}><Trash2 size={16} />清空</button></div>
      </div>
    </section>
    {busy && <div className="notice"><LoaderCircle className="spin" size={18} />正在解析并匹配现有条目…</div>}
    {error && <div className="notice error" role="alert"><AlertCircle size={18} />{error}</div>}
    {fileInfo && <section className="file-receipt"><FileSpreadsheet size={24} /><div><strong>{fileInfo.fileName}</strong><span>{(fileInfo.fileSize / 1024).toFixed(1)} KB｜{fileInfo.fileType || '未知格式'}｜{fileInfo.message}</span></div>{fileInfo.requiresBackend && <StatusBadge>待后台解析</StatusBadge>}</section>}
    {candidates.length > 0 && <section className="preview-section">
      <div className="toolbar"><div><h2>导入预览</h2><p>新增 {candidates.filter((x) => x.matchStatus === 'new').length}｜冲突 {candidates.filter((x) => x.matchStatus === 'conflict').length}｜重复 {candidates.filter((x) => x.matchStatus === 'duplicate').length}｜变体／新义 {candidates.filter((x) => ['variant', 'new_sense'].includes(x.matchStatus)).length}</p></div><div className="button-row"><button className="button secondary" onClick={exportPreview}><Download size={16} />导出预览</button><button className="button primary" disabled={!selected.length} onClick={addSelected}><Plus size={16} />加入审核队列（{selected.length}）</button></div></div>
      <div className="table-shell"><table className="data-table"><thead><tr><th>选择</th><th>缩略语</th><th>英文</th><th>中文</th><th>匹配结果</th><th>说明</th></tr></thead><tbody>{candidates.map((item) => <tr key={item.candidateId}><td><input type="checkbox" checked={item.selected} disabled={item.matchStatus === 'duplicate'} onChange={() => toggle(item.candidateId)} aria-label={`选择 ${item.abbr || item.en}`} /></td><td><strong>{item.abbr || '—'}</strong></td><td>{item.en || '—'}</td><td>{item.zh || '—'}</td><td><StatusBadge>{candidateLabel(item.matchStatus)}</StatusBadge></td><td>{item.message}</td></tr>)}</tbody></table></div>
    </section>}
    {!busy && !candidates.length && !fileInfo && <section className="empty-state compact"><FileSpreadsheet size={28} /><h2>尚无导入预览</h2><p>选择文件或载入批量文本示例，即可检查新增、重复和冲突。</p></section>}
  </div>;
}
