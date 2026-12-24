import { test, expect } from './fixtures'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import Database from 'better-sqlite3'
import { join } from 'path'
import { expectNoSeriousA11y, seedProofreadCache, seedTasks, setupAuth } from './helpers'

test.describe.configure({ mode: 'serial' })

let authState: Awaited<ReturnType<import('@playwright/test').APIRequestContext['storageState']>> | null = null

test.beforeAll(async ({ request }) => {
  await request.get('/api/auth/status')
  await setupAuth(request)
  authState = await request.storageState()
  seedTasks()
})

test.beforeEach(async ({ page }) => {
  if (authState) await page.context().addCookies(authState.cookies)
})

test('client navigation updates active nav and page content', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('文件浏览器')).toBeVisible()
  await page.locator('aside').getByRole('link', { name: '翻译历史' }).click()
  await expect(page).toHaveURL(/\/history$/)
  await expect(page.getByRole('heading', { name: '翻译历史' })).toBeVisible()
  await expect(page.locator('aside').getByRole('link', { name: '翻译历史' })).toHaveAttribute('aria-current', 'page')
})

test('workflow dock opens the static step guide on narrow screens', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 })
  await page.goto('/')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  const dock = page.getByRole('button', { name: /打开翻译流程/ })
  await expect(dock).toBeVisible()
  await expect(dock).not.toContainText(/\d+\/\d+/)
  await dock.click()
  const panel = page.getByRole('dialog', { name: '打开翻译流程' })
  await expect(panel.getByText('翻译流程', { exact: true })).toBeVisible()
  await expect(panel.getByText('选择视频或字幕', { exact: true })).toBeVisible()
  await expect(panel.getByText('确认轨道与输出', { exact: true })).toBeVisible()
  await expect(panel.getByText('开始翻译', { exact: true })).toBeVisible()
  await expect(panel.getByText('第 1 步 / 3')).toHaveCount(0)
})

test('desktop workflow dock opens the static step guide', async ({ page }) => {
  await page.goto('/')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  const dock = page.getByRole('button', { name: /打开翻译流程/ })
  await expect(dock).toBeVisible()
  await expect(dock).not.toContainText(/\d+\/\d+/)
  await dock.click()
  const panel = page.getByRole('dialog', { name: '打开翻译流程' })
  await expect(panel.getByText('翻译流程', { exact: true })).toBeVisible()
  await expect(panel.getByText('选择视频或字幕', { exact: true })).toBeVisible()
  await expect(panel.getByText('确认轨道与输出', { exact: true })).toBeVisible()
  await expect(panel.getByText('开始翻译', { exact: true })).toBeVisible()
})

test('history status and path filters update results', async ({ page }) => {
  await page.goto('/history')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await page.getByLabel('状态筛选').click()
  await page.getByRole('option', { name: '失败' }).click()
  await expect(page.getByText('共 1 条', { exact: true })).toBeVisible()
  await expect(page.getByText('Example.Movie.2024.mkv').first()).toBeVisible()
  await expect(page.getByText('Demo.Show.S01E01.mkv', { exact: true })).toHaveCount(0)

  await page.getByRole('button', { name: '清空筛选' }).click()
  await page.getByLabel('搜索文件路径').fill('S01E02')
  await expect(page.getByText('共 1 条', { exact: true })).toBeVisible()
  await expect(page.getByText('Demo.Show.S01E02.mkv').first()).toBeVisible()
  await expect(page.getByText('Demo.Show.S01E01.mkv', { exact: true })).toHaveCount(0)
})

