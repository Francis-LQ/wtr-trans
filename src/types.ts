export type PageKey = 'search' | 'review' | 'import' | 'resources' | 'ai';

export interface Term {
  id: string;
  abbr: string;
  en: string;
  zh: string;
  kind: 'abbreviation' | 'legal_ocr';
  status: string;
  version: string;
  page?: number | string;
  entryPage?: string;
  domain?: string;
  sourceIds: string[];
  evidence: string;
  notes: string;
  basis: string;
  reviewed: boolean;
}

export interface SourceRecord {
  source_id: string;
  'Source Name': string;
  'Source URL': string;
  本地路径: string;
  '覆盖/已核事实': string;
  本库用途: string;
  '限制/注意事项': string;
  访问或整理日期: string;
}

export interface SignoffItem {
  id: string;
  priority: 'P0' | 'P1' | 'P2';
  entry: string;
  en: string;
  original: string;
  proposed: string;
  note: string;
  basis: string;
  decision: string;
}

export interface ReviewTask {
  taskId: string;
  termId: string;
  entry: string;
  original: string;
  proposed: string;
  priority: string;
  basis: string;
  note: string;
  status: '待本地确认' | '本地已同意' | '本地修改' | '本地退回';
  source: '现有签发' | '本地上传';
  comment?: string;
}

export interface ResourceRecord {
  id: string;
  title: string;
  year: string;
  category: string;
  languages: string;
  status: string;
  path: string;
  url: string;
  stats: string;
  notes: string;
}

export interface ImportCandidate {
  candidateId: string;
  abbr: string;
  en: string;
  zh: string;
  source: string;
  matchStatus: 'new' | 'duplicate' | 'conflict' | 'new_sense' | 'variant';
  selected: boolean;
  message: string;
}

export type ParsedImportRow = Omit<ImportCandidate, 'candidateId' | 'matchStatus' | 'selected' | 'message'>;

export interface ImportResult {
  fileName: string;
  fileSize: number;
  fileType: string;
  rows: ParsedImportRow[];
  requiresBackend: boolean;
  message: string;
}

export type Notify = (message: string, tone?: 'success' | 'error' | 'info') => void;
