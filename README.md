# SubX

> 把 NAS 里的生肉视频，变成能直接看的双语字幕。

[![Release](https://img.shields.io/github/v/release/MaroD1M/subx)](https://github.com/MaroD1M/subx/releases)
[![License](https://img.shields.io/github/license/MaroD1M/subx)](LICENSE)
[![GHCR](https://img.shields.io/badge/ghcr.io-subx-blue?logo=github)](https://github.com/MaroD1M/subx/pkgs/container/subx)

当前版本：**v2.12.7** · [文档](docs/README.md) · [快速开始](docs/getting-started.md) · [更新日志](CHANGELOG.md)

SubX 是面向 NAS 与自托管环境的 AI 字幕工作台：扫描媒体库，读取内嵌/外挂字幕，或通过语音识别、图像字幕 OCR 生成文本，再调用大模型翻译，最后在浏览器里核对并导出 SRT/ASS。API Key、字幕、媒体和模型都可以留在自己的机器上。

- 支持 OpenAI 兼容、Anthropic、Gemini，以及 Ollama / LM Studio / llama.cpp / vLLM。
- 内置 faster-whisper / Silero VAD 与 Tesseract / RapidOCR，无需额外服务。
- 支持字幕覆盖检查、目录监控、术语库、翻译记忆、版本对比和 Sonarr / Radarr 等 Webhook。
- 字幕输出使用标准语言标记：仅译文 `影片名.zh-CN.srt`、双语对照 `影片名.bilingual.zh-CN.srt`、仅原文字幕 `影片名.original.en.srt`（源语言未知时为 `und`），Emby / Jellyfin / Plex 可直接识别语言。
- 外观支持字体大小、界面密度、主题色预设与自定义颜色、深色模式；Logo、favicon、Apple Touch Icon 与页面主题同步。
- 触控端 `/touch`：手机与平板独立的触控布局，覆盖文件浏览、任务配置、字幕样式、字幕核对、任务历史与外观设置；批量任务、自动化、完整设置等复杂功能引导使用大屏或桌面端。

## 界面预览

| 首页工作台 | 字幕核对 |
| --- | --- |
| ![首页工作台](docs/images/preview-home.png) | ![字幕核对](docs/images/preview-review.png) |

| 自动化 | 语音识别来源 |
| --- | --- |
| ![自动化](docs/images/preview-automation.png) | ![语音识别来源](docs/images/preview-asr.png) |

| 覆盖检查 | 翻译历史 |
| --- | --- |
| ![覆盖检查](docs/images/preview-coverage.png) | ![翻译历史](docs/images/preview-history.png) |

| 设置与外观 | 任务详情 |
| --- | --- |
| ![设置与外观](docs/images/preview-settings.png) | ![任务详情](docs/images/preview-task.png) |

| 媒体库管理 | AI 校对 |
| --- | --- |
| ![媒体库管理](docs/images/preview-media-libraries.png) | ![AI 校对](docs/images/preview-review-ai.png) |

| 移动端首页 | 移动端文件设置 |
| --- | --- |
| ![移动端首页](docs/images/preview-mobile.png) | ![移动端文件设置](docs/images/preview-mobile-file.png) |

| 移动端批量任务 | 移动端字幕核对 |
| --- | --- |
| ![移动端批量任务](docs/images/preview-mobile-batch.png) | ![移动端字幕核对](docs/images/preview-mobile-review.png) |

| 触控端文件 | 触控端字幕样式 |
| --- | --- |
| ![触控端文件](docs/images/preview-touch-files.png) | ![触控端字幕样式](docs/images/preview-touch-style.png) |

| 触控端字幕核对 |  |
| --- | --- |
| ![触控端字幕核对](docs/images/preview-touch-review.png) |  |

## 一键部署

前置要求：Docker 与 Compose v2，x86_64 或 arm64，建议至少 4GB 内存和 2–3GB 镜像空间；ASR 模型目录另预留 10–20GB。

把下面内容保存为 `docker-compose.yml`，将 `/path/to/your/media` 改成自己的媒体目录即可：

```yaml
services:
  subx:
    image: ghcr.io/marod1m/subx:v2.12.7
    container_name: subx
    restart: unless-stopped
    ports:
      - "3000:3000"
    environment:
      TZ: Asia/Shanghai
      VIDEO_DIR: /media
      DB_PATH: /app/db/subx.db
      PUID: 1001
      PGID: 1001
      SUBX_ALL_IN_ONE: "true"
      ASR_AUTO_DOWNLOAD: "false"
      # 建议设置：至少 32 位随机字符串
      # SUBX_SECRET_KEY: change-me
    volumes:
      - /path/to/your/media:/media
      - ./data/db:/app/db
      - ./data/temp:/app/temp
      - ./data/backups:/app/backups
      - ./data/models:/models
    healthcheck:
      test: ["CMD-SHELL", "curl -fsS http://127.0.0.1:3000/api/health >/dev/null || exit 1"]
      interval: 30s
      timeout: 5s
      retries: 5
      start_period: 60s
```

```bash
docker compose up -d
```

访问 `http://NAS_IP:3000`，首次进入时设置至少 8 位访问口令，再添加媒体库即可开始。完整参数、NAS 路径和反向代理见 [部署文档](docs/deployment.md)，环境变量见 [环境变量参考](docs/reference/environment.md)。

## 文档

- [文档索引](docs/README.md)：按角色和场景组织的完整入口。
- [快速开始](docs/getting-started.md)：首次配置、媒体库和第一个任务。
- [使用文档](docs/usage.md)：翻译、ASR、OCR、自动化、核对导出。
- [部署文档](docs/deployment.md)：Compose、NAS 路径与反向代理。
- [运维与数据管理](docs/operations.md)：存储、备份、健康检查。
- [升级与回滚](docs/reference/upgrade.md)：版本升级和回滚注意事项。
- [故障排查](docs/troubleshooting.md)：常见报错与 FAQ。
- [维护与架构](docs/development/maintenance.md) / [实测指南](docs/development/testing-guide.md)：开发、测试与发版。
- [参与贡献](CONTRIBUTING.md) / [安全策略](SECURITY.md)：提交问题、代码与安全披露。

## 许可证

本项目基于 [chao-eng/subx](https://github.com/chao-eng/subx) 开发，原项目已停止维护，核心能力与设计思路归功于原作者。

- 项目地址：<https://github.com/MaroD1M/subx>
- 问题反馈：<https://github.com/MaroD1M/subx/issues>
- 许可证：AGPL-3.0，详见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)

Copyright (c) 2026 MaroD1M。上游采用 MIT License，本项目的修改与扩展以 AGPL-3.0 发布；分发衍生作品或通过网络向用户提供服务时，必须按 AGPL-3.0 提供完整对应源码。