test('shared config and watch folder caches avoid duplicate requests on navigation', async ({ page }) => {
  let configRequests = 0
  let watchFoldersRequests = 0
  page.on('request', request => {
    if (request.method() !== 'GET') return
    const pathname = new URL(request.url()).pathname
    if (pathname === '/api/config') configRequests += 1
    if (pathname === '/api/watch-folders') watchFoldersRequests += 1
  })
  await page.goto('/')
  await expect(page.getByText('文件浏览器')).toBeVisible()
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await page.locator('aside').getByRole('link', { name: '媒体库' }).click()
  await expect(page).toHaveURL(/\/media-libraries$/)
  await expect(page.getByLabel('搜索媒体库')).toBeVisible()
  await page.locator('aside').getByRole('link', { name: '设置' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByRole('heading', { name: '设置' })).toBeVisible()
  await page.locator('aside').getByRole('link', { name: '自动化' }).click()
  await expect(page).toHaveURL(/\/automation(?:\?tab=folders)?$/)
  await expect(page.getByRole('heading', { name: '自动化' })).toBeVisible()
  expect(configRequests).toBe(0)
  expect(watchFoldersRequests).toBeLessThanOrEqual(1)
})

test('subtitle output tab uses shared labels and sends a structured style', async ({ page }) => {
  await page.route('**/api/tracks**', route => route.fulfill({
    json: {
      tracks: [{ index: 2, codec: 'subrip', language: 'eng', title: 'English', isDefault: true, isSupported: true }],
      audioTracks: [{ index: 1, codec: 'aac', language: 'eng', channels: 2, isDefault: true }],
      duration: 120
    }
  }))
  let taskBody: any = null
  await page.route('**/api/task', async route => {
    taskBody = route.request().postDataJSON()
    await route.fulfill({ json: { taskId: 'subtitle-style-test', taskIds: ['subtitle-style-test'] } })
  })

  await page.goto('/')
  const tree = page.getByRole('tree', { name: '文件目录树' })
  await tree.getByText('Shows', { exact: true }).click()
  await tree.getByText('Demo Show', { exact: true }).click()
  await tree.getByText('Demo.Show.S01E02.mkv', { exact: true }).click()
  await expect(page.getByText('1920 × 1080 预览')).toHaveCount(0)
  await page.getByRole('tab', { name: '翻译设置' }).first().click()
  await expect(page.getByLabel('目标语言')).toHaveCount(0)
  await page.getByRole('tab', { name: '字幕输出' }).first().click()

  await expect(page.getByLabel('目标语言')).toBeVisible()
  await expect(page.getByText('样式预设')).toBeVisible()
  await expect(page.getByText('字幕输出', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('bilingual_simple')).toHaveCount(0)
  await expect(page.getByText('1920 × 1080 预览')).toBeVisible()

  await page.getByRole('button', { name: '开始翻译' }).click()
  await expect.poll(() => Boolean(taskBody?.subtitleStyle), { timeout: 5000 }).toBe(true)
  expect(taskBody.subtitleStyle.presetId).toBeTruthy()
  expect(taskBody.subtitleStyle.translated.fontSize).toBeGreaterThan(0)
})

test('subtitle background color reaches real preview and task output style', async ({ page }) => {
  await page.route('**/api/tracks**', route => route.fulfill({
    json: {
      tracks: [{ index: 2, codec: 'subrip', language: 'eng', title: 'English', isDefault: true, isSupported: true }],
      audioTracks: [{ index: 1, codec: 'aac', language: 'eng', channels: 2, isDefault: true }],
      duration: 120
    }
  }))
  const previewBodies: any[] = []
  await page.route('**/api/preview/frame', async route => {
    previewBodies.push(route.request().postDataJSON())
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lZ9WAAAAAElFTkSuQmCC', 'base64')
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: png,
      headers: { 'X-Preview-Width': '1920', 'X-Preview-Height': '1080', 'X-Preview-Time': '1', 'X-Preview-Duration': '120' }
    })
  })
  let taskBody: any = null
  await page.route('**/api/task', async route => {
    taskBody = route.request().postDataJSON()
    await route.fulfill({ json: { taskId: 'background-color-test', taskIds: ['background-color-test'] } })
  })

  await page.goto('/')
  const tree = page.getByRole('tree', { name: '文件目录树' })
    await tree.getByText('Shows', { exact: true }).click()
    await tree.getByText('Demo Show', { exact: true }).click()
    await tree.getByText('Demo.Show.S01E02.mkv', { exact: true }).click()
    await page.getByRole('tab', { name: '字幕输出' }).first().click()
    await page.getByRole('combobox', { name: '字幕格式' }).click()
    await page.getByRole('option', { name: 'ASS', exact: true }).click()

    const backgroundSwitch = page.getByRole('switch', { name: '启用字幕背景框' })
    if (!(await backgroundSwitch.isChecked())) await backgroundSwitch.click()
    const previewSwitch = page.getByRole('switch', { name: '实景预览' })
    if (!(await previewSwitch.isChecked())) await previewSwitch.click()
    await expect(page.getByText('1920 × 1080 实景预览')).toBeVisible()

    const colorInput = page.getByLabel('字幕背景颜色十六进制值')
    await colorInput.fill('#E04242')
    await colorInput.press('Tab')
    await expect.poll(() => previewBodies.some(body => body?.subtitleStyle?.background?.color === '#E04242'), { timeout: 5000 }).toBe(true)

    await page.getByRole('button', { name: '开始翻译' }).click()
    await expect.poll(() => taskBody?.subtitleStyle?.background?.color, { timeout: 5000 }).toBe('#E04242')
})

test('TMDB metadata is manual and can be cleared', async ({ page }) => {
  await page.route('**/api/tracks**', route => route.fulfill({
    json: {
      tracks: [{ index: 2, codec: 'subrip', language: 'eng', title: 'English', isDefault: true, isSupported: true }],
      audioTracks: [{ index: 1, codec: 'aac', language: 'eng', channels: 2, isDefault: true }],
      duration: 120
    }
  }))
  await page.route('**/api/metadata/search', route => route.fulfill({
    json: {
      metadata: {
        provider: 'tmdb',
        mediaType: 'movie',
        title: 'Manual Match',
        overview: 'Manual Overview',
        source: 'tmdb'
      }
    }
  }))

  await page.goto('/')
  const tree = page.getByRole('tree', { name: '文件目录树' })
  await tree.getByText('Shows', { exact: true }).click()
  await tree.getByText('Demo Show', { exact: true }).click()
  await tree.getByText('Demo.Show.S01E02.mkv', { exact: true }).click()
  await page.getByRole('tab', { name: '翻译设置' }).first().click()
  await page.getByRole('button', { name: '搜索 TMDB' }).click()
  await page.getByRole('dialog').getByRole('button', { name: '搜索并填充' }).click()

  await expect(page.getByPlaceholder('例如：权力的游戏 S01E01')).toHaveValue('Manual Match')
  await expect(page.getByPlaceholder(/例如：本集发生在北境/)).toHaveValue('Manual Overview')

  await page.getByRole('button', { name: '清空', exact: true }).click()
  await expect(page.getByPlaceholder('例如：权力的游戏 S01E01')).toHaveValue('')
  await expect(page.getByPlaceholder(/例如：本集发生在北境/)).toHaveValue('')
})

