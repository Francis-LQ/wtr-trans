import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const ROOT = path.resolve(process.cwd());
const QA = path.join(ROOT, 'qa-output');
const BASE_URL = process.env.WTO_BASE_URL || 'http://localhost:7100/';
const defaultChrome = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const chromePath = process.env.CHROME_PATH || (fs.existsSync(defaultChrome) ? defaultChrome : undefined);
fs.mkdirSync(QA, { recursive: true });
const browser = await chromium.launch({ ...(chromePath ? { executablePath: chromePath } : {}), headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
const httpErrors = [];
const checks = [];
const check = (name, condition = true) => { assert.ok(condition, name); checks.push(name); console.log('PASS', name); };
page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(`${message.text()} @ ${message.location().url}`); });
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('response', (response) => { if (response.status() >= 400) httpErrors.push(`${response.status()} ${response.url()}`); });
page.on('dialog', (dialog) => dialog.accept());

async function nav(label) {
  await page.locator('.sidebar .nav-item').filter({ hasText: label }).click();
  await page.waitForTimeout(120);
}
async function shot(name) { await page.screenshot({ path: path.join(QA, `${name}.png`), fullPage: true }); }
async function download(name, buttonName) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: buttonName }).click();
  const file = await pending;
  await file.saveAs(path.join(QA, name));
  check(`下载 ${name}`, fs.statSync(path.join(QA, name)).size > 20);
}
async function resetQueue() {
  await page.getByRole('button', { name: '恢复初始 23 条' }).click();
  await page.waitForTimeout(120);
  check('审核队列恢复为 23 条待确认', (await page.locator('.metric-strip strong').first().textContent()) === '23');
}

await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction(() => document.querySelector('.result-summary')?.textContent?.includes('767'), undefined, { timeout: 60000 });
check('首屏载入 767 条主表和 47 项来源', (await page.locator('.result-summary').textContent()).includes('47'));
await shot('01_desktop_search');

await page.getByRole('textbox', { name: '检索术语' }).fill('DFQF');
await page.waitForFunction(() => document.querySelector('.result-summary')?.textContent?.includes('1 条结果'));
check('DFQF 精确检索到唯一条目', await page.getByText('免关税和免配额市场准入', { exact: true }).isVisible());
await page.getByRole('button', { name: '证据', exact: true }).click();
await page.getByRole('dialog').waitFor();
check('证据页显示 WTO 与商务部来源', (await page.getByRole('dialog').textContent()).includes('S24') && (await page.getByRole('dialog').textContent()).includes('S25'));
await shot('02_term_evidence');
await page.keyboard.press('Escape');
check('Escape 关闭证据页', await page.getByRole('dialog').count() === 0);
await download('search_results.csv', '导出当前结果');
await page.getByRole('button', { name: '清空检索' }).click();
await page.getByRole('button', { name: '下一页', exact: true }).click();
check('分页到第 2 页', (await page.locator('.pagination').textContent()).includes('第 2 页'));

await nav('审核队列');
check('审核队列显示 23 条', (await page.locator('.metric-strip strong').first().textContent()) === '23');
const firstRow = page.locator('.review-table tbody tr').first();
await firstRow.getByTitle('本地同意').click();
check('本地同意生效', (await firstRow.textContent()).includes('本地已同意'));
const secondRow = page.locator('.review-table tbody tr').nth(1);
await secondRow.getByTitle('修改建议').click();
await page.getByLabel('修改后的中文建议').fill('测试修改后的中文建议');
await page.getByRole('button', { name: '保存本地修改' }).click();
check('本地修改生效', (await secondRow.textContent()).includes('本地修改'));
const thirdRow = page.locator('.review-table tbody tr').nth(2);
await thirdRow.getByTitle('退回复核').click();
await page.getByRole('button', { name: '确认退回复核' }).click();
check('空退回原因被阻止', await page.getByRole('alert').getByText('退回复核时请填写原因').isVisible());
await page.getByLabel('退回原因（必填）').fill('需要补充测试证据');
await page.getByRole('button', { name: '确认退回复核' }).click();
check('退回原因与状态生效', (await thirdRow.textContent()).includes('本地退回') && (await thirdRow.textContent()).includes('需要补充测试证据'));
await shot('03_review_actions');
await resetQueue();

