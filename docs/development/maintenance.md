# 维护与架构说明

> 适用版本：v2.13.0
>
> 本文档面向继续开发 SubX 的维护者，说明主要目录、数据缓存、数据库迁移和验证流程。

相关文档：[文档索引](../README.md) · [实测指南](testing-guide.md) · [ASR 基准](asr-benchmark.md)

## 目录职责

| 目录 | 职责 |
|------|------|
| `app/pages` | 路由页面，负责页面编排和少量局部状态 |
| `app/components` | 可复用界面组件，例如 `ReviewEntryCard`、`ReviewProofreadPanel` |
| `app/composables` | 跨页面状态和请求封装，例如配置、监控目录、导航 |
| `server/api` | HTTP 接口，尽量只做参数校验、权限检查和 service 调用 |
| `server/utils` | 业务服务、数据库、翻译、字幕、通知、缓存等 |
| `shared` | 前后端共用的纯函数、枚举、标签和时间工具 |
| `scripts` | 部署、数据库 schema、迁移和运维脚本 |
| `tests` | Playwright E2E/视觉回归；`app/**/__tests__` 放 Vue 组件测试 |

## 前端页面拆分约定

大型页面不要继续在单文件中堆叠。优先拆为：

- 页面级组件：只负责组合各个区块。
- 业务组件：只接收 props、发出事件，不直接访问页面私有状态。
- composable：跨页面或页面内较复杂的状态、请求和 watcher。

当前核对页已拆出：

- `ReviewEntryCard.vue`：单条字幕卡片
- `ReviewGuideModal.vue`：操作指南
- `ReviewProofreadPanel.vue`：AI 校对面板
- `AutomationTokensPanel.vue`：API Token 创建、撤销和列表
- `SettingsStoragePanel.vue`：存储统计与缓存清理
- `SettingsBackupPanel.vue`：自动备份设置、立即备份和备份列表
- `SettingsHealthPanel.vue`：系统体检
- `TaskLogsPanel.vue`：任务日志展示、折叠和滚动
- `useServerFonts.ts`：服务器字体列表与安装状态
- `useFileBrowserCoverage.ts` / `useFileBrowserSearch.ts` / `useFileBrowserBatchOverrides.ts` / `useFileBrowserMedia.ts` / `useFileBrowserFileOperations.ts`：首页覆盖状态、搜索、批量覆盖、轨道/字幕加载与文件操作
- `useFileBrowserTree.ts` / `useFileBrowserLayout.ts` / `useFileBrowserTaskLaunch.ts` / `useFileBrowserSeriesMemory.ts`：首页目录树加载/展开、分栏布局、翻译启动与系列记忆
- `components/file-browser/*.vue`：首页目录树、批量条、批量面板、轨道/翻译/输出分页、操作栏、弹窗、流程面板与移动端流程浮层
- `useDebouncedRef.ts`：统一防抖输入
- `shared/codec.ts`：字幕编码识别与短名展示
- `useNotificationTemplateEditor.ts` / `useNotificationChannelForm.ts`：自动化通知模板编辑与渠道表单
- `useTaskAsrDetails.ts` / `useTaskLogStream.ts` / `useTaskResponses.ts` / `useReviewVersionFlow.ts` / `useReviewRetranslateFlow.ts` / `useReviewExport.ts` / `useReviewSelection.ts`：任务详情 ASR/日志/SSE/用量，以及 Review 选择、导出/预览、版本/A-B/重译流程
- `shared/reviewFilters.ts` / `shared/reviewAnalytics.ts`：核对筛选与分析纯逻辑
- `shared/reviewLabels.ts`：状态、原因和质量标签
- `shared/taskStatus.ts` / `shared/taskViewState.ts` / `shared/taskLabels.ts`：任务状态、视图判断和展示标签
- `shared/reviewVersionFlow.ts` / `shared/format.ts` / `shared/fileBrowserSelection.ts` / `shared/fileBrowserBatch.ts` / `shared/diagnosticsLabels.ts`：Review 版本请求、容量格式化、文件选择/分组、批量任务载荷与诊断标签

