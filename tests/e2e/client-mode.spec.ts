import { test, expect } from './fixtures'
import { seedProofreadCache, seedTasks, setupAuth } from './helpers'

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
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

test.describe('mobile client mode', () => {
  test.use({ userAgent: IPHONE_UA, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })

  test('auto enters touch frontend, remembers manual desktop choice, and exposes switch', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/touch$/)
    await expect(page.getByRole('heading', { name: '选择文件' })).toBeVisible()

    await page.getByRole('button', { name: '切换到桌面版' }).click()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: '视频翻译' })).toBeVisible()
    await page.reload()
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: '视频翻译' })).toBeVisible()

    await page.getByRole('button', { name: '切换到触控端' }).click()
    await expect(page).toHaveURL(/\/touch$/)
    await page.goto('/history')
    await expect(page).toHaveURL(/\/touch\/history$/)
    await expect(page.getByRole('heading', { name: '翻译历史' })).toBeVisible()
  })

  test('supports query overrides, deep-link mapping, and desktop-only notices', async ({ page }) => {
    await page.goto('/?classic=1')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: '视频翻译' })).toBeVisible()

    await page.goto('/?touch=1')
    await expect(page).toHaveURL(/\/touch$/)
    await expect(page.getByRole('heading', { name: '选择文件' })).toBeVisible()

    await page.goto('/review/preview-review')
    await expect(page).toHaveURL(/\/touch\/review\/preview-review$/)
    await expect(page.getByRole('heading', { name: 'Demo.Show.S01E02.mkv' })).toBeVisible()

    await page.goto('/settings?tab=appearance')
    await expect(page).toHaveURL(/\/touch\/settings$/)
    await expect(page.getByRole('heading', { name: '触控端设置' })).toBeVisible()

    await page.goto('/automation')
    await expect(page).toHaveURL(/\/automation(\?.*)?$/)
    await expect(page.getByText('自动化配置更适合桌面端')).toBeVisible()
  })
})

test.describe('desktop client mode', () => {
  test.use({ viewport: { width: 1440, height: 900 } })
  test('desktop stays classic without automatic redirect', async ({ page }) => {
    await page.goto('/')
    await expect(page).toHaveURL(/\/$/)
    await expect(page.getByRole('heading', { name: '视频翻译' })).toBeVisible()
    await expect(page.getByRole('button', { name: '切换到触控端' })).toHaveCount(0)
  })
})

test.describe('iPadOS client fallback', () => {
  test.use({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15',
    viewport: { width: 1024, height: 768 },
    hasTouch: true
  })
  test('detects iPadOS desktop UA with touch points on client', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, get: () => 5 })
    })
    await page.goto('/')
    await expect(page).toHaveURL(/\/touch$/)
    await expect(page.getByRole('navigation', { name: '触控端主导航' })).toBeVisible()
  })
})