await nav('批量导入');
await page.getByRole('button', { name: '载入示例' }).click();
await page.getByRole('button', { name: '解析批量文本' }).click();
await page.locator('.preview-section').waitFor();
check('批量示例产生两行', await page.locator('.preview-section tbody tr').count() === 2);
check('示例覆盖重复和新增', (await page.locator('.preview-section').textContent()).includes('重复') && (await page.locator('.preview-section').textContent()).includes('新增'));
await shot('04_import_preview');
await page.getByRole('button', { name: '加入审核队列（1）' }).click();
await nav('审核队列');
check('新增候选进入审核队列', await page.getByText('FVM', { exact: true }).isVisible());
await resetQueue();

await nav('批量导入');
const xlsxFixture = process.env.WTO_TEST_XLSX || path.join(ROOT, 'tests/fixtures/import-fixture.xlsx');
const expectedXlsxRows = Number(process.env.WTO_TEST_XLSX_ROWS || 2);
await page.locator('input[type="file"]').setInputFiles(xlsxFixture);
await page.locator('.preview-section').waitFor({ timeout: 30000 });
check(`真实 XLSX 读取 ${expectedXlsxRows} 行`, await page.locator('.preview-section tbody tr').count() === expectedXlsxRows);
check('现有发布候选被识别为重复', (await page.locator('.preview-section').textContent()).includes('完全重复'));
await page.locator('input[type="file"]').setInputFiles(path.join(ROOT, 'tests/fixtures/upload-fixture.pdf'));
await page.getByText('待后台解析', { exact: true }).waitFor();
check('PDF 明确进入待后台解析而非伪造提取', await page.getByText('待后台解析', { exact: true }).isVisible());

await nav('资源与版本');
check('资源页显示 8 项现有资源', await page.locator('.resource-row').count() === 8);
await page.getByRole('button', { name: '复制本地路径' }).first().click();
await page.waitForFunction(() => document.querySelector('.toast')?.textContent?.includes('资源路径已复制'));
check('资源路径复制反馈', (await page.getByRole('status').textContent()).includes('资源路径已复制'));
check('剪贴板收到真实资源路径', (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\\', '/').includes('language_assets/WTR25'));
check('官方来源链接具有真实 URL', (await page.locator('.resource-actions a').first().getAttribute('href')).startsWith('https://'));
await shot('05_resources');

await nav('AI 审校预检');
await page.getByRole('button', { name: '运行本地规则预检' }).click();
await page.locator('.rule-results').waitFor();
check('规则预检识别 DFQF 译法差异', (await page.locator('.rule-results').textContent()).includes('DFQF') && (await page.locator('.rule-results').textContent()).includes('需人工复核'));
await shot('06_ai_precheck');
await download('ai_precheck.csv', '导出结果');
await page.getByRole('button', { name: '复制接口示例' }).click();
await page.waitForFunction(() => document.querySelector('.toast')?.textContent?.includes('接口示例已复制'));
check('接口示例复制反馈', (await page.getByRole('status').textContent()).includes('接口示例已复制'));

await page.setViewportSize({ width: 375, height: 812 });
if (await page.locator('.toast').count()) await page.getByRole('button', { name: '关闭提示' }).click();
await page.getByRole('button', { name: '返回术语检索首页' }).click();
await page.evaluate(() => window.scrollTo(0, 0));
await page.waitForTimeout(100);
await shot('07_mobile_search');
check('375px 无全页横向溢出', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
await page.getByRole('button', { name: '打开导航菜单' }).click();
await page.getByRole('dialog', { name: '移动导航' }).waitFor();
await page.getByRole('dialog', { name: '移动导航' }).getByRole('button', { name: '资源与版本' }).click();
check('窄屏导航到资源页', await page.getByRole('main', { name: '资源与版本' }).isVisible());

const performance = await page.evaluate(() => {
  const resources = performance.getEntriesByType('resource');
  return { requestCount: resources.length, transferBytes: resources.reduce((sum, item) => sum + (item.transferSize || 0), 0), durationMs: Math.round(Math.max(...resources.map((item) => item.responseEnd || 0))) };
});
console.log('BROWSER_DIAGNOSTICS', JSON.stringify({ consoleErrors, pageErrors, httpErrors }));
check('无浏览器 console error', consoleErrors.length === 0);
check('无未捕获 page error', pageErrors.length === 0);
check('无 HTTP 4xx／5xx 或数据 404', httpErrors.length === 0);
const report = { checks, consoleErrors, pageErrors, httpErrors, performance, screenshots: fs.readdirSync(QA).filter((name) => name.endsWith('.png')), completedAt: new Date().toISOString() };
fs.writeFileSync(path.join(QA, 'report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