test('media library cards support drag sorting', async ({ page }) => {
  await page.goto('/media-libraries')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await page.getByRole('button', { name: '新增媒体库' }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByPlaceholder('例如：电影库 / 剧集库').fill('Drag Library')
  await dialog.getByPlaceholder('/media/movies').fill('/media/drag-test')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()

  const cards = page.getByTestId('media-root-card')
  await expect(cards).toHaveCount(2)
  await cards.filter({ hasText: 'Drag Library' }).dragTo(cards.first())
  await expect(cards.first()).toContainText('Drag Library')
})

test('automation notifications and API tabs are accessible', async ({ page }) => {
  await page.goto('/automation?tab=notifications')
  await expect(page.getByText('通知渠道').first()).toBeVisible()
  await expectNoSeriousA11y(page)
  await page.goto('/automation?tab=api')
  await expect(page.getByText('API Token').first()).toBeVisible()
  await expectNoSeriousA11y(page)
  await page.goto('/automation?tab=integrations')
  await expect(page.getByText('下载器 / 媒体服务器 Webhook')).toBeVisible()
  await expectNoSeriousA11y(page)
})

test('notification template variables explain and insert tokens', async ({ page }) => {
  const created = await page.request.post('/api/notification-channels', {
    data: {
      type: 'telegram',
      name: 'Template Variable Test',
      enabled: true,
      config: { botToken: '123456:abcdef', chatId: '100200300', events: ['task_done'] }
    }
  })
  expect(created.ok()).toBeTruthy()
  const channelId = (await created.json() as any).channel?.id
  try {
    await page.goto('/automation?tab=notifications')
    await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
    const card = page.locator('article').filter({ hasText: 'Template Variable Test' })
    await card.getByRole('button', { name: '编辑通知渠道' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText('消息模板（可选）').click()
    await dialog.getByLabel('插入变量位置').click()
    await page.getByRole('option', { name: '插入标题' }).click()
    await dialog.getByRole('button', { name: /事件名称/ }).click()
    await expect(dialog.getByPlaceholder('留空使用默认标题')).toHaveValue('{{eventLabel}}')
    await expect(dialog.getByText('事件的中文名称，例如“任务完成”。')).toBeVisible()
  } finally {
    if (channelId) await page.request.delete(`/api/notification-channels/${channelId}`)
  }
})

test('glossary page creates a term and filters the list', async ({ page }) => {
  await page.goto('/glossary')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await expect(page.getByRole('heading', { name: '术语库' })).toBeVisible()
  await page.getByRole('button', { name: '新增术语' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  await dialog.locator('input').nth(0).fill('E2E Term')
  await dialog.locator('input').nth(1).fill('端到端术语')
  await dialog.getByRole('button', { name: '新增' }).click()
  await expect(page.getByText('E2E Term')).toBeVisible()
  await page.getByLabel('搜索术语').fill('E2E Term')
  await expect(page.getByText('E2E Term')).toBeVisible()
  await expect(page.getByText('端到端术语')).toBeVisible()
  await expectNoSeriousA11y(page)
})

test('monitor folder triggers on a new stable video', async ({ page }) => {
  const mediaDir = process.env.VIDEO_DIR || join(process.cwd(), '.test-artifacts', 'media')
  const dir = join(mediaDir, 'WatchTrigger')
  mkdirSync(dir, { recursive: true })
  await page.request.put('/api/config', { data: { notificationEnabled: false } })
  let folderId = 0
  try {
    const create = await page.request.post('/api/watch-folders', {
      data: {
        rootId: 'default',
        path: 'WatchTrigger',
        enabled: true,
        recursive: false,
        mode: 'new',
        rules: { extensions: ['.mkv'], stableSeconds: 0, skipExistingSubtitles: false, skipExistingOutput: false },
        outputPolicy: { targetLanguage: 'zh-CN', sourceType: 'auto', outputMode: 'translated', subtitleFormat: 'srt' }
      }
    })
    expect(create.ok()).toBeTruthy()
    folderId = (await create.json()).folder.id
    await page.waitForTimeout(800)
    writeFileSync(join(dir, 'Trigger.Movie.2026.mkv'), '')

    await expect.poll(async () => {
      const res = await page.request.get('/api/watch-events?limit=50')
      const payload = await res.json()
      return payload.events.filter((item: any) => item.folderId === folderId).length
    }, { timeout: 12_000 }).toBeGreaterThan(0)
  } finally {
    if (folderId) await page.request.delete(`/api/watch-folders/${folderId}`)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('original-only export creates review entries and output fallback works', async ({ page }) => {
  const mediaDir = process.env.VIDEO_DIR || join(process.cwd(), '.test-artifacts', 'media')
  const file = join(mediaDir, 'ReviewOriginal.srt')
  const output = join(mediaDir, 'ReviewOriginal.original.und.srt')
  const subtitle = '1\n00:00:01,000 --> 00:00:02,000\nHello\n\n2\n00:00:03,000 --> 00:00:04,000\nWorld\n'
  writeFileSync(file, subtitle)
  let taskId = ''
  try {
    const create = await page.request.post('/api/task', {
      data: {
        filePath: 'ReviewOriginal.srt',
        rootId: 'default',
        sourceType: 'external',
        trackIndex: 0,
        outputMode: 'original',
        subtitleFormat: 'srt',
        targetLanguage: 'zh-CN',
        model: 'deepseek-chat'
      }
    })
    expect(create.ok()).toBeTruthy()
    const created = await create.json()
    taskId = String(created.taskId || '')
    expect(taskId).toBeTruthy()

    await expect.poll(async () => {
      const response = await page.request.get(`/api/tasks/${taskId}`)
      const payload = await response.json()
      return payload.task?.status
    }, { timeout: 20_000 }).toBe('done')
    expect(existsSync(output)).toBe(true)

    const review = await page.request.get(`/api/tasks/${taskId}/review`)
    const reviewData = await review.json()
    expect(reviewData.summary.total).toBe(2)
    expect(reviewData.entries[0].finalText).toContain('Hello')

    const list = await page.request.get('/api/tasks?page=1&pageSize=100')
    const listData = await list.json()
    expect(listData.tasks.find((item: any) => item.taskId === taskId)?.reviewAvailable).toBe(true)

    const reviewPageResponse = page.waitForResponse(item => item.url().includes(`/api/tasks/${taskId}/review`) && item.status() === 200, { timeout: 30_000 }).catch(() => null)
    await page.goto(`/review/${taskId}`)
    await reviewPageResponse
    await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__), null, { timeout: 30_000 })
    await expect(page.getByText('该任务为「仅原文字幕」')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('Hello').first()).toBeVisible()

    const db = new Database(process.env.DB_PATH || join(process.cwd(), '.test-artifacts', 'subx.db'))
    db.prepare('DELETE FROM task_review_entries WHERE task_id = ?').run(taskId)
    db.close()

    const fallback = await page.request.get(`/api/tasks/${taskId}/review`)
    const fallbackData = await fallback.json()
    expect(fallbackData.summary.total).toBe(2)
    expect(fallbackData.entries[0].finalText).toContain('Hello')
  } finally {
    if (taskId) await page.request.delete(`/api/tasks/${taskId}`)
    rmSync(file, { force: true })
    rmSync(output, { force: true })
  }
})

test('settings ASR tab is accessible', async ({ page }) => {
  await page.goto('/settings?tab=asr')
  await expect(page.getByRole('heading', { name: '设置' })).toBeVisible()
  await expect(page.getByText('快速预设')).toBeVisible()
  await expect(page.getByText('启用语音识别')).toBeVisible()
  await expect(page.getByText('长任务超时')).toBeVisible()
  await expectNoSeriousA11y(page)
})

test('settings OCR tab is accessible', async ({ page }) => {
  await page.goto('/settings?tab=ocr')
  await expect(page.getByRole('heading', { name: '设置' })).toBeVisible()
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await expect(page.getByRole('heading', { name: '图像字幕 OCR' })).toBeVisible()
  await expect(page.getByText('启用图像字幕 OCR')).toBeVisible()
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(1500)
  await page.getByRole('switch', { name: '启用图像字幕 OCR' }).click()
  await expect(page.getByText('长视频与超时')).toBeVisible()
  await expect(page.getByText('最大视频时长（小时）')).toBeVisible()
  await expectNoSeriousA11y(page)
})

test('appearance settings apply and persist font size and theme color', async ({ page }) => {
  await page.goto('/settings?tab=appearance')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await expect(page.getByRole('heading', { name: '外观' })).toBeVisible()

  const html = page.locator('html')
  await page.getByRole('button', { name: '舒适', exact: true }).click()
  await expect(html).toHaveCSS('font-size', '17px')
  await expect(page.getByLabel('自定义字体大小')).toHaveValue('17')
  await expect(page.getByRole('button', { name: '保存修改' })).toHaveCount(0)

  await page.getByRole('button', { name: '主题色：蓝色' }).click()
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-primary-500').trim())).toBe('#3b82f6')
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--app-brand').trim())).toBe('#1d4ed8')
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('aside svg rect')!).fill)).toBe('rgb(29, 78, 216)')
  await expect.poll(() => page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute('href')).toMatch(/^data:image\/svg\+xml,/)
  const faviconHref = await page.locator('link[rel="icon"][type="image/svg+xml"]').getAttribute('href')
  expect(decodeURIComponent(faviconHref || '')).toContain('fill="#1d4ed8"')
  await expect.poll(() => page.locator('link[rel="apple-touch-icon"]').getAttribute('href')).toMatch(/^data:image\/png;base64,/)

  await page.getByLabel('自定义字体大小').evaluate((element: HTMLInputElement) => {
    element.value = '18'
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await expect(html).toHaveCSS('font-size', '18px')

  await page.reload()
  await expect(html).toHaveCSS('font-size', '18px')
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--color-primary-500').trim())).toBe('#3b82f6')
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--app-brand').trim())).toBe('#1d4ed8')

  for (const path of ['/history', '/', '/review/preview-review', '/settings', '/coverage', '/automation', '/glossary', '/task/preview-done']) {
    await page.goto(path)
    await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
    await expect(html).toHaveCSS('font-size', '18px')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), path).toBe(true)
  }
})

test('favicon stays stable across client-side navigation after theme change', async ({ page }) => {
  await page.goto('/settings?tab=appearance')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await expect(page.getByRole('heading', { name: '外观' })).toBeVisible()

  const customHex = page.getByLabel('自定义主题色十六进制')
  await customHex.fill('#707070')
  const favicon = page.locator('link[rel~="icon"]')
  await expect(favicon).toHaveCount(1)
  await expect.poll(() => favicon.getAttribute('href')).toMatch(/^data:image\/svg\+xml,/)
  const initialHref = await favicon.getAttribute('href')
  expect(decodeURIComponent(initialHref || '')).toContain('fill="#4a4a4a"')

  await page.evaluate(() => {
    const state = { changes: [] as string[] }
    ;(window as any).__faviconState = state
    const isIconLink = (node: Node) => node instanceof Element && node.matches('link[rel~="icon"]')
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.type === 'attributes' && isIconLink(mutation.target)) {
          const attr = mutation.attributeName || ''
          const current = (mutation.target as Element).getAttribute(attr)
          if (attr === 'href' || attr === 'rel' || attr === 'type') {
            state.changes.push(`${attr}:${mutation.oldValue}->${current}`)
          }
        } else if (mutation.type === 'childList') {
          for (const node of mutation.addedNodes) {
            if (isIconLink(node)) state.changes.push('icon-added')
          }
          for (const node of mutation.removedNodes) {
            if (isIconLink(node)) state.changes.push('icon-removed')
          }
        }
      }
    })
    observer.observe(document.head, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeOldValue: true,
      attributeFilter: ['href', 'rel', 'type']
    })
    ;(window as any).__faviconObserver = observer
  })

  await page.locator('aside').getByRole('link', { name: '翻译历史' }).click()
  await expect(page).toHaveURL(/\/history$/)
  await expect(page.getByRole('heading', { name: '翻译历史' })).toBeVisible()
  await page.locator('aside').getByRole('link', { name: '设置' }).click()
  await expect(page).toHaveURL(/\/settings/)
  await expect(page.getByRole('heading', { name: '设置' })).toBeVisible()

  const result = await page.evaluate(() => {
    const win = window as any
    win.__faviconObserver?.disconnect()
    const links = [...document.querySelectorAll('link[rel~="icon"]')].map(link => link.getAttribute('href'))
    return { changes: win.__faviconState?.changes || [], links }
  })
  expect(result.changes).toEqual([])
  expect(result.links).toEqual([initialHref])
})

