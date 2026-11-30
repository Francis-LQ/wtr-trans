# WTO 贸易术语工作台（本地 MVP）

面向专业译员的本地优先术语检索、证据回查、批量导入与审核工作台。非 WTO 官方产品，不表示 WTO 官方中文标准。

## 运行

```bash
npm install
npm run dev -- --host 0.0.0.0 --port 7100
```

生产构建与预览：

```bash
npm run build
npm run preview -- --host 0.0.0.0 --port 7100
```

## 已实现

- 检索 767 条缩略语主表，并可选择纳入 4,437 条大辞典 OCR 历史候选。
- 查看中英文、条目 ID、版本关系、原书页码、证据和来源链接；导出检索结果。
- 23 条现有签批任务与本地上传任务；支持本地同意、修改、退回、筛选和导出。
- 上传 XLSX、CSV、TSV、JSON、JSONL、TBX、TMX、TXT；批量粘贴；识别新增、重复、冲突、变体和疑似新义。
- WTR 2025 章节 B/C/D、WTR 2026 摘要、WTOTERM、WTO 三语语料库及工具书资源登记。
- 本地确定性术语规则预检与 AI／CAT 接口契约示例。
- 桌面与窄屏布局；所有对话框支持关闭按钮、Esc 和背景关闭。

## 数据与结构

- `public/data/`：由现有工作簿生成的只读 JSON 数据。
- `src/pages/`：检索、审核、导入、资源、规则预检页面。
- `src/components/`：词条证据详情与状态组件。
- `src/lib/`：数据加载、导入解析、匹配、复制与导出。
- `scripts/verify.mjs`：真实 Chrome 端到端验证。

## 验证

启动本地服务后运行（会自动生成原创小型测试夹具）：

```bash
npm run verify
```

可通过 `CHROME_PATH`、`WTO_BASE_URL`、`WTO_TEST_XLSX` 和 `WTO_TEST_XLSX_ROWS` 指定浏览器、测试地址及可选完整 Excel 测试文件。

当前验证覆盖 28 项检查，包括真实 XLSX 上传、审核状态、下载、剪贴板、窄屏导航、零控制台错误、零未捕获异常及零 HTTP 错误。生产依赖安全审计为 0 个已知漏洞。

## 硅基流动重排序联通测试

该工具先从真实术语 JSON 中本地召回少量候选，再调用 `POST https://api.siliconflow.cn/v1/rerank`，并用返回索引还原词条 ID、版本、页码和来源。它是接口验证工具，不是已完成的向量检索或自动翻译服务。

在本项目目录执行一次（PowerShell）：

```powershell
Copy-Item .env.example .env.local
```

在本机 `.env.local` 中填写 `SILICONFLOW_API_KEY`，不要把密钥贴到网页、聊天或 GitHub。默认模型为 `BAAI/bge-reranker-v2-m3`，可在该文件中改为账户已开通的 Pro 档位。

```bash
# 不发送网络请求，仅检查查询、候选和请求结构
npm run rerank -- --query "duty-free quota-free market access" --dry-run

# 发送真实重排序请求
npm run rerank -- --query "DFQF"

# 可选：纳入 OCR 历史候选、输出结构化结果
npm run rerank -- --query "经认证的经营者" --include-legal --json

# 无网络、无密钥的映射与错误处理测试
npm run test:rerank
```

`.env.local` 已被 Git 忽略；`.env.example` 只保存空配置和模型名称。公开 GitHub Pages 静态版不读取此密钥，也未增加浏览器端 API 调用。

## GitHub Pages 发布准备

`.github/workflows/pages.yml` 在推送到 `main` 时只执行构建并保存 `dist` 构件，不自动公开部署。

准备公开时，仓库所有者需先在 **Settings → Pages → Build and deployment** 选择 **GitHub Actions**，然后在 Actions 中手动运行 **Build and optional Pages deployment**，并将 `publish` 设为 `true`。在确认公共检索内容、版权和免责声明前，不应执行该发布步骤。

## 许可与贡献

- 软件代码采用 [MIT License](LICENSE)。
- 项目原创或已获授权的数据与内容采用 [CC BY 4.0（限定范围）](LICENSE-DATA.md)。
- 第三方工具书、WTO 资料、OCR 页图及其他来源内容不随本项目重新许可，详见 `LICENSE-DATA.md`。
- 术语、代码、AI 辅助贡献和验证流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 明确边界

- 本原型无服务端数据库、账号或云端持久化；本地审核状态仅保存在当前浏览器 `localStorage`。
- PDF／DOCX 上传只登记文件，正式上线需接入后台 OCR 和结构解析。
- AI 页面只运行本地确定性规则，未连接 AI 模型。
- 公开演示地址：https://francis-lq.github.io/wtr-trans/ 。公众版只能使用经批准且权利状态适合公开的子集。
- 候选、专业复核、本地确认和正式批准必须继续保持为不同状态。
