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
- 本地及远端网页可选调用 Pro 重排序，并回查词条证据、来源和追踪 ID。
- 桌面与窄屏布局；所有对话框支持关闭按钮、Esc 和背景关闭。

## 数据与结构

- `public/data/`：由现有工作簿生成的只读 JSON 数据。
- `src/pages/`：检索、审核、导入、资源、规则预检页面。
- `src/components/`：词条证据详情与状态组件。
- `src/lib/`：数据加载、导入解析、候选召回、匹配、复制与导出。
- `server/rerankPlugin.mjs`：仅在本机 Vite 开发服务运行的鉴权重排序代理。
- `scripts/verify.mjs`：真实 Chrome 端到端验证。

## 本地网页 Pro 证据重排

首次配置时，在本项目目录执行（PowerShell）：

```powershell
Copy-Item .env.example .env.local
```

在本机 `.env.local` 中设置：

```dotenv
SILICONFLOW_API_KEY=你的硅基流动密钥
SILICONFLOW_RERANK_MODEL=Pro/BAAI/bge-reranker-v2-m3
WTR_API_ACCESS_TOKEN=独立的本机访问令牌
```

访问令牌不得复用硅基流动密钥。可在本机 PowerShell 用以下命令生成强随机令牌，再写入上述配置：

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
```

启动 `npm run dev`，进入「AI 审校预检」，把 `WTR_API_ACCESS_TOKEN` 复制到「访问令牌」并点击「运行 Pro 证据重排」。可以只粘贴令牌值，也可以粘贴完整的 `WTR_API_ACCESS_TOKEN=...` 行；前后空格及成对引号会自动去除。Kimi Work 若重新分配本机预览端口，回环地址端口仍可正常工作。

安全与数据边界：

- 硅基流动密钥只由 Vite 的 Node 配置进程读取，不使用 `VITE_*` 暴露。
- 网页访问令牌仅保存在当前 React 页面内存，不写 `localStorage` 或 `sessionStorage`，刷新后需重新填写。
- 网页仅发送英文原文及候选 ID／文本；中文译文框不上传。来源、页码和证据由本地词条 ID 回连。
- 代理具备独立 Bearer 鉴权、来源检查、128 KiB 请求上限、每令牌与 IP 20 次／分钟限流、全局并发上限 8 和 45 秒上游超时。
- 限流为单实例固定窗口；重启后重置，不是跨实例持久化限流。
- 生产静态构建不包含本机代理；公开版通过单独部署的远端 API 调用重排序。

## 远端网页 Pro 证据重排

公开网页为 https://francis-lq.github.io/wtr-trans/ ，重排序 API 为 `https://2f5zvyhkdc5zq.kimi.site`。

远端 API 的网站密钥通过 Kimi 项目的「设置 → 网站密钥」配置，不进入前端、GitHub 或版本快照。公开网页用户仍需在「AI 审校预检」中输入独立访问令牌；硅基流动密钥不下发到浏览器。

远端服务不使用 Cookie，业务请求使用 Bearer 令牌。托管代理会额外注入宽松 CORS 头，因此不能把托管层 CORS 当作访问控制；令牌保密、应用层来源检查、限流和超时仍是必要边界。

## 硅基流动重排序命令行工具

该工具先从真实术语 JSON 中本地召回少量候选，再调用 `POST https://api.siliconflow.cn/v1/rerank`，并用返回索引还原词条 ID、版本、页码和来源。它是接口验证工具，不是已完成的向量检索或自动翻译服务。

```bash
# 不发送网络请求，仅检查查询、候选和请求结构
npm run rerank -- --query "duty-free quota-free market access" --dry-run

# 发送真实重排序请求
npm run rerank -- --query "DFQF"

# 可选：纳入 OCR 历史候选、输出结构化结果
npm run rerank -- --query "经认证的经营者" --include-legal --json
```

`.env.local` 已被 Git 忽略；`.env.example` 只保存空配置和模型名称。不要把密钥或访问令牌贴到网页公开内容、聊天或 GitHub。

## 验证

启动本地服务后运行（会自动生成原创小型测试夹具）：

```bash
npm run verify
```

当前通用验证覆盖 28 项检查，包括真实 XLSX 上传、审核状态、下载、剪贴板、窄屏导航、零控制台错误、零未捕获异常及零 HTTP 错误。

```bash
# 无网络、无真实密钥：CLI、代理、鉴权、映射、CORS 与限流测试
npm run test:rerank

# 另一终端保持 npm run dev 运行：真实 Pro 网页请求与证据回查
npm run verify:rerank:live
```

真实网页验收覆盖 18 项检查，包括错误令牌 401、请求数据边界、真实 Pro 返回、DFQF 来源回查、追踪 ID、令牌不落盘、375px 布局及零非预期浏览器错误。可通过 `CHROME_PATH`、`WTO_BASE_URL`、`WTO_TEST_XLSX` 和 `WTO_TEST_XLSX_ROWS` 指定浏览器、测试地址及可选完整 Excel 测试文件。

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
- 本地及远端网页均可选 Pro 重排，但尚未连接翻译生成模型。
- 公开演示地址：https://francis-lq.github.io/wtr-trans/ 。公众版只能使用经批准且权利状态适合公开的子集。
- 候选、专业复核、本地确认和正式批准必须继续保持为不同状态。