test('settings storage tab is accessible', async ({ page }) => {
  await page.goto('/settings?tab=storage')
  await expect(page.getByRole('heading', { name: '设置' })).toBeVisible()
  await expect(page.getByText('存储与缓存').first()).toBeVisible()
  await expect(page.getByText('磁盘总量')).toBeVisible()
  await expect(page.getByText('缓存合计')).toBeVisible()
  await expectNoSeriousA11y(page)
})

test('auto backup settings persist after saving and reloading', async ({ page }) => {
  await page.goto('/settings?tab=storage')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await expect(page.getByText('自动备份').first()).toBeVisible()
  const backupSwitch = page.getByRole('switch', { name: '启用自动备份' })
  if (!(await backupSwitch.isChecked())) await backupSwitch.click()
  await expect(page.getByText('有未保存的更改')).toBeVisible()
  const saved = page.waitForResponse(response => response.url().includes('/api/config') && response.request().method() === 'PUT')
  await page.getByRole('button', { name: '保存修改' }).click()
  await saved
  await page.reload()
  await expect(page.getByRole('switch', { name: '启用自动备份' })).toBeChecked()
})

test('subtitled video can be forced to ASR', async ({ page }) => {
  // 从设置页真实保存，验证返回首页后 ASR 开关立即生效（而不是使用旧缓存）。
  await page.goto('/settings', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '语音识别' }).click()
  await expect(page.getByText('启用语音识别')).toBeVisible()
  const settingsSwitch = page.getByRole('switch', { name: '启用语音识别' })
  if (!(await settingsSwitch.isChecked())) await settingsSwitch.click()
  const saved = page.waitForResponse(response => response.url().includes('/api/config') && response.request().method() === 'PUT')
  await page.getByRole('button', { name: '保存修改' }).click()
  expect((await saved).ok()).toBe(true)

  await page.route('**/api/tracks**', route => route.fulfill({
    json: {
      tracks: [{ index: 1, codec: 'subrip', language: 'eng', title: 'English', isSupported: true, isDefault: true }],
      audioTracks: [{ index: 2, codec: 'aac', language: 'jpn', title: 'Japanese', channels: 2, isDefault: true }],
      duration: 120
    }
  }))
  let taskBody: any = null
  await page.route('**/api/task', async route => {
    taskBody = route.request().postDataJSON()
    await route.fulfill({ json: { taskId: 'asr-forced-test', taskIds: ['asr-forced-test'] } })
  })

  await page.goto('/')
  const tree = page.getByRole('tree', { name: '文件目录树' })
  await tree.getByText('Shows', { exact: true }).click()
  await tree.getByText('Demo Show', { exact: true }).click()
  await tree.getByText('Demo.Show.S01E01.mkv', { exact: true }).click()
  await expect(page.getByText('已有文本字幕。想重新听写')).toBeVisible()
  const asrSwitch = page.getByRole('switch', { name: '使用语音识别' })
  await expect(asrSwitch).toBeEnabled()
  await asrSwitch.click()
  await expect(page.getByText('已启用：将重新识别所选音频轨道并生成字幕')).toBeVisible()

  await asrSwitch.click()
  await expect(asrSwitch).not.toBeChecked()
  await expect(page.getByText('语音识别', { exact: true })).toBeVisible()
  await expect(page.getByText('已有文本字幕。想重新听写')).toBeVisible()

  await asrSwitch.click()
  await expect(asrSwitch).toBeChecked()
  await page.getByRole('button', { name: '开始翻译' }).click()

  await expect.poll(() => taskBody?.sourceType, { timeout: 5000 }).toBe('asr')
  expect(taskBody.trackIndex).toBe(2)
})