## 共享数据缓存

| 缓存 key | 数据 | 失效方式 |
|----------|------|----------|
| `app:config` | `/api/config` | 设置、媒体库、术语、自动化保存后刷新或 `clearNuxtData('app:config')` |
| `app:watch-folders` | `/api/watch-folders` | 监控目录增删改后 `refreshWatch` / `refreshFolders` |
| `task_proofread_cache` | AI 校对结果 | 按任务、类型和指纹判断，字幕内容或模型变化后过期 |

新增共享缓存时必须同时定义：

1. 数据所有者。
2. 何时允许使用旧数据。
3. 哪些写操作必须刷新缓存。
4. 删除任务或清空历史时是否清理。

## 数据库迁移

### 基本原则

- `server/utils/db.ts` 只保留最新完整基线 schema，方便新数据库一次建好。
- 旧数据库通过 `server/utils/migrations.ts` 的版本化 migration 升级。
- 每个 migration 必须有唯一 `version` 和明确 `name`。
- 数据库固定为 SQLite，所有 schema 变更都在 migration 中处理。
- 已发布的 migration 不允许修改，只能新增更高版本。

### 新增 migration

1. 在 `MIGRATIONS` 中增加新版本。
2. 使用条件加列或 `CREATE TABLE IF NOT EXISTS` 等幂等写法。
3. 更新 `server/utils/schema.ts` 的新库基线。
4. 增加 `server/utils/__tests__/migrations.test.ts` 覆盖旧库升级和幂等执行。
5. 执行 `npm test`、`npm run typecheck` 和 `npm run lint`。

### 当前版本

- `1`：基础 schema
- `2`：会话 token 改为 SHA-256 哈希
- `3`：补齐历史列、`translation_mode`、AI 校对缓存和 `sort_order` 回填
- `4`：补充任务日志、任务响应和集成事件去重查询索引
- `5`：ASR 分段检查点和任务 `asr_checkpoint_key`
- `6`：修复已有 v5 数据库缺失 ASR 检查点列/表/索引
- `7`：新增 `subtitle_style_json`
- `8`：任务计时字段与历史任务回填
- `9`：新增 `review_jobs` 后台重译任务表
- `10`：新增系列档案 `series_profiles`
- `11`：新增覆盖索引、自动补齐策略、翻译记忆、媒体元数据缓存和费用表
- `12`：新增任务暂停请求字段 `pause_requested_at` 和覆盖扫描快照 `coverage_snapshots`
- `13`：新增任务批次 `task_batches`、队列暂停控制和任务优先级/计划时间/重试策略
- `14`：新增术语库表，并迁移旧全局/系列术语
- `15`：新增字幕版本快照 `task_review_versions`
- `16`：新增 review_jobs 的 A/B 任务类型和选项字段
- `17`：新增通知投递模板和 Webhook payload 快照字段
- `18`：新增任务 `force_asr_refresh`，控制新建 ASR 任务是否忽略旧识别检查点
- `19`：队列排序新增 `task_jobs.sort_order`/`claimed_at`，按 `priority, next_run_at, created_at, task_id` 回填历史任务排序并补充领取索引
- `20`：任务等待/处理计时新增 `queued_at`、等待/处理/重试等待累计时长和 `attempt_started_at`，回填历史 `queued_at`
- `21`：新增媒体库覆盖忽略规则 `library_coverage_ignores` 及查询索引
- `22`：新增 `task_jobs.wait_started_at` 精确结算单次排队等待
- `23`：新增覆盖持久化状态表 `coverage_persist_state`，记录各 root/语言的最近成功/失败信息
- `24`：新增任务 `history_seq` 和历史序列 `task_sequence`，用于稳定保留真实插入顺序
- `25`：覆盖索引新增 `subtitle_match_source`、`audio_language`、`audio_track_title`，支持中文内容校验和中文音轨状态

