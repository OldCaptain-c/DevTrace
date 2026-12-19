// Opt-in live check. Use a temporary library and the packaged resources, not the user's reading state.
const { _electron } = require('playwright-core')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const assert = require('node:assert/strict')
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'devtrace-online-'))
const project = path.join(root, 'DevTrace')
const profile = path.join(project, '.profile')
const searchOnly = process.argv.includes('--search-only')
if (!searchOnly) fs.cpSync(path.resolve('release/resources/app'), project, { recursive: true })
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
async function run(fn) {
  const app = await _electron.launch({
    executablePath: searchOnly ? path.resolve('dist/win-unpacked/DevTrace.exe') : undefined,
    args: [...(searchOnly ? [] : [project]), '--user-data-dir=' + profile],
    env,
    timeout: 20000,
  })
  const p = await app.firstWindow()
  p.setDefaultTimeout(30000)
  const errors = []
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  const snap = (name) => p.screenshot({ path: 'artifacts/' + name + '.png' })
  try {
    await p.locator('[data-panel=online]').waitFor()
    await fn(p, snap, app)
    assert.deepEqual(errors, [])
  } catch (e) {
    await snap('online-error')
    console.error((await p.locator('#catalog').innerText()).slice(0, 500))
    throw e
  } finally {
    await app.close()
  }
}
async function verifySearch(p, snap) {
  await p.click('[data-panel=online]')
  await p.getByLabel(/古腾堡计划/).uncheck()
  const search = async (q, field = 'title') => {
    await p.selectOption('#field', field)
    await p.fill('#keyword', q)
    await p.press('#keyword', 'Enter')
    await p.locator('#report').filter({ hasText: '八零电子书' }).waitFor()
    console.log(q, await p.locator('#report').innerText())
  }
  const ming = p.getByRole('button', { name: '明朝那些事儿', exact: true }).and(p.locator('.bookInfo'))
  await search('明朝那些事儿')
  await ming.waitFor()
  await snap('search-ming')
  await ming.click()
  await p.locator('dialog .metadata').filter({ hasText: '当年明月' }).waitFor()
  await p.keyboard.press('Escape')
  await search('当年明月', 'author')
  await ming.waitFor()
  await search('红楼梦')
  await p.locator('#hits .bookInfo').filter({ hasText: '曹雪芹' }).first().waitFor()
  await snap('search-honglou')
  await search('明朝')
  const count = await p.locator('#hits .bookInfo').count()
  await p.click('#moreBooks')
  await p.locator('#report').filter({ hasText: /第 2 页.*八零电子书/ }).waitFor()
  assert.ok((await p.locator('#hits .bookInfo').count()) > count)
  console.log('Full-site title, details, author, partial matches and second page OK')
}
async function verify() {
  if (searchOnly) return run(verifySearch)
  console.log('Isolated library:', root)
  await run(async (p, snap, app) => {
    await p.click('[data-panel=online]')
    await p.click('#sources')
    await p.click('#providers .primary')
    await p.getByLabel('书源名称').fill('样例目录')
    await p.getByLabel('目录地址').fill('https://example.org/books.json')
    await p.click('dialog .primary')
    await p.getByLabel('启用 样例目录').waitFor()
    await p.getByLabel('启用 样例目录').uncheck()
    await p.getByLabel('启用 古腾堡计划').uncheck()
    await snap('sources')
    await p.click('#browse')
    await p.fill('#keyword', '红楼梦')
    await p.press('#keyword', 'Enter')
    await p.locator('#hits .bookInfo').filter({ hasText: '红楼梦' }).first().waitFor()
    await snap('online')
    await p.locator('#hits .bookInfo').filter({ hasText: '脂砚斋批本' }).first().click()
    await p.locator('dialog .metadata').filter({ hasText: '曹雪芹' }).waitFor()
    await p.click('dialog .primary')
    await p.keyboard.press('Control+j')
    await p.locator('#jobs .lit').first().waitFor({ timeout: 110000 })
    await snap('downloads')
    await p.click('#jobs .lit')
    await p.locator('h1').filter({ hasText: '上卷 第一回' }).waitFor()
    assert.equal(await p.locator('#books .chapter').count(), 121)
    assert.equal(await p.locator('#encoding').innerText(), 'GBK')
    await p.keyboard.press('ArrowRight')
    await p.locator('h1').filter({ hasText: '上卷 第二回' }).waitFor()
    console.log('TXT80 -> downloaded -> opened 120 chapters')
    await p.keyboard.press('Control+Shift+f')
    await p.locator('#hits .lit').filter({ hasText: '已入库' }).waitFor()
    await p.click('#sources')
    await p.getByLabel('启用 八零电子书').uncheck()
    await p.getByLabel('启用 古腾堡计划').check()
    await p.click('#browse')
    await p.fill('#keyword', 'Pride and Prejudice')
    await p.click('#goSearch')
    await p.locator('#hits .bookInfo').first().waitFor()
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(780, 530))
    await p.waitForFunction(() => innerWidth <= 780)
    await snap('online-narrow')
    await p.locator('#hits .downloadBtn').first().click()
    await p.click('#tasks')
    await p
      .locator('#jobs .catalogLine')
      .first()
      .getByText('阅读', { exact: true })
      .waitFor({ timeout: 110000 })
    await p.keyboard.press('Escape')
    assert.equal(fs.readdirSync(path.join(root, 'Downloads')).length, 2)
    console.log('Gutendex search + Gutenberg download OK')
  })
  await run(async (p) => {
    await p.locator('h1').filter({ hasText: '上卷 第二回' }).waitFor()
    await p.keyboard.press('Control+j')
    assert.equal(await p.locator('#jobs .catalogLine').count(), 2)
    await p.click('#sources')
    assert.equal(await p.getByLabel('启用 样例目录').isChecked(), false)
    console.log('Sources, history and reading position restored')
  })
}
verify().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
