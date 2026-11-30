import type { ResourceRecord, SignoffItem, SourceRecord, Term } from '../types';

async function loadJson<T>(name: string): Promise<T> {
  const response = await fetch(`./data/${name}.json`);
  if (!response.ok) throw new Error(`无法加载 ${name}.json（HTTP ${response.status}）`);
  return response.json() as Promise<T>;
}

export async function loadAppData() {
  const [terms, legalTerms, sources, signoff, resources] = await Promise.all([
    loadJson<Term[]>('terms'),
    loadJson<Term[]>('legal_terms'),
    loadJson<SourceRecord[]>('sources'),
    loadJson<SignoffItem[]>('signoff'),
    loadJson<ResourceRecord[]>('resources'),
  ]);
  return { terms, legalTerms, sources, signoff, resources };
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  if (!ok) throw new Error('浏览器未允许复制');
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]) {
  const escape = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const csv = '\uFEFF' + [headers, ...rows].map((row) => row.map(escape).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
