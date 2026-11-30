import { useEffect, useRef } from 'react';
import { BookOpen, Check, Copy, ExternalLink, FileText, X } from 'lucide-react';
import type { Notify, SourceRecord, Term } from '../types';
import { copyText } from '../lib/data';
import StatusBadge from './StatusBadge';

export default function TermDetail({ term, sources, onClose, notify }: { term: Term; sources: SourceRecord[]; onClose: () => void; notify: Notify }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    closeRef.current?.focus();
    const listener = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [onClose]);
  const copyEntry = async () => {
    try {
      await copyText(`${term.abbr}\n${term.en}\n${term.zh}\n${term.id}`);
      notify('词条已复制', 'success');
    } catch (error) {
      notify(error instanceof Error ? error.message : '复制失败', 'error');
    }
  };
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="term-dialog" role="dialog" aria-modal="true" aria-labelledby="term-dialog-title">
        <div className="dialog-header">
          <div>
            <span className="section-label">TERM EVIDENCE</span>
            <h2 id="term-dialog-title">{term.abbr || '术语详情'}</h2>
          </div>
          <button ref={closeRef} className="icon-button" onClick={onClose} aria-label="关闭词条详情"><X size={20} /></button>
        </div>
        <div className="term-dialog-body">
          <div className="term-title-block">
            <div><span>英文全称</span><strong>{term.en}</strong></div>
            <div><span>中文候选</span><strong>{term.zh || '暂无中文候选'}</strong></div>
          </div>
          <div className="badge-row">
            <StatusBadge>{term.kind === 'legal_ocr' ? 'OCR历史候选' : term.reviewed ? '专业复核完成' : '候选条目'}</StatusBadge>
            <StatusBadge>{term.version}</StatusBadge>
            {term.domain && <StatusBadge>{term.domain}</StatusBadge>}
          </div>
          <dl className="detail-list">
            <div><dt>条目 ID</dt><dd>{term.id}</dd></div>
            <div><dt>原书页码</dt><dd>{term.page || '未标注'}{term.entryPage ? `；正文页码原文 ${term.entryPage}` : ''}</dd></div>
            <div><dt>中文依据</dt><dd>{term.basis || '未标注'}</dd></div>
          </dl>
          <section className="evidence-block">
            <h3><BookOpen size={17} />证据定位</h3>
            <p>{term.evidence || '当前条目暂无额外证据定位；请回查原工作簿。'}</p>
          </section>
          {term.notes && <section className="evidence-block"><h3><FileText size={17} />使用与审核提示</h3><p>{term.notes}</p></section>}
          <section>
            <h3 className="source-heading">来源（{term.sourceIds.length}）</h3>
            <div className="source-list">
              {term.sourceIds.map((id) => {
                const source = sources.find((item) => item.source_id === id);
                if (!source) return <div className="source-item" key={id}><strong>{id}</strong><span>来源元数据未找到</span></div>;
                return <div className="source-item" key={id}>
                  <div><strong>{id}｜{source['Source Name']}</strong><span>{source['限制/注意事项']}</span></div>
                  {source['Source URL'] ? <a href={source['Source URL']} target="_blank" rel="noreferrer">访问来源 <ExternalLink size={14} /></a> : <span className="local-source">本地文件</span>}
                </div>;
              })}
            </div>
          </section>
        </div>
        <div className="dialog-footer">
          <button className="button secondary" onClick={copyEntry}><Copy size={16} />复制词条</button>
          <button className="button primary" onClick={onClose}><Check size={16} />完成回查</button>
        </div>
      </section>
    </div>
  );
}
