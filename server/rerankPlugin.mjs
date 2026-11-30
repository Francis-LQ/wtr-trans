import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';

const ENDPOINT = 'https://api.siliconflow.cn/v1/rerank';
const MAX_BODY_BYTES = 128 * 1024;
const DEFAULT_ORIGINS = ['http://localhost:7100', 'http://127.0.0.1:7100'];

class HttpError extends Error {
  constructor(status, code, message, headers = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.headers = headers;
  }
}

function hash(value) {
  return createHash('sha256').update(String(value)).digest();
}

export function tokensEqual(left, right) {
  return timingSafeEqual(hash(left), hash(right));
}

export function validatePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new HttpError(400, 'WTR_VALIDATION', '请求体必须是 JSON 对象');
  }
  const query = typeof payload.query === 'string' ? payload.query.trim() : '';
  if (!query || query.length > 2000) {
    throw new HttpError(400, 'WTR_VALIDATION', 'query 长度必须为 1—2000 字符');
  }
  if (!Array.isArray(payload.candidates) || payload.candidates.length < 1 || payload.candidates.length > 32) {
    throw new HttpError(400, 'WTR_VALIDATION', 'candidates 必须包含 1—32 项');
  }
  const ids = new Set();
  let totalTextLength = 0;
  const candidates = payload.candidates.map((candidate) => {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      throw new HttpError(400, 'WTR_VALIDATION', '候选项必须是对象');
    }
    if (Object.keys(candidate).some((key) => !['id', 'text'].includes(key))) {
      throw new HttpError(400, 'WTR_VALIDATION', '候选项只允许 id 和 text 字段');
    }
    const id = typeof candidate.id === 'string' ? candidate.id.trim() : '';
    const text = typeof candidate.text === 'string' ? candidate.text : '';
    if (!id || id.length > 128 || ids.has(id)) {
      throw new HttpError(400, 'WTR_VALIDATION', '候选 ID 不能为空、重复或超过 128 字符');
    }
    if (!text || text.length > 8000) {
      throw new HttpError(400, 'WTR_VALIDATION', '候选文本长度必须为 1—8000 字符');
    }
    ids.add(id);
    totalTextLength += text.length;
    return { id, text };
  });
  if (totalTextLength > 100000) {
    throw new HttpError(400, 'WTR_VALIDATION', '候选文本合计不能超过 100000 字符');
  }
  const topN = payload.top_n;
  if (!Number.isInteger(topN) || topN < 1 || topN > candidates.length) {
    throw new HttpError(400, 'WTR_VALIDATION', 'top_n 必须在 1 与候选数量之间');
  }
  return { query, candidates, topN };
}

export function mapUpstreamResults(payload, candidates) {
  if (!Array.isArray(payload?.results)) {
    throw new HttpError(502, 'WTR_UPSTREAM_ERROR', '上游响应缺少 results');
  }
  const indexes = new Set();
  return payload.results.map((result) => {
    const index = result?.index;
    if (!Number.isInteger(index) || index < 0 || index >= candidates.length || indexes.has(index)) {
      throw new HttpError(502, 'WTR_UPSTREAM_ERROR', '上游返回了无效候选索引');
    }
    if (typeof result.relevance_score !== 'number' || !Number.isFinite(result.relevance_score)) {
      throw new HttpError(502, 'WTR_UPSTREAM_ERROR', '上游返回了无效相关性分数');
    }
    indexes.add(index);
    return { id: candidates[index].id, candidate_index: index, relevance_score: result.relevance_score };
  });
}

function responseOrigin(req, allowedOrigins) {
  const origin = req.headers.origin || '';
  if (origin && !allowedOrigins.includes(origin)) {
    let loopback = false;
    try {
      const parsed = new URL(origin);
      loopback = parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname);
    } catch { /* invalid origins stay rejected */ }
    if (!loopback) throw new HttpError(403, 'WTR_ORIGIN_DENIED', 'origin not allowed');
  }
  return origin;
}