test('task page shows timing and live ASR checkpoint segments', async ({ page }) => {
  const taskId = 'live-asr-ui'
  const checkpointKey = 'live-asr-ui-checkpoint'
  const db = new Database(process.env.DB_PATH || join(process.cwd(), '.test-artifacts', 'subx.db'))
  db.pragma('busy_timeout = 5000')
  try {
    db.prepare(`
      INSERT OR REPLACE INTO tasks (
        task_id, file_path, root_id, source_type, track_index, model, target_lang, output_mode,
        status, progress, step_progress, step_message, asr_checkpoint_key,
        created_at, updated_at, started_at, step_started_at
      ) VALUES (?, 'Live.Asr.mkv', 'default', 'asr', 0, 'test-model', 'zh-CN', 'translated',
        'transcribing', 16, 40, '分段 1/2：正在识别', ?,
        datetime('now', '-120 seconds'), datetime('now'), datetime('now', '-120 seconds'), datetime('now', '-60 seconds'))
    `).run(taskId, checkpointKey)
    db.prepare(`
      INSERT OR REPLACE INTO asr_checkpoints (
        checkpoint_key, chunk_index, start_ms, end_ms, status, language, confidence, engine, model, segments_json
      ) VALUES (?, 0, 0, 300000, 'done', 'en', 0.9, 'faster-whisper', 'small', ?)
    `).run(checkpointKey, JSON.stringify([{ id: 1, start: 1, end: 2, text: 'First live segment' }]))

    await page.goto(`/task/${taskId}`)
    await expect(page.getByRole('heading', { name: /翻译任务/ })).toBeVisible()
    await expect(page.getByText('开始处理')).toBeVisible()
    await expect(page.getByText('已进行')).toBeVisible()
    await expect(page.getByText('预计剩余')).toBeVisible()

    await page.getByRole('tab', { name: '语音识别' }).click()
    await expect(page.getByText('语音识别进行中').first()).toBeVisible()
    await expect(page.getByText('实时识别结果')).toBeVisible()
    await expect(page.getByText('First live segment')).toBeVisible()
    await expectNoSeriousA11y(page)
  } finally {
    db.prepare('DELETE FROM asr_checkpoints WHERE checkpoint_key = ?').run(checkpointKey)
    db.prepare('DELETE FROM tasks WHERE task_id = ?').run(taskId)
    db.close()
  }
})

