import assert from 'node:assert/strict';
import test from 'node:test';
import { loadTerms, rerankDocuments, selectCandidates } from './siliconflow-rerank.mjs';

const candidates = [
  { id: 'T1', abbr: 'DFQF', en: 'Duty-Free Quota-Free', zh: '免税免配额', version: '测试', page: 1, sourceIds: ['S01'], evidence: '证据一', reviewed: true },
  { id: 'T2', abbr: 'LDC', en: 'Least-Developed Countries', zh: '最不发达国家', version: '测试', page: 2, sourceIds: ['S02'], evidence: '证据二', reviewed: false },
];

test('真实术语数据能召回 DFQF，并限制候选数量', async () => {
  const terms = await loadTerms();
  const results = selectCandidates(terms, 'DFQF', 12);
  assert.ok(results.length >= 1);
  assert.equal(results[0].abbr, 'DFQF');
  assert.ok(results.length <= 12);
});

test('重排序索引能还原原始词条和证据，且不请求返回文档文本', async () => {
  let request;
  const fetchImpl = async (url, init) => {
    request = { url, init, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({
      id: 'response-test',
      results: [
        { index: 1, relevance_score: 0.91 },
        { index: 0, relevance_score: 0.42 },
      ],
      meta: { tokens: { input_tokens: 20, output_tokens: 0 } },
    }), { status: 200, headers: { 'x-siliconcloud-trace-id': 'trace-test' } });
  };
  const output = await rerankDocuments({ apiKey: 'test-only', query: 'least-developed countries', candidates, topN: 2, fetchImpl });
  assert.equal(request.url, 'https://api.siliconflow.cn/v1/rerank');
  assert.equal(request.init.headers.Authorization, 'Bearer test-only');
  assert.equal(request.body.return_documents, false);
  assert.equal(request.body.documents.length, 2);
  assert.equal(output.results[0].id, 'T2');
  assert.equal(output.results[0].candidate_index, 1);
  assert.deepEqual(output.results[0].sourceIds, ['S02']);
  assert.equal(output.results[0].evidence, '证据二');
  assert.equal(output.traceId, 'trace-test');
});

test('429 响应保留限流等待提示', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ message: 'rate limited' }), {
    status: 429,
    headers: { 'retry-after': '17' },
  });
  await assert.rejects(
    rerankDocuments({ apiKey: 'test-only', query: 'DFQF', candidates, fetchImpl }),
    /HTTP 429.*17 秒后重试/,
  );
});

test('无效返回索引不会被静默接受', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({
    results: [{ index: 99, relevance_score: 0.5 }],
  }), { status: 200 });
  await assert.rejects(
    rerankDocuments({ apiKey: 'test-only', query: 'DFQF', candidates, fetchImpl }),
    /无效候选索引：99/,
  );
});
