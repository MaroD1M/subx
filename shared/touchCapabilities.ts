export type TouchCapabilityLevel = 'full' | 'desktop-only'

export interface TouchCapability {
  id: string
  label: string
  description: string
  icon: string
  level: TouchCapabilityLevel
  touchPath?: string
  desktopPath?: string
}

export const TOUCH_CAPABILITIES: TouchCapability[] = [
  {
    id: 'files',
    label: '文件浏览与筛选',
    description: '切换媒体库、展开目录、筛选视频和外挂字幕',
    icon: 'i-lucide-file-video-2',
    level: 'full',
    touchPath: '/touch'
  },
  {
    id: 'configure',
    label: '单文件任务配置',
    description: '字幕/音频轨道、语音识别、输出模式、格式和翻译风格',
    icon: 'i-lucide-sliders-horizontal',
    level: 'full',
    touchPath: '/touch/configure'
  },
  {
    id: 'style',
    label: '触控字幕样式编辑',
    description: '预设、字号、边距、颜色、描边、背景框和样式预览',
    icon: 'i-lucide-palette',
    level: 'full',
    touchPath: '/touch/configure'
  },
  {
    id: 'task',
    label: '任务进度与常用操作',
    description: '查看进度和日志，暂停、继续、取消或下载字幕',
    icon: 'i-lucide-activity',
    level: 'full',
    touchPath: '/touch/history'
  },
  {
    id: 'review',
    label: '字幕核对基础编辑',
    description: '搜索筛选字幕，修改最终导出，保存并导出结果',
    icon: 'i-lucide-list-checks',
    level: 'full',
    touchPath: '/touch/history'
  },
  {
    id: 'history',
    label: '翻译历史',
    description: '按状态筛选和搜索任务，进入详情或核对',
    icon: 'i-lucide-history',
    level: 'full',
    touchPath: '/touch/history'
  },
  {
    id: 'appearance',
    label: '外观与触控设置',
    description: '深色模式、字体大小、界面密度和主题色',
    icon: 'i-lucide-settings',
    level: 'full',
    touchPath: '/touch/settings'
  },
  {
    id: 'batch-queue',
    label: '批量任务与队列重排',
    description: '批量多选、批量入队、队列排序和运行与诊断',
    icon: 'i-lucide-layers',
    level: 'desktop-only',
    desktopPath: '/history'
  },
  {
    id: 'review-advanced',
    label: 'AI 校对、版本 A/B、波形精调',
    description: 'AI 校对与术语建议、版本回滚、时间轴与波形拖动、高级导出',
    icon: 'i-lucide-brain-circuit',
    level: 'desktop-only',
    desktopPath: '/history'
  },
  {
    id: 'automation',
    label: '自动化与通知',
    description: '监控目录、正则过滤、历史回填、通知渠道、Webhook 与模板',
    icon: 'i-lucide-workflow',
    level: 'desktop-only',
    desktopPath: '/automation'
  },
  {
    id: 'media-libraries',
    label: '媒体库管理',
    description: '新增/编辑/排序媒体库、路径检测和挂载排障',
    icon: 'i-lucide-library-big',
    level: 'desktop-only',
    desktopPath: '/media-libraries'
  },
  {
    id: 'glossary',
    label: '术语库管理',
    description: '术语批量维护、导入导出、冲突处理和快照回滚',
    icon: 'i-lucide-book-open',
    level: 'desktop-only',
    desktopPath: '/glossary'
  },
  {
    id: 'coverage',
    label: '覆盖检查与忽略规则',
    description: '覆盖扫描、分组查看、批量忽略和自动补齐策略',
    icon: 'i-lucide-list-checks',
    level: 'desktop-only',
    desktopPath: '/coverage'
  },
  {
    id: 'settings-advanced',
    label: '完整服务设置',
    description: 'AI、ASR、OCR、模型下载、高级参数、存储备份和系统体检',
    icon: 'i-lucide-settings',
    level: 'desktop-only',
    desktopPath: '/settings'
  },
  {
    id: 'api-tokens',
    label: 'API Token 与外部集成',
    description: '创建 API Token、渠道配置、集成事件与安全权限',
    icon: 'i-lucide-key-round',
    level: 'desktop-only',
    desktopPath: '/automation?tab=api'
  }
]

export const TOUCH_FULL_FEATURES = TOUCH_CAPABILITIES.filter(item => item.level === 'full')
export const TOUCH_DESKTOP_ONLY_FEATURES = TOUCH_CAPABILITIES.filter(item => item.level === 'desktop-only')

export interface DesktopFeatureNotice {
  id: string
  title: string
  message: string
  actionTo: string
  actionLabel: string
}

export function resolveDesktopFeatureNotice(path: string, queryTab = ''): DesktopFeatureNotice | null {
  const normalized = String(path || '').replace(/\/+$/, '') || '/'

  if (normalized === '/automation' || normalized.startsWith('/automation/')) {
    return {
      id: 'automation',
      title: '自动化配置更适合桌面端',
      message: '监控目录、正则过滤、通知渠道、Webhook 与 API Token 涉及较多表单和批量操作，建议在平板横屏或桌面端完成。',
      actionTo: '/touch/settings',
      actionLabel: '查看触控端可用功能'
    }
  }
  if (normalized === '/media-libraries' || normalized.startsWith('/media-libraries/')) {
    return {
      id: 'media-libraries',
      title: '媒体库管理建议使用大屏设备',
      message: '新增媒体库、路径检测、排序和挂载排障更适合在桌面端操作；手机端可继续浏览已启用的媒体库。',
      actionTo: '/touch',
      actionLabel: '返回触控端文件页'
    }
  }
  if (normalized === '/glossary' || normalized.startsWith('/glossary/')) {
    return {
      id: 'glossary',
      title: '术语库管理建议使用桌面端',
      message: '批量维护术语、导入导出和快照回滚在桌面端更清晰；手机端翻译时会自动应用现有术语。',
      actionTo: '/touch/settings',
      actionLabel: '查看触控端可用功能'
    }
  }
  if (normalized === '/coverage' || normalized.startsWith('/coverage/')) {
    return {
      id: 'coverage',
      title: '覆盖检查批量处理建议使用大屏设备',
      message: '覆盖扫描、批量忽略和自动补齐规则在桌面端更易核对；手机端仍可查看当前页面。',
      actionTo: '/touch',
      actionLabel: '返回触控端文件页'
    }
  }
  if (normalized === '/settings' || normalized.startsWith('/settings/')) {
    if (queryTab === 'appearance') return null
    return {
      id: 'settings-advanced',
      title: '完整服务设置建议使用桌面端',
      message: 'AI、ASR、OCR、模型下载、存储备份和系统体检表单较长；外观和触控设置可直接在触控端完成。',
      actionTo: '/touch/settings',
      actionLabel: '打开触控端设置'
    }
  }
  const reviewMatch = normalized.match(/^\/review\/([^/]+)$/)
  if (reviewMatch) {
    const taskId = reviewMatch[1]!
    return {
      id: `review-advanced:${taskId}`,
      title: '高级字幕核对更适合大屏设备',
      message: 'AI 校对、版本 A/B、波形精调与高级导出保留在桌面端；常用编辑、保存和导出可在触控端完成。',
      actionTo: `/touch/review/${taskId}`,
      actionLabel: '使用触控端核对'
    }
  }
  return null
}