test('storage summary and targeted cleanup endpoints work', async ({ page }) => {
  const summary = await page.request.get('/api/storage')
  expect(summary.ok()).toBeTruthy()
  const payload = await summary.json()
  expect(Array.isArray(payload.categories)).toBeTruthy()
  expect(payload.categories.some((item: any) => item.key === 'asrAudio')).toBeTruthy()
  expect(String(payload.categories.find((item: any) => item.key === 'ocrTemp')?.path || '')).toContain('temp/ocr')
  const cleaned = await page.request.post('/api/storage/cleanup', {
    data: { targets: ['translationCache'], all: true }
  })
  expect(cleaned.ok()).toBeTruthy()
  const result = await cleaned.json()
  expect(result.success).toBe(true)
  expect(result.categories).toContain('translationCache')
})

test('Emby and Bazarr webhook endpoints accept valid tokens', async ({ page }) => {
  const token = 'subx-e2e-integration-token'
  const saved = await page.request.put('/api/config', { data: { integrationWebhookToken: token } })
  expect(saved.ok()).toBeTruthy()
  for (const source of ['emby', 'bazarr']) {
    const response = await page.request.post(`/api/integrations/${source}?token=${encodeURIComponent(token)}`, {
      data: { eventType: 'Test' }
    })
    expect(response.ok()).toBeTruthy()
    const payload = await response.json()
    expect(payload.test).toBe(true)
    expect(payload.source).toBe(source)
  }
})

test('combined auth session endpoint returns authentication state', async ({ page }) => {
  const response = await page.request.get('/api/auth/session')
  expect(response.ok()).toBeTruthy()
  const data = await response.json()
  expect(data.hasPasskey).toBe(true)
  expect(data.authenticated).toBe(true)
})

test('authenticated users are redirected away from login', async ({ page }) => {
  await page.goto('/login')
  await expect(page).toHaveURL(/\/$/)
})

test('login help modal explains passkey recovery', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await page.goto('/login', { waitUntil: 'networkidle' })
  await page.waitForTimeout(800)
  await page.getByRole('button', { name: '获取帮助' }).click()
  await expect(page.getByText('这是什么口令？')).toBeVisible()
  await expect(page.getByText('忘记口令怎么办？')).toBeVisible()
  await expect(page.getByText('DELETE FROM auth; DELETE FROM sessions;')).toBeVisible()
  await context.close()
})

test('media library mount troubleshooting opens from the floating dock', async ({ page }) => {
  await page.goto('/media-libraries')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await expect(page.getByRole('button', { name: '打开挂载与排障' })).toBeVisible()
  await page.getByRole('button', { name: '打开挂载与排障' }).click()
  await expect(page.getByText('快速检查')).toBeVisible()
  await expect(page.getByText('常见问题', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('快速检查')).toHaveCount(0)
})

test('coverage overview opens from the floating dock and filters failed files', async ({ page }) => {
  const coverage = {
    rootId: 'default',
    rootName: 'Library',
    targetLanguage: 'zh-CN',
    includeEmbedded: true,
    scanned: 2,
    truncated: false,
    cachedAt: new Date().toISOString(),
    hasCache: true,
    warnings: [],
    summary: { total: 2, done: 0, audio: 0, review: 0, processing: 0, failed: 1, missing: 1, ignored: 0 },
    series: [{ seriesKey: 'demo', seriesTitle: 'Demo Show', files: [] }],
    files: [
      { path: 'Shows/Demo Show/Demo.Show.S01E01.mkv', name: 'Demo.Show.S01E01.mkv', rootId: 'default', seriesKey: 'demo', seriesTitle: 'Demo Show', status: 'missing', targetLanguage: 'zh-CN' },
      { path: 'Shows/Demo Show/Demo.Show.S01E02.mkv', name: 'Demo.Show.S01E02.mkv', rootId: 'default', seriesKey: 'demo', seriesTitle: 'Demo Show', status: 'failed', targetLanguage: 'zh-CN', taskId: 'coverage-failed-task', taskStatus: 'failed' }
    ]
  }
  await page.route('**/api/library/coverage**', async route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname === '/api/library/coverage') return route.fulfill({ json: coverage })
    return route.continue()
  })
  await page.goto('/coverage')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await expect(page.getByRole('button', { name: '打开覆盖概览' })).toBeVisible()
  await page.getByRole('button', { name: '打开覆盖概览' }).click()
  const overview = page.locator('#coverage-overview-panel')
  await expect(overview.getByText('可看覆盖率')).toBeVisible()
  await expect(overview.getByText('中文字幕').first()).toBeVisible()
  await expect(overview.getByText('中文音轨').first()).toBeVisible()
  await overview.getByRole('button', { name: '筛选失败文件 1' }).click()
  await expect(page.getByText('Demo.Show.S01E02.mkv', { exact: true })).toBeVisible()
  await expect(page.getByText('Demo.Show.S01E01.mkv', { exact: true })).toHaveCount(0)
})

