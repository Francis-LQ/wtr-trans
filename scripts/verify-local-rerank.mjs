import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = process.cwd();
const QA = path.join(ROOT, 'qa-output');
const BASE_URL = process.env.WTO_BASE_URL || 'http://127.0.0.1:7100/';
const accessToken = process.env.WTR_API_ACCESS_TOKEN;
if (!accessToken) throw new Error('缺少本机 WTR_API_ACCESS_TOKEN');
const defaultChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const chromePath = process.env.CHROME_PATH || (fs.existsSync(defaultChrome) ? defaultChrome : undefined);
fs.mkdirSync(QA, { recursive: true });

const browser = await chromium.launch({ ...(chromePath ? { executablePath: chromePath } : {}), headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const checks = [];
const consoleErrors = [];
const pageErrors = [];
const httpErrors = [];
const check = (name, condition = true) => { assert.ok(condition, name); checks.push(name); console.log('PASS', name); };

page.on('console', (message) => {
  if (message.type() === 'error' && !message.text().includes('401')) consoleErrors.push(message.text());
});
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('response', (response) => {
  if (response.status() >= 400 && !(response.status() === 401 && response.url().endsWith('/api/rerank'))) {
    httpErrors.push(`${response.status()} ${response.url()}`);
  }
});

try {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => document.querySelector('.result-summary')?.textContent?.includes('767'), undefined, { timeout: 60000 });
  await page.locator('.sidebar .nav-item').filter({ hasText: 'AI 审校预检' }).click();
  await page.getByLabel('访问令牌', { exact: true }).waitFor();

  await page.getByLabel('访问令牌', { exact: true }).fill('wrong-local-token');
  const unauthorizedPromise = page.waitForResponse((response) => response.url().endsWith('/api/rerank') && response.status() === 401);
  await page.getByRole('button', { name: '运行 Pro 证据重排' }).click();
  const unauthorizedResponse = await unauthorizedPromise;
  await page.getByRole('alert').waitFor();
  check('错误访问令牌被重排服务以 401 拦截', unauthorizedResponse.status() === 401);
  check('网页显示安全的鉴权错误提示', /访问令牌缺失或不正确|missing or invalid access token/i.test(await page.getByRole('alert').textContent() || ''));
  check('错误令牌不会写入浏览器持久存储', await page.evaluate(() => {
    const values = [...Object.values(localStorage), ...Object.values(sessionStorage)];
    return !values.some((value) => value.includes('wrong-local-token'));
  }));

  // Simulate copying the whole assignment line, including surrounding whitespace and quotes.
  await page.getByLabel('访问令牌', { exact: true }).fill(`  WTR_API_ACCESS_TOKEN="${accessToken}"  `);
  const requestPromise = page.waitForRequest((request) => request.url().endsWith('/api/rerank') && request.method() === 'POST');
  const responsePromise = page.waitForResponse((response) => response.url().endsWith('/api/rerank') && response.status() === 200, { timeout: 60000 });
  await page.getByRole('button', { name: '运行 Pro 证据重排' }).click();
  const request = await requestPromise;
  const payload = request.postDataJSON();
  check('网页仅发送候选 ID 与文本', payload.candidates.length >= 2 && payload.candidates.every((item) => Object.keys(item).sort().join(',') === 'id,text'));
  check('中文译文框未进入重排序请求', !JSON.stringify(payload).includes('各成员应为原产于最不发达国家的产品提供免税免配额的市场准入'));
  check('请求不包含上游密钥字段', !('apiKey' in payload) && !('SILICONFLOW_API_KEY' in payload));

  const response = await responsePromise;
  const result = await response.json();
  await page.locator('.rerank-table').waitFor({ timeout: 60000 });
  check('真实 Pro 重排返回 DFQF 证据', (await page.locator('.rerank-table').textContent()).includes('AB0185'));
  check('真实模型档位显示为 Pro', (await page.locator('.rerank-section').textContent()).includes('Pro/BAAI/bge-reranker-v2-m3'));
  check('相关性分数为有效数值', result.results.every((item) => Number.isFinite(item.relevance_score)));
  check('响应包含请求与追踪 ID', Boolean(result.request_id && result.trace_id));

  const dfqfRow = page.locator('.rerank-table tbody tr').filter({ hasText: 'AB0185' });
  await dfqfRow.getByRole('button', { name: '证据' }).click();
  await page.getByRole('dialog').waitFor();
  check('网页证据详情可回查 WTO 与商务部来源', (await page.getByRole('dialog').textContent()).includes('S24') && (await page.getByRole('dialog').textContent()).includes('S25'));
  await page.keyboard.press('Escape');
  check('证据详情可通过 Escape 关闭', await page.getByRole('dialog').count() === 0);

  await page.getByText('请求与追踪信息', { exact: true }).click();
  check('网页展示真实追踪 ID', (await page.locator('.trace-details').textContent()).includes(result.trace_id));
  check('真实访问令牌未写入本地或会话存储', await page.evaluate((secret) => {
    const values = [...Object.values(localStorage), ...Object.values(sessionStorage)];
    return !values.some((value) => value.includes(secret));
  }, accessToken));

  await page.screenshot({ path: path.join(QA, 'local-rerank-live.png'), fullPage: true });
  await page.setViewportSize({ width: 375, height: 812 });
  check('375px 审校重排页面无全页横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  await page.screenshot({ path: path.join(QA, 'local-rerank-mobile.png'), fullPage: true });

  check('无非预期浏览器 console error', consoleErrors.length === 0);
  check('无未捕获 page error', pageErrors.length === 0);
  check('无非预期 HTTP 错误', httpErrors.length === 0);
  const report = {
    checks,
    consoleErrors,
    pageErrors,
    httpErrors,
    model: result.model,
    requestId: result.request_id,
    traceId: result.trace_id,
    resultCount: result.results.length,
    completedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(QA, 'local-rerank-live-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
