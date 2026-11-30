import { useEffect, useRef, useState } from 'react';
import { Check, Download, MessageSquareText, RotateCcw, SquarePen, X } from 'lucide-react';
import type { Notify, ReviewTask } from '../types';
import { downloadCsv } from '../lib/data';
import StatusBadge from '../components/StatusBadge';

type ActionType = 'modify' | 'return';
function ActionDialog({ task, type, onClose, onConfirm }: { task: ReviewTask; type: ActionType; onClose: () => void; onConfirm: (value: string, comment: string) => void }) {
  const [value, setValue] = useState(task.proposed);
  const [comment, setComment] = useState('');
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    const listener = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [onClose]);
  const submit = () => {
    if (type === 'modify' && !value.trim()) { setError('修改后的中文建议不能为空'); return; }
    if (type === 'return' && !comment.trim()) { setError('退回复核时请填写原因'); return; }
    onConfirm(value, comment);
  };
  return <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="small-dialog" role="dialog" aria-modal="true" aria-labelledby="review-action-title">
      <div className="dialog-header"><h2 id="review-action-title">{type === 'modify' ? '修改建议' : '退回复核'}｜{task.entry}</h2><button className="icon-button" onClick={onClose} aria-label="关闭审核对话框"><X size={20} /></button></div>
      <div className="dialog-form">
        {type === 'modify' && <label>修改后的中文建议<textarea ref={inputRef} value={value} onChange={(event) => setValue(event.target.value)} /></label>}
        <label>{type === 'return' ? '退回原因（必填）' : '审核说明'}<textarea ref={type === 'return' ? inputRef : undefined} value={comment} onChange={(event) => setComment(event.target.value)} placeholder={type === 'return' ? '说明需要补充的证据或修改内容' : '可记录修改依据或适用语境'} /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <div className="dialog-footer"><button className="button secondary" onClick={onClose}>取消</button><button className="button primary" onClick={submit}>{type === 'modify' ? '保存本地修改' : '确认退回复核'}</button></div>
    </section>
  </div>;
}

export default function ReviewPage({ tasks, setTasks, resetTasks, notify }: { tasks: ReviewTask[]; setTasks: React.Dispatch<React.SetStateAction<ReviewTask[]>>; resetTasks: () => void; notify: Notify }) {
  const [status, setStatus] = useState('all');
  const [priority, setPriority] = useState('all');
  const [action, setAction] = useState<{ task: ReviewTask; type: ActionType } | null>(null);
  const filtered = tasks.filter((task) => (status === 'all' || task.status === status) && (priority === 'all' || task.priority === priority));
  const update = (taskId: string, next: Partial<ReviewTask>) => setTasks((current) => current.map((task) => task.taskId === taskId ? { ...task, ...next } : task));
  const agree = (task: ReviewTask) => { update(task.taskId, { status: '本地已同意', comment: '' }); notify(`${task.entry} 已标记为“本地已同意”`, 'success'); };
  const exportTasks = () => {
    downloadCsv('WTO_审核队列_本地状态.csv', ['任务ID', '条目ID', '条目', '优先级', '原值', '建议值', '依据', '提示', '本地状态', '来源', '备注'], tasks.map((task) => [task.taskId, task.termId, task.entry, task.priority, task.original, task.proposed, task.basis, task.note, task.status, task.source, task.comment || '']));
    notify(`已导出 ${tasks.length} 条审核任务`, 'success');
  };
  const reset = () => { if (window.confirm('恢复为现有 23 条签批任务？本地上传任务及本地审核状态将被清除。')) { resetTasks(); notify('已恢复现有 23 条签批任务', 'info'); } };
  const counts = {
    pending: tasks.filter((task) => task.status === '待本地确认').length,
    agreed: tasks.filter((task) => task.status === '本地已同意').length,
    modified: tasks.filter((task) => task.status === '本地修改').length,
    returned: tasks.filter((task) => task.status === '本地退回').length,
  };
  return <div className="page-stack">
    <section className="page-heading split-heading"><div><span className="section-label">REVIEW QUEUE</span><h1>把判断留在证据旁边。</h1><p>23 条现有签批任务与本地上传任务统一管理。所有操作仅保存在当前浏览器。</p></div><button className="button secondary" onClick={exportTasks}><Download size={16} />导出审核队列</button></section>
    <div className="notice"><MessageSquareText size={18} /><span><strong>本地演示状态不等于正式批准。</strong> 正式写回仍需项目签发与服务端审计。</span></div>
    <section className="metric-strip"><div><span>待本地确认</span><strong>{counts.pending}</strong></div><div><span>本地已同意</span><strong>{counts.agreed}</strong></div><div><span>本地修改</span><strong>{counts.modified}</strong></div><div><span>本地退回</span><strong>{counts.returned}</strong></div></section>
    <div className="toolbar"><div className="toolbar-filters"><label className="select-label">状态<select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">全部</option><option>待本地确认</option><option>本地已同意</option><option>本地修改</option><option>本地退回</option></select></label><label className="select-label">优先级<select value={priority} onChange={(event) => setPriority(event.target.value)}><option value="all">全部</option><option>P0</option><option>P1</option><option>P2</option><option>导入</option></select></label></div><button className="button ghost" onClick={reset}><RotateCcw size={15} />恢复初始 23 条</button></div>
    <section className="table-shell"><table className="data-table review-table"><thead><tr><th>条目</th><th>原中文候选</th><th>建议值</th><th>优先级／依据</th><th>本地状态</th><th>操作</th></tr></thead><tbody>
      {filtered.map((task) => <tr key={task.taskId}><td><strong>{task.entry}</strong><span className="cell-id">{task.termId}｜{task.source}</span></td><td>{task.original}</td><td>{task.proposed}{task.comment && <span className="cell-note">{task.comment}</span>}</td><td><StatusBadge>{task.priority}</StatusBadge><span className="cell-note">{task.basis}</span></td><td><StatusBadge>{task.status}</StatusBadge></td><td><div className="action-group"><button className="icon-button action-agree" onClick={() => agree(task)} title="本地同意" aria-label={`本地同意 ${task.entry}`}><Check size={17} /></button><button className="icon-button" onClick={() => setAction({ task, type: 'modify' })} title="修改建议" aria-label={`修改 ${task.entry}`}><SquarePen size={17} /></button><button className="icon-button action-return" onClick={() => setAction({ task, type: 'return' })} title="退回复核" aria-label={`退回 ${task.entry}`}><X size={17} /></button></div></td></tr>)}
    </tbody></table>{!filtered.length && <div className="empty-state compact"><h2>当前筛选无任务</h2><button className="button secondary" onClick={() => { setStatus('all'); setPriority('all'); }}>清除筛选</button></div>}</section>
    <div className="result-summary"><span>显示 {filtered.length} / {tasks.length} 条任务</span><span>本地状态自动保存于 localStorage</span></div>
    {action && <ActionDialog task={action.task} type={action.type} onClose={() => setAction(null)} onConfirm={(value, comment) => {
      if (action.type === 'modify') { update(action.task.taskId, { proposed: value.trim(), status: '本地修改', comment }); notify('已保存本地修改', 'success'); }
      else { update(action.task.taskId, { status: '本地退回', comment }); notify('已标记为本地退回', 'info'); }
      setAction(null);
    }} />}
  </div>;
}
