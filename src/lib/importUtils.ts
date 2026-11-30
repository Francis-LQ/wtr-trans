import Papa from 'papaparse';
import readXlsxFile from 'read-excel-file/browser';
import type { ImportCandidate, ImportResult, Term } from '../types';

const FIELD_MAP = {
  abbr: ['abbr','abbreviation','缩略语','缩写','abbreviation'.toLowerCase()],
  en: ['en','en_term','en_full','英文','英文全称','英文规范候选','English','英文原文_OCR'],
  zh: ['zh','zh_term','zh_full','中文','中文全称','中文规范候选','推荐中文','中文补译/候选'],
  source: ['source','source_id','source_ids','Source ID','来源','依据','来源定位'],
};

function normalized(value: unknown): string {
  return String(value ?? '').toLowerCase().normalize('NFKC').replace(/[^a-z0-9\u3400-\u9fff]/g, '');
}
function clean(value: unknown): string { return String(value ?? '').trim(); }
function field(record: Record<string, unknown>, names: string[]): unknown {
  const keys = Object.keys(record);
  for (const name of names) {
    const key = keys.find((item) => item.trim().toLowerCase() === name.toLowerCase());
    if (key) return record[key];
  }
  return '';
}
function mapRecord(record: Record<string, unknown>, fallbackSource: string): Omit<ImportCandidate, 'candidateId' | 'matchStatus' | 'selected' | 'message'> {
  return {
    abbr: clean(field(record, FIELD_MAP.abbr)),
    en: clean(field(record, FIELD_MAP.en)),
    zh: clean(field(record, FIELD_MAP.zh)),
    source: clean(field(record, FIELD_MAP.source)) || fallbackSource,
  };
}
function rowsToRecords(rows: unknown[][]): Record<string, unknown>[] {
  if (!rows.length) return [];
  const first = rows[0].map(clean);
  const known = first.some((value) => [...FIELD_MAP.abbr, ...FIELD_MAP.en, ...FIELD_MAP.zh].some((key) => value.toLowerCase() === key.toLowerCase()));
  if (known) {
    return rows.slice(1).map((row) => Object.fromEntries(first.map((key, index) => [key || `column_${index + 1}`, row[index] ?? ''])));
  }
  return rows.map((row) => ({ abbr: row[0], en: row[1], zh: row[2], source: row[3] }));
}
function parseDelimited(text: string): Record<string, unknown>[] {
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: true });
  if (parsed.errors.length && !parsed.data.length) throw new Error(parsed.errors[0].message);
  return rowsToRecords(parsed.data);
}
function parseJson(text: string): Record<string, unknown>[] {
  const data = JSON.parse(text);
  if (Array.isArray(data)) return data;
  for (const key of ['terms', 'rows', 'items', 'data']) {
    if (Array.isArray(data?.[key])) return data[key];
  }
  throw new Error('JSON 应为数组，或包含 terms／rows／items／data 数组');
}
function xmlDocument(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('XML 格式无法解析');
  return doc;
}
function parseTbx(text: string): Record<string, unknown>[] {
  const doc = xmlDocument(text);
  return Array.from(doc.getElementsByTagName('termEntry')).map((entry) => {
    const result: Record<string, unknown> = { source: entry.getElementsByTagName('admin')[0]?.textContent || 'TBX导入' };
    for (const langSet of Array.from(entry.getElementsByTagName('langSet'))) {
      const lang = langSet.getAttribute('xml:lang') || langSet.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang') || '';
      const term = langSet.getElementsByTagName('term')[0]?.textContent || '';
      if (lang.toLowerCase().startsWith('zh')) result.zh = term;
      else if (lang.toLowerCase().startsWith('en')) result.en = term;
    }
    return result;
  });
}
function parseTmx(text: string): Record<string, unknown>[] {
  const doc = xmlDocument(text);
  return Array.from(doc.getElementsByTagName('tu')).map((unit) => {
    const result: Record<string, unknown> = { source: 'TMX导入' };
    for (const tuv of Array.from(unit.getElementsByTagName('tuv'))) {
      const lang = tuv.getAttribute('xml:lang') || tuv.getAttributeNS('http://www.w3.org/XML/1998/namespace', 'lang') || '';
      const textValue = tuv.getElementsByTagName('seg')[0]?.textContent || '';
      if (lang.toLowerCase().startsWith('zh')) result.zh = textValue;
      else if (lang.toLowerCase().startsWith('en')) result.en = textValue;
    }
    return result;
  });
}

