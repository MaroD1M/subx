# SubX 使用文档

> 适用版本：v2.12.8
>
> 本页是使用文档入口。旧版 `usage.md` 的章节已拆分到下面的页面，收藏的旧链接可以从这里继续进入。

## 触控端与设备选择

- **手机与平板**：首次访问 `/` 会自动进入触控端 `/touch`，并记住上次选择；也可通过传统页面头部的「触控端」按钮或触控端头部的「桌面版」按钮切换。使用 `/?classic=1` 可直接固定桌面版，`/?touch=1` 可固定触控端。
- **触控端功能**：保留文件浏览、任务配置、字幕样式、任务进度、字幕核对、历史和外观设置等高频流程。
- **平板横屏**：触控端会自动切换为双栏工作台，适合配置与核对并排操作；支持批量多选和批量任务设置。
- **桌面端**：访问 `/` 使用完整工作台。自动化、媒体库管理、术语库批量维护、覆盖规则、完整 AI/ASR/OCR 设置及高级字幕核对建议在桌面端或大屏设备完成。
- 手机/平板访问复杂桌面页面时会显示大屏提示，并提供返回触控端或触控替代入口。

## 第一次使用

| 文档 | 内容 |
| --- | --- |
| [快速开始](getting-started.md) | 首次访问、AI 接口、媒体库、第一个翻译任务、任务管理 |
| [部署文档](deployment.md) | Docker Compose、NAS 路径和反向代理 |

## 功能文档

| 文档 | 内容 |
| --- | --- |
| [翻译设置](guide/translation.md) | AI 连接、翻译行为、性能参数、智能增强、质量校验、风格和术语表 |
| [媒体库与语音识别](guide/media-asr.md) | 文件浏览、字幕轨道、覆盖检查、批量任务和 ASR |
| [图像字幕 OCR](guide/ocr.md) | PGS / VobSub / DVD 图像字幕处理 |
| [自动化与集成](guide/automation.md) | 监控目录、过滤规则、通知、API Token、Sonarr/Radarr/Jellyfin 等 |
| [核对与导出](guide/review-export.md) | 字幕核对、批量重译、时间编辑、实时预览和导出格式 |

## 参考与运维

| 文档 | 内容 |
| --- | --- |
| [环境变量参考](reference/environment.md) | 主镜像、ASR、OCR、数据库和多 Worker 变量 |
| [运维与数据管理](operations.md) | 存储与缓存、备份恢复、健康检查和多 Worker |
| [升级与回滚](reference/upgrade.md) | 通用升级步骤和回滚注意事项 |
| [故障排查](troubleshooting.md) | 任务日志、常见报错和 FAQ |

## 开发文档

| 文档 | 内容 |
| --- | --- |
| [维护与架构说明](development/maintenance.md) | 目录职责、共享缓存、数据库迁移和发版流程 |
| [实测指南](development/testing-guide.md) | 真实 NAS 和单镜像回归清单 |
| [ASR 基准](development/asr-benchmark.md) | 11 语言基准脚本与结果模板 |

完整文档索引见 [docs/README.md](README.md)。
