/* global document:readonly */
/**
 * Read-only Halo development smoke check.
 * Run: node scripts/verify-links-ui-live.mjs
 * Optional: SKY_LINKS_URL, CHROME_PATH, UI_VERIFY_PLAYWRIGHT_ROOT.
 * Reuses playwright-core from this repo or ~/magpie-ui-check on a development Mac.
 */
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { resolve } from 'node:path'

const target = new URL(process.env.SKY_LINKS_URL ?? 'http://127.0.0.1:8090/links')
if (target.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(target.hostname) ||
    target.username || target.password || target.pathname !== '/links' || target.search || target.hash) {
  console.error('SKY_LINKS_URL must be a local HTTP /links URL without credentials or query parameters')
  process.exit(2)
}

function loadPlaywright() {
  const req = createRequire(import.meta.url)
  try {
    return req('playwright-core')
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error
    const checkRoot = process.env.UI_VERIFY_PLAYWRIGHT_ROOT ?? resolve(homedir(), 'magpie-ui-check')
    return createRequire(resolve(checkRoot, 'package.json'))('playwright-core')
  }
}

const checks = []
const observations = []
const css = {
  page: '[data-links-page]',
  entry: '[data-link-index-entry]',
  group: '[data-link-group-filter]',
  search: '[data-link-search]',
  reset: '[data-link-search-reset]',
}
const add = (width, check, pass, observed) => checks.push({ width, check, pass, observed })
const stage = async (width, label, fn) => {
  try {
    await fn()
  } catch (error) {
    add(width, label, false, String(error).split('\n')[0])
  }
}
const assertHttp = async (page) => {
  const response = await page.goto(target.href, { waitUntil: 'domcontentloaded', timeout: 15_000 })
  if (!response?.ok() || new URL(page.url()).pathname !== '/links') {
    throw Error(`Expected /links 2xx, received ${response?.status() ?? 'no response'}`)
  }
  await page.locator(css.page).waitFor({ state: 'visible', timeout: 9_000 })
  await page.locator(`${css.entry}:visible`).first().waitFor({ timeout: 9_000 })
}

let browser
try {
  const { chromium } = loadPlaywright()
  const macChrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  browser = await chromium.launch({
    headless: true,
    chromiumSandbox: true,
    executablePath: process.env.CHROME_PATH || (existsSync(macChrome) ? macChrome : undefined),
    args: ['--disable-background-networking'],
  })
  const context = await browser.newContext({ serviceWorkers: 'block' })
  // No authenticated state, external traffic or data-changing requests.
  await context.route(/^https?:\/\//i, (route) => {
    const req = route.request()
    return new URL(req.url()).origin === target.origin && ['GET', 'HEAD'].includes(req.method())
      ? route.continue()
      : route.abort()
  })
  for (const width of [320, 1280]) {
    const page = await context.newPage()
    await page.setViewportSize({ width, height: 840 })
    const errors = []
    page.on('pageerror', (error) => errors.push(String(error).split('\n')[0]))
    try {
      await assertHttp(page)
      const initial = await page.evaluate(({ group, entry, page: root }) => ({
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
        entries: document.querySelectorAll(entry).length,
        groups: document.querySelectorAll(group).length,
        layout: document.querySelector(root)?.getAttribute('data-links-directory-layout'),
      }), css)
      observations.push({ width, ...initial })
      add(width, '页面渲染出可见友链', await page.locator(`${css.entry}:visible`).count() > 0, initial.entries)
      add(width, '页面没有横向溢出', initial.content <= initial.viewport + 1, [initial.viewport, initial.content])

      await stage(width, '键盘选中非空分组', async () => {
        const groups = page.locator(`${css.group}[data-link-empty-group="false"]:visible`)
        await groups.last().waitFor({ timeout: 8000 })
        const sizes = await groups.locator('[data-link-index-group-count]').allTextContents()
        const counts = sizes.map((text) => Number.parseInt(text.trim(), 10) || 0)
        const index = width === 320 ? counts.length - 1 : counts.indexOf(Math.max(...counts))
        const group = groups.nth(index)
        const key = await group.getAttribute('data-link-group-filter')
        await group.focus()
        await group.press('Enter', { timeout: 8000 })
        await page.waitForURL((url) => url.searchParams.get('group') === key, { timeout: 9000 })
        await page.locator(`${css.group}[aria-current="page"]`).filter({ visible: true }).first().waitFor({ timeout: 9000 })
        const current = await page.locator(`${css.group}[aria-current="page"]:visible`).first().getAttribute('data-link-group-filter')
        const rows = await page.locator(`${css.entry}:visible`).count()
        add(width, '键盘选中非空分组', current === key && rows > 0, { selected: current === key, total: counts[index], rows })
        if (width === 1280 && counts[index] > rows) {
          await stage(width, '最大分组可以翻页', async () => {
            const first = await page.locator(`${css.entry}:visible`).first().getAttribute('data-link-index-entry')
            const next = page.locator('[data-link-index-pages]:visible').getByRole('link', { name: '下一页' })
            const expected = await next.getAttribute('data-link-index-page', { timeout: 8000 })
            await next.click({ timeout: 8000 })
            await page.waitForURL((url) => url.searchParams.get('group') === key &&
              url.searchParams.get('directoryPage') === expected, { timeout: 9000 })
            await page.waitForFunction(({ selector, key }) => {
              const firstVisible = [...document.querySelectorAll(selector)].find((e) => e.getClientRects().length)
              return firstVisible && firstVisible.getAttribute('data-link-index-entry') !== key
            }, { selector: css.entry, key: first }, { timeout: 9000 })
            add(width, '最大分组可以翻页', true, { total: counts[index], page: expected })
          })
        }
      })

      if (width === 1280) {
        await stage(width, '站内搜索空结果并清除', async () => {
          await assertHttp(page)
          const search = page.locator(`${css.search}:visible`).first()
          await search.waitFor({ timeout: 9000 })
          const q = 'sky-links-smoke-no-match-q9x7b4'
          await search.fill(q)
          await page.waitForURL((url) => url.searchParams.get('q') === q, { timeout: 10_000 })
          await page.waitForFunction((selector) => ![...document.querySelectorAll(selector)].some((e) => e.getClientRects().length), css.entry, { timeout: 10_000 })
          const reset = page.locator(`${css.reset}:visible`).first()
          await reset.click({ timeout: 9000 })
          await page.waitForURL((url) => !url.searchParams.get('q'), { timeout: 9500 })
          await page.locator(`${css.entry}:visible`).first().waitFor({ timeout: 9500 })
          add(width, '站内搜索空结果并清除', await search.inputValue() === '', '目录已恢复')
        })
      }
      add(width, '无页面脚本错误', errors.length === 0, errors)
    } finally {
      await page.close()
    }
  }
  const failed = checks.filter((check) => !check.pass)
  console.log(JSON.stringify({ url: target.href, observations, passed: checks.length - failed.length, failed: failed.length, checks }, null, 2))
  if (failed.length) process.exitCode = 1
} catch (error) {
  console.error(JSON.stringify({ url: target.href, setupError: String(error).split('\n')[0] }))
  process.exitCode = 2
} finally {
  if (browser) await browser.close()
}
