const { _electron } = require('playwright-core')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const assert = require('node:assert/strict')

async function verify(installed) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'devtrace-updates-'))
  const env = { ...process.env, LOCALAPPDATA: profile }
  delete env.ELECTRON_RUN_AS_NODE
  const app = await _electron.launch({
    executablePath: path.resolve(installed ? 'dist/win-unpacked/DevTrace.exe' : 'release/DevTrace.exe'),
    args: ['--user-data-dir=' + profile],
    env,
    timeout: 15000,
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(7000)
    await app.evaluate(({ app }, installed) => {
      const releases = 'https://github.com/OldCaptain-c/DevTrace/releases'
      global.fetch = async () => Response.redirect(releases + '/tag/v99.0.0')
      if (!installed) return
      // Keep the packaged updater, replacing only its transport and final launch.
      const local = process.getBuiltinModule('module').createRequire(app.getAppPath() + '/package.json')
      const updater = local('electron-updater').autoUpdater
      const bytes = Buffer.from('non-executable update fixture')
      const sha512 = local('node:crypto').createHash('sha512').update(bytes).digest('base64')
      const url = 'DevTrace-Setup-99.0.0-x64.exe'
      updater.httpExecutor.request = async (opts) => {
        if (opts.hostname !== 'github.com' || !opts.path.startsWith('/OldCaptain-c/DevTrace/releases/download/v99.0.0/latest.yml'))
          throw Error('Incorrect manifest URL')
        return JSON.stringify({ version: '99.0.0', files: [{ url, sha512, size: bytes.length }] })
      }
      updater.httpExecutor.download = async (source, destination, options) => {
        if (source.href !== releases + '/download/v99.0.0/' + url || options.sha512 !== sha512)
          throw Error('Incorrect asset URL or digest')
        options.onProgress({ percent: 50 })
        await local('node:fs/promises').writeFile(destination, bytes)
      }
      updater.quitAndInstall = () => { global.simulatedInstall = true }
    }, installed)
    await page.locator('#updateNav').click()
    const dialog = page.locator('dialog.updates')
    await dialog.getByText(/发现新版本 99\.0\.0/).waitFor()
    assert.equal(await dialog.getByRole('checkbox').isChecked(), installed)
    await dialog.getByRole('checkbox').uncheck()
    const download = dialog.getByRole('button', { name: '下载更新' })
    if (!installed) {
      assert.equal(await download.count(), 0)
      await dialog.getByText(/手动下载/).waitFor()
      console.log('Portable: check and manual update only')
      return
    }
    await download.click()
    await dialog.getByText(/已下载/).waitFor()
    await dialog.getByRole('button', { name: '关闭' }).click()
    await page.locator('[data-act=more]').click()
    await page.locator('dialog').getByText('检查更新').click()
    assert.equal(await dialog.getByRole('checkbox').isChecked(), false)
    assert.equal(await app.evaluate(() => !!global.simulatedInstall), false)
    await dialog.getByRole('button', { name: '退出并安装' }).click()
    await dialog.getByText(/正在校验/).waitFor()
    await app.evaluate(async () => {
      for (let i = 0; i < 100 && !global.simulatedInstall; i++)
        await new Promise((resolve) => setTimeout(resolve, 20))
      if (!global.simulatedInstall) throw Error('No verified install request')
    })
    console.log('Installed: release check, manifest, download, deferred install confirmation OK')
  } finally {
    await app.close()
  }
}
verify(false).then(() => verify(true)).catch((error) => {
  console.error(error)
  process.exitCode = 1
})
