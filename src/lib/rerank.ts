import type { Term } from '../types';

export interface RerankResult {
  id: string;
  candidate_index: number;
  relevance_score: number;
}

export interface RerankResponse {
  request_id: string;
  trace_id: string;
  model: string;
  results: RerankResult[];
  meta: { tokens: Record<string, number> } | null;
}

const DEFAULT_REMOTE_API_BASE = 'https://2f5zvyhkdc5zq.kimi.site';

function normalize(value: unknown) {
  return String(value ?? '').toLowerCase().normalize('NFKC').trim();
}

function queryTokens(value: string) {
  return [...new Set(normalize(value).match(/[a-z0-9]+|[\u3400-\u9fff]+/g) || [])]
    .filter((token) => token.length > 1);
}

function localScore(term: Term, query: string) {
  const q = normalize(query);
  const abbr = normalize(term.abbr);
  const en = normalize(term.en);
  const zh = normalize(term.zh);
  const id = normalize(term.id);
  if (abbr === q || id === q) return 100;
  if (en === q || zh === q) return 95;
  if (abbr.startsWith(q)) return 85;
  if (en.startsWith(q) || zh.startsWith(q)) return 75;
  const haystack = `${abbr} ${en} ${zh} ${id}`;
  const phraseScore = haystack.includes(q) ? 60 : 0;
  const tokens = queryTokens(query);
  const overlap = tokens.filter((token) => haystack.includes(token)).length;
  return phraseScore + (tokens.length ? (overlap / tokens.length) * 40 : 0);
}

export function selectRerankCandidates(terms: Term[], query: string, limit = 12) {
  if (!normalize(query)) return [];
  return terms
    .map((term) => ({ term, score: localScore(term, query) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.term.id.localeCompare(b.term.id))
    .slice(0, limit)
    .map((item) => item.term);
}

export function createRerankDocument(term: Term) {
  return [
    term.abbr ? `缩略语：${term.abbr}` : '',
    `英文：${term.en}`,
    `中文：${term.zh || '暂无中文候选'}`,
  ].filter(Boolean).join('\n');
}

export function normalizeLocalAccessToken(value: string) {
  let token = value.trim();
  if (token.startsWith('WTR_API_ACCESS_TOKEN=')) token = token.slice('WTR_API_ACCESS_TOKEN='.length).trim();
  if ((token.startsWith('"') && token.endsWith('"')) || (token.startsWith("'") && token.endsWith("'"))) {
    token = token.slice(1, -1).trim();
  }
  return token;
}

export async function requestRerank({
  query,
  candidates,
  topN = 5,
  accessToken,
  fetchImpl = fetch,
}: {
  query: string;
  candidates: Term[];
  topN?: number;
  accessToken: string;
  fetchImpl?: typeof fetch;
}): Promise<RerankResponse> {
  const normalizedToken = normalizeLocalAccessToken(accessToken);
  if (!normalizedToken) throw new Error('请填写访问令牌');
  const remoteBase = String(import.meta.env.VITE_RERANK_API_URL || DEFAULT_REMOTE_API_BASE).replace(/\/+$/, '');
  const endpoint = import.meta.env.DEV ? '/api/rerank' : `${remoteBase}/api/rerank`;
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${normalizedToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query,
      candidates: candidates.map((term) => ({ id: term.id, text: createRerankDocument(term) })),
      top_n: Math.min(topN, candidates.length),
    }),
  });
  const text = await response.text();
  let payload: unknown;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`重排序服务返回了非 JSON 响应（HTTP ${response.status}）`);
  }
  const data = payload as {
    error?: { message?: string };
    request_id?: string;
    trace_id?: string;
    model?: string;
    results?: unknown;
    meta?: { tokens?: Record<string, number> } | null;
  };
  if (!response.ok) {
    const retryAfter = response.headers.get('retry-after');
    throw new Error(`${data.error?.message || `重排序失败（HTTP ${response.status}）`}${retryAfter ? `；请在 ${retryAfter} 秒后重试` : ''}`);
  }
  if (!Array.isArray(data.results)) throw new Error('重排序服务响应缺少 results');
  const results = data.results.map((item) => {
    const result = item as Partial<RerankResult>;
    if (!result.id || !Number.isInteger(result.candidate_index) || typeof result.relevance_score !== 'number') {
      throw new Error('重排序服务返回了无效结果');
    }
    return result as RerankResult;
  });
  return {
    request_id: data.request_id || '',
    trace_id: data.trace_id || '',
    model: data.model || '',
    results,
    meta: data.meta?.tokens ? { tokens: data.meta.tokens } : null,
  };
}