function setCommonHeaders(res, origin) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Vary', 'Origin');
  if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
}

function sendJson(res, status, payload, origin = '', extraHeaders = {}) {
  setCommonHeaders(res, origin);
  for (const [name, value] of Object.entries(extraHeaders)) res.setHeader(name, value);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function sendError(res, error, requestId, origin = '') {
  const known = error instanceof HttpError;
  const status = known ? error.status : 502;
  const code = known ? error.code : 'WTR_UPSTREAM_ERROR';
  const message = known ? error.message : '上游请求失败';
  sendJson(res, status, { error: { code, message, request_id: requestId } }, origin, known ? error.headers : {});
}

async function readBody(req) {
  const contentLength = Number(req.headers['content-length'] || 0);
  if (contentLength > MAX_BODY_BYTES) {
    throw new HttpError(413, 'WTR_PAYLOAD_TOO_LARGE', '请求体不能超过 128 KiB');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_BODY_BYTES) {
      throw new HttpError(413, 'WTR_PAYLOAD_TOO_LARGE', '请求体不能超过 128 KiB');
    }
    chunks.push(buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'WTR_VALIDATION', '请求体不是有效 JSON');
  }
}

function sanitizeMeta(meta) {
  if (!meta || typeof meta !== 'object' || !meta.tokens || typeof meta.tokens !== 'object') return null;
  const tokens = {};
  for (const key of ['input_tokens', 'output_tokens', 'image_tokens']) {
    const value = meta.tokens[key];
    if (typeof value === 'number' && Number.isFinite(value)) tokens[key] = value;
  }
  return { tokens };
}

function createLimiter() {
  const windows = new Map();
  let active = 0;
  return {
    check(key) {
      const now = Date.now();
      if (windows.size > 1000) {
        for (const [id, value] of windows) if (value.started + 60000 <= now) windows.delete(id);
      }
      const current = windows.get(key);
      if (!current || current.started + 60000 <= now) {
        windows.set(key, { started: now, count: 1 });
        return 0;
      }
      if (current.count >= 20) return Math.max(1, Math.ceil((current.started + 60000 - now) / 1000));
      current.count += 1;
      return 0;
    },
    acquire() {
      if (active >= 8) return false;
      active += 1;
      return true;
    },
    release() { active = Math.max(0, active - 1); },
  };
}