SQLite 基线位于 `server/utils/schema.ts`，数据库文件为 `subx.db`。`schemaDrift.test.ts` 会验证基线与 migration 结果一致，修改基线后必须同步 migration。


## 任务状态与队列

任务状态与队列状态分离：

- 活动状态：`queued`、`retrying`、`probing`、`extracting`、`extracting_audio`、`transcribing`、`ocr`、`parsing`、`translating`、`exporting`
- 终态：`done`、`review`、`error`、`cancelled`
- `paused` 不计入活动任务去重，但会保留队列记录，恢复时重新入队。
- `retrying` 必须视为活动任务，避免自动重试期间重复创建同一文件任务。
- 状态集合以 `shared/taskStatus.ts` 为唯一来源；页面和提示标签使用 `shared/taskLabels.ts`。

启动恢复规则：

- 旧 worker 进程已失效时，即使心跳未过期也立即接管。
- 终态任务只同步队列状态，不重新执行。
- 输出锁会检测持有进程 PID，失效锁自动回收。

## API 错误与日志

- 新接口统一使用 `server/utils/apiError.ts` 的 `apiError()` 或 `normalizeApiError()`。
- 未捕获的服务端错误会由 `server/plugins/error-logger.ts` 通过结构化日志记录。
- 服务端源码启用了 ESLint `no-console`；新增服务端日志请使用 `server/utils/logger.ts`。
- `/_nuxt/**` 为哈希资源，默认返回 `cache-control: public, max-age=31536000, immutable`；新增静态资源请使用带哈希文件名或配置独立缓存策略。
- app 源码同样启用了 `no-console`；客户端诊断日志请使用 `app/utils/clientLog.ts`。
- 日志会自动隐藏常见的密钥和 token 字段。
- 5xx 使用 error 级别；401 / 404 使用 debug；其他 4xx 使用 warn。
- 业务路由应尽量只做：权限检查、参数校验、调用 service、返回结果。

## 翻译提示词与日志

- 翻译提示词构造位于 `server/utils/translation.ts`：`formatTargetLanguage` 输出可读语言名，`filterGlossaryForPrompt` 按分块和上下文筛选术语，`buildTranslationPrompt` 组装风格、作品信息、术语、前后文和待翻译条目。
- `TRANSLATION_PROMPT_VERSION` 当前为 `4`，变更提示词时必须递增，避免旧精确缓存被复用。
- 文本解析仍优先序号文本格式，并兼容 JSON 兜底；修改提示词时需保持输出格式与解析器约定一致。
- 翻译阶段日志由 `server/utils/taskTranslate.ts` 写入：准备信息、术语加载/命中、分块待译/上下文/重试/回退、缓存统计和最终汇总。

## 字幕样式与触控核对

- 字幕预设定义在 `shared/subtitleStyles.ts`，默认字号按原文/译文可读比例设置；导出不做分辨率自动缩放或强制比例改写，用户自定义样式按原值输出。
- 触控核对与桌面核对共用 `shared/reviewFilters.ts` 和 `shared/reviewLabels.ts`；新增核对状态或问题原因时必须同步更新共享判定、标签和两端页面。
- 触控端复用 `app/components/touch/*` 与 `app/composables/*`，桌面专属入口通过 `desktop=1` 切换模式；新增能力时同步检查 `shared/touchCapabilities.ts`。

## 常用验证命令

```bash
npm run lint
npm run test
npm run coverage
npm run typecheck
npm run build
npm run test:e2e
PLAYWRIGHT_PRODUCTION=1 npm run test:e2e
npm run test:api
npm run preview:images
npm run test:ocr
npm run check:versions
npm run docs:check
```

CI 会执行：

- 版本号一致性检查 `check:versions`
- 文档检查 `docs:check`：本地链接、锚点、图片、版本号和文档引用的环境变量
- 覆盖率统计范围覆盖 `server/**/*.ts` 与 `shared/**/*.ts`；当前门槛为 statements 51%、branches 43%、functions 57%、lines 54%，后续随测试补齐逐步提高
- 覆盖率报告上传为构建产物
- 前端视觉回归和移动端横向溢出检查
- PR 阶段构建 Docker 镜像并检查 `/api/health`
- 发布镜像前先执行 lint / typecheck / test / build