test('operations activity chart renders non-zero bars', async ({ page }) => {
  const activity = Array.from({ length: 7 }, (_, index) => ({
    date: `2026-12-0${index + 1}`,
    label: `12/${index + 1}`,
    created: index === 6 ? 3 : 0,
    done: index === 6 ? 2 : 0,
    failed: index === 6 ? 1 : 0
  }))
  await page.route('**/api/operations/overview', route => route.fulfill({
    json: {
      generatedAt: new Date().toISOString(),
      runtime: {
        tasks: { queued: 1, active: 1, review: 0, failed: 1, done: 2, total: 5 },
        activity,
        queue: { running: 1, queued: 1, concurrency: 3, avgDurationMs: 60_000, etaSeconds: 20 },
        cost: {
          month: '2026-12', budgetEnabled: false, budgetUsd: 0, spentUsd: 0, remainingUsd: 0,
          promptTokens: 0, completionTokens: 0, totalTokens: 0, taskCount: 0, byModel: []
        },
        coverage: {
          available: true, total: 3, done: 2, audio: 0, missing: 1,
          review: 0, processing: 0, failed: 0, ignored: 0
        },
        memory: { total: 0, byLanguage: [] }
      },
      diagnostics: {
        summary: { totalTasks: 5, doneTasks: 2, reviewTasks: 0, errorTasks: 1, cancelledTasks: 0 },
        translation: {
          totalChunks: 0, missingIdChunks: 0, chunksWithParseLoss: 0, retriedChunks: 0,
          singleRetriedChunks: 0, fallbackChunks: 0, totalRetryAttempts: 0,
          totalSingleRetryAttempts: 0, totalFallbackCount: 0
        },
        riskTags: [],
        responseIssues: [],
        reviewReasons: [],
        sampledTasks: []
      }
    }
  }))
  await page.goto('/history')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await page.getByRole('button', { name: '打开运行与诊断' }).click()
  await expect(page.locator('[data-testid="operations-activity-chart"]')).toBeVisible()
  const bar = page.locator('[data-testid="operations-activity-bar"]').last()
  const box = await bar.boundingBox()
  expect(box?.height || 0).toBeGreaterThan(2)
})

test('media library edits save without leaving the page', async ({ page }) => {
  await page.goto('/media-libraries')
  await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
  await page.getByRole('button', { name: /影视库/ }).first().click()
  await expect(page.getByText('路径说明')).toBeVisible()
  await page.getByPlaceholder('例如：电影库 / 剧集库').fill('影视库 E2E')
  await expect(page.getByText('有未保存修改').first()).toBeVisible()
  await page.getByRole('dialog').getByRole('button', { name: '保存媒体库' }).click()
  await expect(page).toHaveURL(/\/media-libraries$/)
  await expect(page.getByText('保存成功').last()).toBeVisible()
  await expect(page.getByText('有未保存修改')).toHaveCount(0)
  await expect(page.getByPlaceholder('例如：电影库 / 剧集库')).toHaveValue('影视库 E2E')
  await page.getByPlaceholder('例如：电影库 / 剧集库').fill('影视库')
  await page.getByRole('dialog').getByRole('button', { name: '保存媒体库' }).click()
  await expect(page.getByText('保存成功').last()).toBeVisible()
  await expect(page.getByPlaceholder('例如：电影库 / 剧集库')).toHaveValue('影视库')
})

test('history queue panel expands and adjusts a waiting task', async ({ page }) => {
  test.setTimeout(120_000)
  const db = new Database(String(process.env.DB_PATH))
  try {
    db.prepare("INSERT OR REPLACE INTO queue_control (id, paused, paused_at) VALUES (1, 1, datetime('now'))").run()
    db.prepare(`
      INSERT OR REPLACE INTO tasks (task_id, file_path, root_id, model, status, progress, step_message)
      VALUES ('queue-ui-task', 'Shows/Demo Show/Queue.UI.Test.zh.srt', 'default', 'm', 'queued', 0, '准备执行')
    `).run()
    db.prepare(`
      INSERT OR REPLACE INTO task_jobs (task_id, status, attempts, max_attempts, next_run_at, priority, created_at, updated_at)
      VALUES ('queue-ui-task', 'queued', 0, 3, datetime('now'), 5, datetime('now'), datetime('now'))
    `).run()
    db.prepare(`
      INSERT OR REPLACE INTO tasks (task_id, file_path, root_id, model, status, progress, step_message)
      VALUES ('queue-ui-bulk', 'Shows/Demo Show/Queue.UI.Bulk.zh.srt', 'default', 'm', 'queued', 0, '准备执行')
    `).run()
    db.prepare(`
      INSERT OR REPLACE INTO task_jobs (task_id, status, attempts, max_attempts, next_run_at, priority, created_at, updated_at)
      VALUES ('queue-ui-bulk', 'queued', 0, 3, datetime('now'), 3, datetime('now'), datetime('now'))
    `).run()

    await page.goto('/history')
    await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
    const queueToggle = page.getByRole('button', { name: /任务队列/ })
    await expect(queueToggle).toHaveAttribute('aria-expanded', 'false')
    await queueToggle.click()
    await expect(queueToggle).toHaveAttribute('aria-expanded', 'true')
    const queueContent = page.locator('#history-queue-content')
    await expect(queueContent.getByText('等待执行', { exact: true })).toBeVisible()
    await expect(queueContent.getByText('Queue.UI.Test.zh.srt')).toBeVisible()
    await expect(queueContent.getByText('#1')).toBeVisible()
    await expect(queueContent.getByText('P5', { exact: true })).toBeVisible()
    await expect(queueContent.getByText('共 2 个任务 · 第 1 / 1 页')).toBeVisible()

    await page.getByRole('button', { name: '提高优先级 Queue.UI.Test.zh.srt' }).click()
    await expect(queueContent.getByText('P15', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '暂停 Queue.UI.Test.zh.srt' }).click()
    await expect(queueContent.getByText('已暂停').first()).toBeVisible()
    await page.getByRole('button', { name: '继续 Queue.UI.Test.zh.srt' }).click()
    await expect(queueContent.getByText('等待执行', { exact: true })).toBeVisible()

    const waitingRows = queueContent.locator('[draggable="true"]')
    await expect(waitingRows).toHaveCount(2)
    await waitingRows.nth(0).dragTo(waitingRows.nth(1))
    await expect(waitingRows.nth(0)).toContainText('Queue.UI.Bulk.zh.srt')
    await expect(waitingRows.nth(1)).toContainText('Queue.UI.Test.zh.srt')

    await queueContent.getByRole('checkbox', { name: '选择队列任务 Queue.UI.Test.zh.srt' }).click()
    await queueContent.getByRole('checkbox', { name: '选择队列任务 Queue.UI.Bulk.zh.srt' }).click()
    await queueContent.getByRole('button', { name: '暂停', exact: true }).click()
    await expect(queueContent.getByText('已暂停').first()).toBeVisible()
    await expect(queueContent.getByText('等待执行', { exact: true })).toHaveCount(0)

    await queueContent.getByRole('checkbox', { name: '选择队列任务 Queue.UI.Test.zh.srt' }).click()
    await queueContent.getByRole('checkbox', { name: '选择队列任务 Queue.UI.Bulk.zh.srt' }).click()
    await queueContent.getByRole('button', { name: '继续', exact: true }).click()
    await expect(queueContent.getByText('等待执行', { exact: true })).toBeVisible()
    await expect(queueContent.getByText('已暂停')).toHaveCount(0)
    await expectNoSeriousA11y(page)
  } finally {
    for (const taskId of ['queue-ui-task', 'queue-ui-bulk']) {
      db.prepare('DELETE FROM task_jobs WHERE task_id = ?').run(taskId)
      db.prepare('DELETE FROM task_logs WHERE task_id = ?').run(taskId)
      db.prepare('DELETE FROM tasks WHERE task_id = ?').run(taskId)
    }
    db.prepare("UPDATE queue_control SET paused = 0, paused_at = NULL, paused_by = NULL WHERE id = 1").run()
    db.close()
  }
})