export function createRerankHandler({
  apiKey = '',
  accessToken = '',
  model = 'Pro/BAAI/bge-reranker-v2-m3',
  allowedOrigins = DEFAULT_ORIGINS,
  fetchImpl = fetch,
  limiter = createLimiter(),
} = {}) {
  return async function handler(req, res, next = () => {}) {
    const path = new URL(req.url || '/', 'http://localhost').pathname;
    if (path === '/api/health' && req.method === 'GET') {
      sendJson(res, 200, {
        ok: true,
        service: 'wto-rerank-local',
        version: '1.0.0',
        configured: Boolean(apiKey && accessToken),
        model,
      });
      return;
    }
    if (path !== '/api/rerank') {
      next();
      return;
    }

    const requestId = randomUUID();
    let origin = '';
    let acquired = false;
    try {
      origin = responseOrigin(req, allowedOrigins);
      if (req.method === 'OPTIONS') {
        setCommonHeaders(res, origin);
        res.statusCode = 204;
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Max-Age', '600');
        res.end();
        return;
      }
      if (req.method !== 'POST') {
        throw new HttpError(405, 'WTR_METHOD_NOT_ALLOWED', '仅支持 POST', { Allow: 'POST, OPTIONS' });
      }
      if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) {
        throw new HttpError(400, 'WTR_VALIDATION', 'Content-Type 必须为 application/json');
      }
      if (!apiKey || !accessToken) {
        throw new HttpError(503, 'WTR_NOT_CONFIGURED', '本地服务尚未配置密钥或访问令牌');
      }
      const authorization = String(req.headers.authorization || '');
      const providedToken = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
      if (!providedToken || !tokensEqual(providedToken, accessToken)) {
        throw new HttpError(401, 'WTR_UNAUTHORIZED', '访问令牌缺失或不正确');
      }
      const identity = `${hash(providedToken).toString('hex')}:${req.socket?.remoteAddress || 'local'}`;
      const retryAfter = limiter.check(identity);
      if (retryAfter) {
        throw new HttpError(429, 'WTR_RATE_LIMITED', '请求过于频繁，请稍后重试', { 'Retry-After': String(retryAfter) });
      }
      if (!limiter.acquire()) {
        throw new HttpError(429, 'WTR_RATE_LIMITED', '当前并发请求较多，请稍后重试', { 'Retry-After': '5' });
      }
      acquired = true;
      const payload = validatePayload(await readBody(req));
      const upstream = await fetchImpl(ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'X-Trace-Id': requestId,
        },
        body: JSON.stringify({
          model,
          query: payload.query,
          documents: payload.candidates.map((candidate) => candidate.text),
          top_n: payload.topN,
          return_documents: false,
        }),
        signal: AbortSignal.timeout(45_000),
      });
      const responseText = await upstream.text();
      let upstreamPayload;
      try {
        upstreamPayload = responseText ? JSON.parse(responseText) : {};
      } catch {
        throw new HttpError(502, 'WTR_UPSTREAM_ERROR', '上游返回了非 JSON 响应');
      }
      if (!upstream.ok) {
        if (upstream.status === 429) {
          const retry = upstream.headers.get('retry-after');
          throw new HttpError(429, 'WTR_UPSTREAM_RATE_LIMITED', '上游限流，请稍后重试', retry ? { 'Retry-After': retry } : {});
        }
        if (upstream.status === 504) throw new HttpError(504, 'WTR_UPSTREAM_TIMEOUT', '上游请求超时');
        if (upstream.status === 503) throw new HttpError(503, 'WTR_UPSTREAM_UNAVAILABLE', '上游暂不可用');
        throw new HttpError(502, 'WTR_UPSTREAM_ERROR', `上游请求失败（HTTP ${upstream.status}）`);
      }
      const results = mapUpstreamResults(upstreamPayload, payload.candidates);
      sendJson(res, 200, {
        request_id: upstreamPayload.id || requestId,
        trace_id: upstream.headers.get('x-siliconcloud-trace-id') || requestId,
        model,
        results,
        meta: sanitizeMeta(upstreamPayload.meta),
      }, origin);
    } catch (error) {
      if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
        sendError(res, new HttpError(504, 'WTR_UPSTREAM_TIMEOUT', '上游请求超时'), requestId, origin);
      } else if (error instanceof TypeError) {
        sendError(res, new HttpError(503, 'WTR_UPSTREAM_UNAVAILABLE', '无法连接上游服务'), requestId, origin);
      } else {
        sendError(res, error, requestId, origin);
      }
    } finally {
      if (acquired) limiter.release();
    }
  };
}

export function createLocalRerankPlugin(env) {
  const allowedOrigins = String(env.ALLOWED_ORIGINS || '')
    .split(',').map((origin) => origin.trim()).filter(Boolean);
  return {
    name: 'wtr-local-rerank',
    configureServer(server) {
      const handler = createRerankHandler({
        apiKey: env.SILICONFLOW_API_KEY,
        accessToken: env.WTR_API_ACCESS_TOKEN,
        model: env.SILICONFLOW_RERANK_MODEL || 'Pro/BAAI/bge-reranker-v2-m3',
        allowedOrigins: allowedOrigins.length ? allowedOrigins : DEFAULT_ORIGINS,
      });
      server.middlewares.use((req, res, next) => {
        handler(req, res, next).catch(() => {
          if (!res.headersSent) sendJson(res, 500, { error: { code: 'WTR_INTERNAL', message: '本地服务内部错误', request_id: randomUUID() } });
          else if (!res.writableEnded) res.end();
        });
      });
    },
  };
}
