const semver = require('semver')
const { createHash } = require('node:crypto')
const { createReadStream } = require('node:fs')
const releases = 'https://github.com/OldCaptain-c/DevTrace/releases'

// GitHub redirects /latest to a stable tag, or back to /releases if none exists.
// Inspect the redirect itself: no API token or HTML scraping is required.
async function latestRelease() {
  const res = await fetch(releases + '/latest', {
    method: 'HEAD',
    redirect: 'manual',
    signal: AbortSignal.timeout(12000),
  })
  const location = res.headers.get('location')
  if (res.status !== 302 || !location) throw Error('Unexpected GitHub response')
  const target = new URL(location, releases).href
  if (target === releases) return null
  const prefix = releases + '/tag/'
  const tag = target.slice(prefix.length)
  if (!target.startsWith(prefix) || !/^v?\d+\.\d+\.\d+$/.test(tag) || !semver.valid(tag))
    throw Error('Invalid release tag')
  return tag
}

function installerInfo(result, version) {
  const info = result?.updateInfo
  const file = info?.files?.[0]
  if (
    !result?.isUpdateAvailable ||
    info?.version !== version ||
    !Array.isArray(info.files) ||
    info.files.length !== 1 ||
    info.packages ||
    file?.url !== 'DevTrace-Setup-' + version + '-x64.exe' ||
    typeof file.sha512 !== 'string' ||
    !/^[a-zA-Z0-9+/]{86}==$/.test(file.sha512) ||
    !Number.isSafeInteger(file.size) ||
    file.size <= 0 ||
    file.size > 512 * 1024 * 1024
  ) throw Error('Invalid Windows update metadata')
  return file
}

async function verifyInstaller(path, file) {
  const hash = createHash('sha512')
  let size = 0
  for await (const chunk of createReadStream(path)) {
    size += chunk.length
    if (size > file.size) throw Error('Invalid size')
    hash.update(chunk)
  }
  if (size !== file.size || hash.digest('base64') !== file.sha512) throw Error('Invalid installer')
}

function createUpdates(current, updater, notify, latest = latestRelease) {
  let state = { current, installed: !!updater, phase: 'idle' }
  let tag, file
  function set(phase, fields = {}) {
    state = { current, installed: !!updater, phase, ...fields }
    notify(state)
    return state
  }
  if (updater) {
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = false
    updater.allowDowngrade = false
    updater.allowPrerelease = false
    updater.disableWebInstaller = true
    updater.disableDifferentialDownload = true
    updater.on('download-progress', ({ percent }) => {
      if (state.phase === 'downloading')
        set('downloading', { version: state.version, percent: Math.min(100, Math.round(percent)) })
    })
    updater.on('error', () => {
      if (state.phase === 'installing') set('error', { message: '无法启动安装程序，请从 GitHub 手动安装。' })
    })
  }
  async function check() {
    if (['checking', 'downloading', 'ready', 'installing'].includes(state.phase)) return state
    set('checking')
    try {
      tag = await latest()
      if (!tag) return set('empty')
      const version = semver.valid(tag)
      return set(semver.gt(version, current) ? 'available' : 'current', { version })
    } catch {
      return set('error', { message: '无法确认 GitHub 最新正式版，请检查网络或发布标签后重试。' })
    }
  }
  async function download() {
    if (!updater || state.phase !== 'available') return state
    const { version } = state
    set('downloading', { version, percent: 0 })
    try {
      // Pin both the manifest and the binary to the tag the user approved.
      updater.setFeedURL({ provider: 'generic', url: releases + '/download/' + tag + '/' })
      file = installerInfo(await updater.checkForUpdates(), version)
      await updater.downloadUpdate()
      return set('ready', { version })
    } catch {
      return set('error', { version, message: '更新下载或校验失败，请检查网络，或确认该版本已上传 latest.yml 和安装包。' })
    }
  }
  async function install() {
    if (!updater || state.phase !== 'ready') return state
    set('installing', { version: state.version })
    try {
      // The user may have left the downloaded file in the cache for some time.
      await verifyInstaller(updater.installerPath, file)
      updater.quitAndInstall(false)
    } catch {
      return set('error', { message: '安装包校验失败，已停止安装。请重新检查更新。' })
    }
    return state
  }
  return { check, download, install, status: () => state }
}

function registerUpdates({ app, ipcMain, shell }, win, installed) {
  const updater = installed ? require('electron-updater').autoUpdater : null
  const updates = createUpdates(app.getVersion(), updater, (state) => {
    if (!win.isDestroyed()) win.webContents.send('update:state', state)
  })
  const actions = { ...updates, releases: () => shell.openExternal(releases) }
  for (const [action, fn] of Object.entries(actions)) {
    ipcMain.handle('update:' + action, async (event) => {
      if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame)
        throw Error('无效窗口')
      try {
        return { data: await fn() }
      } catch {
        return { error: '更新操作失败，请稍后重试。' }
      }
    })
  }
}
module.exports = { registerUpdates, latestRelease, createUpdates, installerInfo }
