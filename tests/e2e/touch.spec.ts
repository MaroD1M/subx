import { test, expect } from './fixtures'
import { seedProofreadCache, seedTasks, setupAuth } from './helpers'

let authState: Awaited<ReturnType<import('@playwright/test').APIRequestContext['storageState']>> | null = null

test.beforeAll(async ({ request }) => {
  await request.get('/api/auth/status')
  await setupAuth(request)
  seedTasks()
  seedProofreadCache()
  authState = await request.storageState()
})

test.beforeEach(async ({ page }) => {
  if (authState) await page.context().addCookies(authState.cookies)
})

test.describe('touch frontend', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('browse files, edit subtitle style, review and save, switch appearance', async ({ page }) => {
    const filesRes = page.waitForResponse(item => item.url().includes('/api/files') && item.status() === 200).catch(() => null)
    await page.goto('/touch')
    await filesRes
    await expect(page.getByRole('heading', { name: '选择文件' })).toBeVisible()
    await expect(page.getByText('Movies', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)

    const tree = page.getByRole('tree', { name: '文件目录树' })
    await tree.getByText('Shows', { exact: true }).click()
    await tree.getByText('Demo Show', { exact: true }).click()
    await tree.getByText('Demo.Show.S01E01.en.srt', { exact: true }).click()
    await expect(page).toHaveURL(/\/touch\/configure/)
    await expect(page.getByText('Hello world')).toBeVisible()
    const formatBoth = page.getByRole('button', { name: 'SRT + ASS', exact: true })
    await expect(formatBoth).toBeVisible()
    expect(await formatBoth.locator('span').first().evaluate(el => el.scrollWidth > el.clientWidth + 1)).toBe(false)
    await page.getByText('字幕样式与预览', { exact: true }).click()
    await page.getByRole('button', { name: 'ASS', exact: true }).click()
    const backgroundSwitch = page.getByRole('switch', { name: '字幕背景框' })
    const box = await backgroundSwitch.boundingBox()
    expect(box).toBeTruthy()
    expect(box!.height).toBeLessThan(100)
    expect(box!.width).toBeGreaterThan(250)
    await page.evaluate(() => {
      document.querySelector<HTMLElement>('button[role="switch"][aria-label="字幕背景框"]')?.click()
    })
    await expect(page.getByText('背景透明度', { exact: true })).toBeVisible()

    await page.goto('/touch/review/preview-review')
    await expect(page.getByRole('heading', { name: 'Demo.Show.S01E02.mkv' })).toBeVisible()
    await page.getByRole('textbox', { name: '最终导出 #1', exact: true }).fill('Good evening, Minister!')
    await expect(page.getByText('待保存 1', { exact: true }).first()).toBeVisible()
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find(item => item.textContent?.includes('保存修改'))
      ;(btn as HTMLButtonElement | undefined)?.click()
    })
    await expect(page.getByText('所有修改已保存', { exact: true })).toBeVisible({ timeout: 10000 })

    await page.goto('/touch/history')
    await expect(page.getByRole('heading', { name: '翻译历史' })).toBeVisible()
    await expect(page.getByText('Demo.Show.S01E02.mkv', { exact: true }).first()).toBeVisible()

    await page.goto('/touch/settings')
    await expect(page.getByRole('heading', { name: '触控端设置' })).toBeVisible()
    await expect(page.getByText('手机端已保留', { exact: true })).toBeVisible()
    await expect(page.getByText('建议使用大屏设备或桌面端', { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: /自动化与通知/ })).toBeVisible()
    await page.getByRole('button', { name: '紧凑密度' }).click()
    expect(await page.evaluate(() => document.documentElement.classList.contains('density-compact'))).toBe(true)
    await page.getByRole('button', { name: '标准密度' }).click()
    await page.getByRole('button', { name: '主题色：蓝色' }).click()
    expect(await page.evaluate(() => document.documentElement.style.getPropertyValue('--color-primary-500'))).toBe('#3b82f6')
  })

  test('batch select files and enqueue tasks from touch file picker', async ({ page }) => {
    await page.route('**/api/task', async route => {
      if (route.request().method() === 'POST') await route.fulfill({ json: { taskIds: ['batch-1', 'batch-2'] } })
      else await route.continue()
    })
    const filesRes = page.waitForResponse(item => item.url().includes('/api/files') && item.status() === 200).catch(() => null)
    await page.goto('/touch')
    await filesRes
    const tree = page.getByRole('tree', { name: '文件目录树' })
    await tree.getByText('Shows', { exact: true }).click()
    await tree.getByText('Demo Show', { exact: true }).click()
    await page.getByRole('button', { name: '多选文件' }).click()
    await tree.getByText('Demo.Show.S01E01.mkv', { exact: true }).click()
    await tree.getByText('Demo.Show.S01E02.mkv', { exact: true }).click()
    await expect(page.getByText('已选 2 项', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '批量设置' }).click()
    await expect(page.getByText('批量任务设置', { exact: true })).toBeVisible()
    await page.getByLabel('批次名称').fill('触控批量测试')
    await page.getByRole('button', { name: '仅显示译文', exact: true }).click()
    const requestPromise = page.waitForRequest(request => request.url().endsWith('/api/task') && request.method() === 'POST')
    await page.getByRole('button', { name: '创建 2 个任务' }).click()
    const request = await requestPromise
    const body = request.postDataJSON()
    expect(body.files).toHaveLength(2)
    expect(body.files.map((item: any) => item.path)).toEqual(['Shows/Demo Show/Demo.Show.S01E01.mkv', 'Shows/Demo Show/Demo.Show.S01E02.mkv'])
    expect(body.batch.name).toBe('触控批量测试')
    expect(body.outputMode).toBe('translated')
    await expect(page).toHaveURL(/\/touch\/history$/)
  })

  test('desktop-only pages show large-screen guidance and touch alternatives', async ({ page }) => {
    await page.goto('/?classic=1')
    await expect(page).toHaveURL(/\/$/)
    await page.goto('/automation')
    await expect(page.getByText('自动化配置更适合桌面端', { exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: '查看触控端可用功能' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)

    await page.goto('/review/preview-review')
    await expect(page.getByText('高级字幕核对更适合大屏设备', { exact: true })).toBeVisible()
    const touchReviewLink = page.getByRole('link', { name: '使用触控端核对' })
    await expect(touchReviewLink).toBeVisible()
    await expect(touchReviewLink).toHaveAttribute('href', '/touch/review/preview-review')
  })
})

