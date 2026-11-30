import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const APP_ROOT = fileURLToPath(new URL('../', import.meta.url));
const ENDPOINT = 'https://api.siliconflow.cn/v1/rerank';
const DEFAULT_MODEL = 'BAAI/bge-reranker-v2-m3';

function normalize(value) {
  return String(value ?? '').toLowerCase().normalize('NFKC').trim();
}

function queryTokens(value) {
  return [...new Set(normalize(value).match(/[a-z0-9]+|[\u3400-\u9fff]+/g) || [])]
    .filter((token) => token.length > 1);
}

function localScore(term, query) {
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
  const tokenScore = tokens.length ? (overlap / tokens.length) * 40 : 0;
  return phraseScore + tokenScore;
}

export function selectCandidates(terms, query, limit = 12) {
  if (!normalize(query)) throw new Error('query 不能为空');
  if (!Number.isInteger(limit) || limit < 1 || limit > 32) {
    throw new Error('候选数量必须是 1—32 的整数');
  }
  return terms
    .map((term) => ({ term, score: localScore(term, query) }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.term.id.localeCompare(b.term.id))
    .slice(0, limit)
    .map((item) => item.term);
}

export function createDocument(term) {
  return [
    term.abbr ? `缩略语：${term.abbr}` : '',
    `英文：${term.en}`,
    `中文：${term.zh || '暂无中文候选'}`,
  ].filter(Boolean).join('\n');
}

export async function loadTerms(includeLegal = false) {
  const names = includeLegal ? ['terms', 'legal_terms'] : ['terms'];
  const groups = await Promise.all(names.map(async (name) => {
    const content = await readFile(`${APP_ROOT}public/data/${name}.json`, 'utf8');
    return JSON.parse(content);
  }));
  return groups.flat();
}

function errorMessage(payload, fallback) {
  return payload?.message || payload?.error?.message || fallback.slice(0, 300) || '未知错误';
}

export async function rerankDocuments({
  apiKey,
  model = DEFAULT_MODEL,
  query,
  candidates,
  topN = 5,
  fetchImpl = fetch,
}) {
  if (!apiKey) throw new Error('未配置 SILICONFLOW_API_KEY；请复制 .env.example 为 .env.local 后在本机填写');
  if (!Array.isArray(candidates) || candidates.length < 1) throw new Error('至少需要一个候选文档');
  if (!Number.isInteger(topN) || topN < 1) throw new Error('top_n 必须是大于等于 1 的整数');

  const traceId = randomUUID();
  const response = await fetchImpl(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-Trace-Id': traceId,
    },
    body: JSON.stringify({
      model,
      query,
      documents: candidates.map(createDocument),
      top_n: Math.min(topN, candidates.length),
      return_documents: false,
    }),
    signal: AbortSignal.timeout(45_000),
  });
  const text = await response.text();
  let payload;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`硅基流动返回了非 JSON 响应（HTTP ${response.status}）`);
  }
  if (!response.ok) {
    const retryAfter = response.headers.get('retry-after');
    const suffix = retryAfter ? `；请在 ${retryAfter} 秒后重试` : '';
    throw new Error(`硅基流动请求失败（HTTP ${response.status}）：${errorMessage(payload, text)}${suffix}`);
  }
  if (!Array.isArray(payload.results)) throw new Error('响应缺少 results 数组');

  const results = payload.results.map((result) => {
    if (!Number.isInteger(result.index) || !candidates[result.index]) {
      throw new Error(`响应包含无效候选索引：${result.index}`);
    }
    const term = candidates[result.index];
    return {
      candidate_index: result.index,
      relevance_score: result.relevance_score,
      id: term.id,
      abbr: term.abbr,
      en: term.en,
      zh: term.zh,
      version: term.version,
      page: term.page,
      sourceIds: term.sourceIds,
      evidence: term.evidence,
      reviewed: term.reviewed,
    };
  });

  return {
    model,
    query,
    requestId: payload.id || '',
    traceId: response.headers.get('x-siliconcloud-trace-id') || traceId,
    results,
    meta: payload.meta || null,
  };
}

function positiveInteger(value, label) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${label} 必须是大于等于 1 的整数`);
  return parsed;
}

function printHuman(result) {
  console.log(`重排序完成：${result.model}`);
  console.log(`查询：${result.query}`);
  console.log(`请求 ID：${result.requestId || '未返回'}｜追踪 ID：${result.traceId}`);
  if (result.meta?.tokens) console.log(`Token 统计：${JSON.stringify(result.meta.tokens)}`);
  result.results.forEach((item, position) => {
    console.log(`\n${position + 1}. [${item.relevance_score}] ${item.abbr || '—'} — ${item.en}`);
    console.log(`   中文：${item.zh || '—'}`);
    console.log(`   条目：${item.id}｜版本：${item.version}｜页码：${item.page ?? '—'}`);
    console.log(`   来源：${item.sourceIds.join(', ') || '—'}｜状态：${item.reviewed ? '专业复核完成' : '候选条目'}`);
    if (item.evidence) console.log(`   证据：${item.evidence.slice(0, 240)}`);
  });
}

async function main() {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      query: { type: 'string', default: 'duty-free quota-free market access' },
      limit: { type: 'string', default: '12' },
      'top-n': { type: 'string', default: '5' },
      model: { type: 'string' },
      'include-legal': { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) {
    console.log('用法：npm run rerank -- --query "DFQF" [--top-n 5] [--limit 12] [--include-legal] [--dry-run] [--json]');
    return;
  }
  const limit = positiveInteger(values.limit, '候选数量');
  const topN = positiveInteger(values['top-n'], 'top_n');
  const model = values.model || process.env.SILICONFLOW_RERANK_MODEL || DEFAULT_MODEL;
  const terms = await loadTerms(values['include-legal']);
  const candidates = selectCandidates(terms, values.query, limit);
  if (!candidates.length) throw new Error('本地候选召回为 0；请换一个查询，或使用 --include-legal 纳入 OCR 候选');

  if (values['dry-run']) {
    console.log(JSON.stringify({
      endpoint: ENDPOINT,
      model,
      query: values.query,
      top_n: Math.min(topN, candidates.length),
      return_documents: false,
      candidates: candidates.map((term, index) => ({ index, id: term.id, document: createDocument(term) })),
    }, null, 2));
    return;
  }
  const result = await rerankDocuments({
    apiKey: process.env.SILICONFLOW_API_KEY,
    model,
    query: values.query,
    candidates,
    topN,
  });
  if (values.json) console.log(JSON.stringify(result, null, 2));
  else printHuman(result);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`错误：${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
