# SubX

> 把 NAS 里的生肉视频，变成能直接看的双语字幕。

[![Release](https://img.shields.io/github/v/release/MaroD1M/subx)](https://github.com/MaroD1M/subx/releases)
[![License](https://img.shields.io/github/license/MaroD1M/subx)](LICENSE)
[![GHCR](https://img.shields.io/badge/ghcr.io-subx-blue?logo=github)](https://github.com/MaroD1M/subx/pkgs/container/subx)

当前版本：**v2.12.8** · [文档](docs/README.md) · [快速开始](docs/getting-started.md) · [更新日志](CHANGELOG.md)

SubX 是面向 NAS 与自托管环境的 AI 字幕工作台：扫描媒体库，读取内嵌/外挂字幕，或通过 ASR / OCR 生成文本，再调用大模型翻译，并在浏览器里核对、导出 SRT/ASS。媒体、字幕、API Key 与模型均可留在本地。

- 支持 OpenAI 兼容、Anthropic、Gemini，以及 Ollama / LM Studio / llama.cpp / vLLM。
- 内置语音识别与图像字幕 OCR，支持覆盖检查、目录监控、术语库、翻译记忆和自动化通知。
- 桌面端 `/` 提供完整工作台，触控端 `/touch` 适配手机与平板横屏双栏；手机首次访问自动进入触控端并记住手动选择。
- 输出标准语言标记，Emby / Jellyfin / Plex 可直接识别。

## 界面预览

| 桌面端 · 视频翻译 | 桌面端 · 字幕核对 |
| --- | --- |
| ![桌面端工作台](docs/images/preview-home.png) | ![字幕核对](docs/images/preview-review.png) |
| 触控端 · 文件浏览 | 触控端 · 字幕样式 |
| ![触控端文件](docs/images/preview-touch-files.png) | ![触控端字幕样式](docs/images/preview-touch-style.png) |

## 快速部署

前置要求：Docker 与 Compose v2，x86_64 或 arm64，建议至少 4GB 内存和 2–3GB 镜像空间；ASR 模型目录另预留 10–20GB。

保存为 `docker-compose.yml`，将 `/path/to/your/media` 改为自己的媒体目录：

```yaml
services:
  subx:
    image: ghcr.io/marod1m/subx:v2.12.8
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

访问 `http://NAS_IP:3000`，首次进入设置至少 8 位访问口令，再添加媒体库即可开始。完整参数见 [部署文档](docs/deployment.md) 与 [环境变量参考](docs/reference/environment.md)。

## 文档

- [文档索引](docs/README.md) · [快速开始](docs/getting-started.md) · [使用文档](docs/usage.md)
- [部署文档](docs/deployment.md) · [运维与数据管理](docs/operations.md) · [故障排查](docs/troubleshooting.md)
- [升级与回滚](docs/reference/upgrade.md) · [维护与架构](docs/development/maintenance.md) · [实测指南](docs/development/testing-guide.md)
- [参与贡献](CONTRIBUTING.md) · [安全策略](SECURITY.md)

## 许可证

本项目基于 [chao-eng/subx](https://github.com/chao-eng/subx) 开发，原项目已停止维护，核心能力与设计思路归功于原作者。

- 项目地址：<https://github.com/MaroD1M/subx>
- 问题反馈：<https://github.com/MaroD1M/subx/issues>
- 许可证：AGPL-3.0，详见 [LICENSE](LICENSE) 与 [NOTICE.md](NOTICE.md)

Copyright (c) 2026 MaroD1M。上游采用 MIT License，本项目的修改与扩展以 AGPL-3.0 发布；分发衍生作品或通过网络向用户提供服务时，必须按 AGPL-3.0 提供完整对应源码。