test.describe('touch frontend tablet', () => {
  test.use({ viewport: { width: 900, height: 1000 }, isMobile: true, hasTouch: true })

  test('tablet layout stays within viewport', async ({ page }) => {
    const filesRes = page.waitForResponse(item => item.url().includes('/api/files') && item.status() === 200).catch(() => null)
    await page.goto('/touch')
    await filesRes
    await expect(page.getByRole('heading', { name: '选择文件' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: '触控端主导航' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)
    await page.goto('/touch/configure?rootId=default&path=Shows/Demo%20Show/Demo.Show.S01E01.en.srt')
    await expect(page.getByText('外挂字幕', { exact: true })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)
  })
})

test.describe('touch frontend tablet landscape', () => {
  test.use({ viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true })

  test('tablet landscape uses two-column workbench', async ({ page }) => {
    await page.goto('/touch/configure?rootId=default&path=Shows/Demo%20Show/Demo.Show.S01E01.en.srt')
    await expect(page.getByText('Hello world')).toBeVisible()
    const left = await page.getByRole('heading', { name: '外挂字幕' }).locator('xpath=ancestor::section').boundingBox()
    const right = await page.getByRole('heading', { name: '输出设置' }).locator('xpath=ancestor::section').boundingBox()
    expect(left && right).toBeTruthy()
    expect(Math.abs(left!.y - right!.y)).toBeLessThan(5)
    expect(right!.x).toBeGreaterThan(left!.x + left!.width - 5)
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)).toBe(false)

    await page.goto('/touch/review/preview-review')
    await expect(page.getByRole('heading', { name: 'Demo.Show.S01E02.mkv' })).toBeVisible()
    const cards = page.locator('article.touch-section')
    const first = await cards.nth(0).boundingBox()
    const second = await cards.nth(1).boundingBox()
    expect(first && second).toBeTruthy()
    expect(Math.abs(first!.y - second!.y)).toBeLessThan(5)
    expect(second!.x).toBeGreaterThan(first!.x + first!.width - 5)
  })
})