export async function parseImportFile(file: File): Promise<ImportResult> {
  const extension = file.name.split('.').pop()?.toLowerCase() || '';
  const base = { fileName: file.name, fileSize: file.size, fileType: extension };
  if (['pdf', 'docx'].includes(extension)) {
    return { ...base, rows: [], requiresBackend: true, message: '文件已登记。PDF／DOCX 需后台结构解析与 OCR；本前端原型不会假装已提取条目。' };
  }
  let records: Record<string, unknown>[] = [];
  if (extension === 'xlsx') {
    const sheets = await readXlsxFile(file);
    const knownHeaders = [...FIELD_MAP.abbr, ...FIELD_MAP.en, ...FIELD_MAP.zh].map((value) => value.toLowerCase());
    const rankedSheets = sheets.map((sheet) => {
      const firstRow = (sheet.data[0] || []).map((cell) => clean(cell).toLowerCase());
      const fieldScore = firstRow.filter((cell) => knownHeaders.includes(cell)).length;
      return { data: sheet.data, fieldScore };
    }).sort((a, b) => b.fieldScore - a.fieldScore || b.data.length - a.data.length);
    const sheetRows = rankedSheets[0]?.data ?? [];
    records = rowsToRecords(sheetRows.map((row) => row.map((cell) => cell ?? '')));
  } else if (extension === 'tbx') {
    records = parseTbx(await file.text());
  } else if (extension === 'tmx') {
    records = parseTmx(await file.text());
  } else if (['json', 'jsonl'].includes(extension)) {
    const text = await file.text();
    records = extension === 'jsonl' ? text.split(/\r?\n/).filter((line) => line.trim()).map((line) => JSON.parse(line)) : parseJson(text);
  } else if (['csv', 'tsv', 'txt'].includes(extension)) {
    records = parseDelimited(await file.text());
  } else {
    throw new Error('支持 XLSX、CSV、TSV、JSON、JSONL、TBX、TMX、TXT；PDF／DOCX 仅登记待解析');
  }
  return { ...base, rows: records.map((record) => mapRecord(record, file.name)), requiresBackend: false, message: `已读取 ${records.length} 行，等待匹配检查。` };
}

export function parseBatchText(text: string): Omit<ImportCandidate, 'candidateId' | 'matchStatus' | 'selected' | 'message'>[] {
  return parseDelimited(text).map((record) => mapRecord(record, '批量粘贴'));
}

export function matchCandidates(input: Omit<ImportCandidate, 'candidateId' | 'matchStatus' | 'selected' | 'message'>[], terms: Term[]): ImportCandidate[] {
  return input.map((item, index) => {
    const candidateId = `IMPORT-${Date.now()}-${index + 1}`;
    if (!item.en && !item.zh) {
      return { ...item, candidateId, matchStatus: 'conflict' as const, selected: false, message: '缺少英文和中文，不能导入' };
    }
    const exact = terms.find((term) => normalized(term.en) === normalized(item.en) && normalized(term.zh) === normalized(item.zh) && normalized(term.abbr) === normalized(item.abbr));
    if (exact) return { ...item, candidateId, matchStatus: 'duplicate' as const, selected: false, message: `与 ${exact.id} 完全重复` };
    const concept = terms.find((term) => normalized(term.en) === normalized(item.en) && normalized(term.abbr) === normalized(item.abbr));
    if (concept) return { ...item, candidateId, matchStatus: 'conflict' as const, selected: true, message: `与 ${concept.id} 同英文及缩略语，但中文不同` };
    const sameEnglish = terms.find((term) => normalized(term.en) === normalized(item.en));
    if (sameEnglish) return { ...item, candidateId, matchStatus: 'variant' as const, selected: true, message: `与 ${sameEnglish.id} 英文相同，可能为缩略语变体` };
    const sameAbbr = terms.find((term) => normalized(term.abbr) && normalized(term.abbr) === normalized(item.abbr));
    if (sameAbbr) return { ...item, candidateId, matchStatus: 'new_sense' as const, selected: true, message: `与 ${sameAbbr.id} 同缩略语不同英文，须按新义审核` };
    return { ...item, candidateId, matchStatus: 'new' as const, selected: true, message: '未发现完全匹配；作为新增候选' };
  });
}

export function candidateLabel(status: ImportCandidate['matchStatus']): string {
  return { new: '新增', duplicate: '重复', conflict: '冲突', new_sense: '疑似新义', variant: '疑似变体' }[status];
}