test('history supports bulk selection and deleting finished tasks', async ({ page }) => {
  const db = new Database(String(process.env.DB_PATH))
  try {
    for (const [taskId, filePath] of [['history-bulk-a', 'Bulk.History.A.srt'], ['history-bulk-b', 'Bulk.History.B.srt']]) {
      db.prepare(`
        INSERT OR REPLACE INTO tasks (task_id, file_path, root_id, model, status)
        VALUES (?, ?, 'default', 'm', 'done')
      `).run(taskId, filePath)
    }

    await page.goto('/history')
    await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
    await page.getByRole('checkbox', { name: '选择任务 Bulk.History.A.srt' }).click()
    await page.getByRole('checkbox', { name: '选择任务 Bulk.History.B.srt' }).click()
    await expect(page.getByText('已选 2 项')).toBeVisible()
    const historyToolbar = page.locator('.app-toolbar-card').first()
    expect(await historyToolbar.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true)
    const searchBox = await page.getByLabel('搜索文件路径').boundingBox()
    const selectedBox = await page.getByText('已选 2 项').boundingBox()
    expect(selectedBox!.y).toBeGreaterThan(searchBox!.y + searchBox!.height - 1)
    await page.getByRole('button', { name: '删除已结束' }).click()
    await page.getByRole('button', { name: '删除记录' }).click()
    await expect(page.getByText('Bulk.History.A.srt')).toHaveCount(0)
    await expect(page.getByText('Bulk.History.B.srt')).toHaveCount(0)
    await expectNoSeriousA11y(page)
  } finally {
    db.prepare("DELETE FROM tasks WHERE task_id IN ('history-bulk-a', 'history-bulk-b')").run()
    db.close()
  }
})

test.describe('tablet', () => {
  test.use({ viewport: { width: 900, height: 900 } })

  test('tablet keeps bottom navigation available', async ({ page }) => {
    await page.goto('/')
    const nav = page.locator('nav[aria-label="主导航"].fixed')
    await expect(nav).toBeVisible()
    await expect(nav.getByRole('link', { name: '覆盖' })).toBeVisible()
    await page.waitForFunction(() => Boolean((document.querySelector('#__nuxt') as any)?.__vue_app__))
    const more = nav.getByRole('button', { name: '更多导航' })
    await more.click()
    await expect(page.getByRole('menuitem', { name: '术语库' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(more).toBeFocused()
    await more.click()
    await expect(page.getByRole('menuitem', { name: '设置' })).toBeVisible()
  })
})

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('mobile review and media pages do not overflow horizontally', async ({ page }) => {
    seedProofreadCache()
    await page.goto('/?classic=1')
    await expect(page).toHaveURL(/\/$/)
    await page.goto('/review/preview-review')
    await expect(page.getByRole('heading', { name: '字幕核对' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)
    await page.getByRole('button', { name: /AI 校对 2/ }).click()
    await expect(page.getByText('缓存结果').last()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)

    await page.goto('/media-libraries')
    await expect(page.getByLabel('搜索媒体库')).toBeVisible()
    await expect(page.getByRole('button', { name: '打开挂载与排障' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)

    await page.goto('/history')
    await expect(page.getByRole('heading', { name: '翻译历史' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)

    await page.goto('/coverage')
    await expect(page.getByRole('heading', { name: '覆盖检查' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)

    await page.goto('/settings?tab=intelligence')
    await expect(page.getByRole('heading', { name: '智能增强' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)

    await page.goto('/task/preview-done')
    await expect(page.getByRole('heading', { name: /翻译任务/ })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)

    await page.goto('/automation')
    await expect(page.getByRole('heading', { name: '自动化' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)
  })
})
