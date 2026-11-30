import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { createRerankHandler, mapUpstreamResults, validatePayload } from './rerankPlugin.mjs';

const payload = {
  query: 'DFQF',
  candidates: [
    { id: 'AB0185', text: 'Duty-Free and Quota-Free Market Access' },
    { id: 'AB0021', text: 'Authorized Economic Operator' },
  ],
  top_n: 2,
};

function mockResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: '',
    headersSent: false,
    writableEnded: false,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(body = '') { this.body = String(body); this.headersSent = true; this.writableEnded = true; },
  };
}

async function invoke({ method = 'POST', path = '/api/rerank', body, headers = {}, fetchImpl } = {}) {
  const req = Readable.from(body === undefined ? [] : [typeof body === 'string' ? body : JSON.stringify(body)]);
  req.method = method;
  req.url = path;
  req.headers = Object.fromEntries(Object.entries({
    origin: 'http://localhost:7100',
    ...(method === 'POST' ? { 'content-type': 'application/json' } : {}),
    ...headers,
  }).map(([key, value]) => [key.toLowerCase(), value]));
  req.socket = { remoteAddress: '127.0.0.1' };
  const res = mockResponse();
  const handler = createRerankHandler({
    apiKey: 'upstream-test-key',
    accessToken: 'local-test-token',
    fetchImpl: fetchImpl || (async () => { throw new Error('unexpected upstream call'); }),
  });
  await handler(req, res);
  return { res, json: res.body ? JSON.parse(res.body) : null };
}

test('健康检查不暴露配置值', async () => {
  const { res, json } = await invoke({ method: 'GET', path: '/api/health' });
  assert.equal(res.statusCode, 200);
  assert.equal(json.ok, true);
  assert.equal(json.configured, true);
  assert.ok(!JSON.stringify(json).includes('test-key'));
  assert.ok(!JSON.stringify(json).includes('test-token'));
});

test('CORS 预检不允许 credentials，并限制请求头', async () => {
  const { res } = await invoke({ method: 'OPTIONS' });
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:7100');
  assert.equal(res.headers['access-control-allow-credentials'], undefined);
  assert.equal(res.headers['access-control-allow-headers'], 'Content-Type, Authorization');
});

test('错误令牌返回 401，且不调用上游', async () => {
  let called = false;
  const { res, json } = await invoke({
    body: payload,
    headers: { authorization: 'Bearer wrong-token' },
    fetchImpl: async () => { called = true; throw new Error('should not run'); },
  });
  assert.equal(res.statusCode, 401);
  assert.equal(json.error.code, 'WTR_UNAUTHORIZED');
  assert.equal(called, false);
});

test('非白名单来源返回 403，且不设置允许来源头', async () => {
  const { res, json } = await invoke({ body: payload, headers: { origin: 'https://example.com' } });
  assert.equal(res.statusCode, 403);
  assert.equal(json.error.code, 'WTR_ORIGIN_DENIED');
  assert.equal(res.headers['access-control-allow-origin'], undefined);
});

test('Kimi Work 可重新分配本机预览端口', async () => {
  const { res } = await invoke({ method: 'OPTIONS', headers: { origin: 'http://localhost:51234' } });
  assert.equal(res.statusCode, 204);
  assert.equal(res.headers['access-control-allow-origin'], 'http://localhost:51234');
});

test('真实处理器映射乱序索引，并使用独立上游密钥', async () => {
  let upstreamRequest;
  const { res, json } = await invoke({
    body: payload,
    headers: { authorization: 'Bearer local-test-token' },
    fetchImpl: async (url, init) => {
      upstreamRequest = { url, init, body: JSON.parse(init.body) };
      return new Response(JSON.stringify({
        id: 'upstream-response',
        results: [{ index: 1, relevance_score: 0.8 }, { index: 0, relevance_score: 0.7 }],
        meta: { tokens: { input_tokens: 30, output_tokens: 0 }, private: 'excluded' },
      }), { status: 200, headers: { 'x-siliconcloud-trace-id': 'trace-local' } });
    },
  });
  assert.equal(res.statusCode, 200);
  assert.equal(upstreamRequest.init.headers.Authorization, 'Bearer upstream-test-key');
  assert.equal(upstreamRequest.body.return_documents, false);
  assert.deepEqual(upstreamRequest.body.documents, payload.candidates.map((item) => item.text));
  assert.equal(json.results[0].id, 'AB0021');
  assert.equal(json.results[1].id, 'AB0185');
  assert.equal(json.trace_id, 'trace-local');
  assert.equal(json.meta.private, undefined);
});

test('输入校验拒绝额外字段和重复 ID', () => {
  assert.throws(() => validatePayload({ ...payload, candidates: [{ id: 'A', text: 'A', apiKey: 'no' }] }), /只允许/);
  assert.throws(() => validatePayload({ ...payload, candidates: [{ id: 'A', text: 'A' }, { id: 'A', text: 'B' }] }), /重复/);
  assert.throws(() => mapUpstreamResults({ results: [{ index: 99, relevance_score: 1 }] }, payload.candidates), /无效候选索引/);
});

test('上游 429 保留 Retry-After，且不回显上游正文', async () => {
  const { res, json } = await invoke({
    body: payload,
    headers: { authorization: 'Bearer local-test-token' },
    fetchImpl: async () => new Response(JSON.stringify({ message: 'sensitive upstream detail' }), {
      status: 429,
      headers: { 'retry-after': '17' },
    }),
  });
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers['retry-after'], '17');
  assert.equal(json.error.code, 'WTR_UPSTREAM_RATE_LIMITED');
  assert.ok(!res.body.includes('sensitive upstream detail'));
});