## 本地与远端清理

### 本地可安全清理

以下目录都是构建、测试或运行缓存，删除后会在下次构建/测试时重新生成：

- `.nuxt/`、`.output/`：Nuxt 开发与构建产物。
- `.test-artifacts/`、`test-results/`、`playwright-report/`：E2E、失败重跑和报告产物。
- `temp/`：实景预览、临时字幕、AI 请求日志等运行缓存。
- `db/logs/`：任务日志；删除日志不会删除 `db/subx.db` 中的任务记录。
- Python `__pycache__/`、`.pytest_cache/`。

不要删除：

- `db/subx.db`：SQLite 数据库。
- `data/`、模型目录、媒体库挂载目录。
- `docs/images/`、`tests/e2e/visual.spec.ts-snapshots/` 等已纳入版本管理的基线文件。

### 远端清理

- GHCR 通过 `Cleanup Old Container Images` workflow 保留最近 2 个正式 release 和 `latest`，删除更早 tag 及超期无 tag manifest。
- GitHub Releases 仅保留最近 2 个正式版本；历史 Git tag 保留用于追溯。
- Actions artifacts 和 caches 定期清理；旧 workflow run 如无保留价值可删除，但不要删除当前 release 的构建记录。
- Dependabot 已合入或无 PR 的远端分支可以删除，后续会自动重新创建。

## 依赖与版本管理

- `.github/dependabot.yml` 每周检查 npm、GitHub Actions 和 Python 依赖。
- 版本号分布在多个文件中，发版前必须执行：

```bash
npm run check:versions
```

检查范围包括 README、`docs/` 全量文档、Dockerfile、Compose、`.env.example`、OpenAPI、镜像清理 workflow 和拉取脚本。

## 文档结构

- `README.md`：项目门面、快速开始和文档入口，不放版本升级说明。
- `docs/README.md`：按角色和场景组织的文档索引。
- `docs/getting-started.md`、`docs/guide/*`：面向使用者的功能文档。
- `docs/deployment.md`、`docs/reference/*`、`docs/operations.md`：部署、参数和运维。
- `docs/troubleshooting.md`：统一故障排查入口。
- `docs/development/*`：维护、测试和基准等开发文档。

版本变更和升级注意事项只写在 `CHANGELOG.md`，不要在 README 或功能文档中重复维护。

## 发版流程

1. 确认 `CHANGELOG.md` 已把 `Unreleased` 改为正式版本和发布日期。
2. 更新 `package.json` 版本：`npm version x.y.z --no-git-tag-version`。
3. 同步 README、docs、Dockerfile、Compose、`.env.example`、OpenAPI、镜像清理 workflow 和拉取脚本。
4. 执行 `npm run check:versions`。
5. 执行完整验证：`lint`、`typecheck`、`test`、`test:api`、`test:e2e`、`build`。
6. 更新文档截图：`npm run preview:images`。本机需安装 `fonts-noto-cjk` / `fonts-wqy-microhei`（或等价中文字体），否则截图中的中文会显示为方框；CI 已安装对应字体。
7. 推送 `master`，等待 CI 和主镜像构建全部成功。
8. 打正式 tag：`git tag vX.Y.Z && git push origin vX.Y.Z`。
9. 检查 GHCR 上 `latest`、`X.Y.Z` 和 `vX.Y.Z` 标签指向同一 digest。

## 发版注意

- 版本号目前分布在多个文件中，发版前必须执行 `npm run check:versions`。
- 普通分支推送不会触发构建；只有创建新的 `v*` 版本标签才会构建并发布镜像。PR 仅做校验，不推送镜像。
- 数据目录、数据库和模型目录升级前应备份。
- 新 migration 必须同时更新 SQLite 基线、migration 测试和本文档的迁移列表。
