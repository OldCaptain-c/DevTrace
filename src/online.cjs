const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const { createSources, normalizeSources } = require('./sources.cjs')
const { download } = require('./downloads.cjs')

function registerOnline({ ipcMain, shell, dialog }, win, root) {
  const catalog = createSources()
  const items = new Map()
  const requests = new Map()
  let downloading = false
  const lookup = (id) => {
    if (!items.has(id)) throw Error('结果已过期，请重新搜索')
    return items.get(id)
  }
  const handle = (channel, fn) =>
    ipcMain.handle(channel, async (event, ...args) => {
      if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame)
        throw Error('无效窗口')
      try {
        return { data: await fn(...args) }
      } catch (e) {
        return { error: e.message }
      }
    })
  async function job(id, fn) {
    if (typeof id !== 'string' || requests.has(id) || requests.size >= 16)
      throw Error('请求过多，请稍后重试')
    const controller = new AbortController()
    requests.set(id, controller)
    try {
      return await fn(controller.signal)
    } finally {
      requests.delete(id)
    }
  }
  win.on('closed', () => {
    for (const controller of requests.values()) controller.abort()
  })
  handle('sources:validate', normalizeSources)
  handle('sources:export', async (rows) => {
    const data = normalizeSources(rows)
    const result = await dialog.showSaveDialog(win, {
      defaultPath: 'DevTrace-sources.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    if (result.canceled) return false
    if (!/\.json$/i.test(result.filePath)) throw Error('请选择 .json 文件')
    await fs.writeFile(result.filePath, JSON.stringify(data, null, 2))
    return true
  })
  handle('sources:site', () => shell.openExternal('https://www.txt80.cc/'))
  handle('online:cancel', (id) => requests.get(id)?.abort())
  handle('online:search', (id, s, opts) =>
    job(id, async (signal) => {
      const result = await catalog.search(s, opts, signal)
      if (opts.probe) return { count: result.items.length }
      const rows = result.items.map((item) => {
        const token = randomUUID()
        if (items.size >= 2000) items.delete(items.keys().next().value)
        items.set(token, item)
        const { title, author, summary, size } = item
        return { token, title, author, summary, size }
      })
      return { items: rows, more: result.more }
    }),
  )
  handle('online:detail', async (token) => {
    const item = await catalog.detail(lookup(token))
    items.set(token, item)
    const { title, author, summary, size } = item
    return { title, author, summary, size }
  })
  handle('online:download', (id, token) =>
    job(id, async (signal) => {
      if (downloading) throw Error('已有下载任务正在运行')
      downloading = true
      try {
        const notify = (info) => {
          if (!win.isDestroyed()) win.webContents.send('online:progress', { id, ...info })
        }
        return await download(root, lookup(token), catalog.resolve, signal, notify)
      } finally {
        downloading = false
      }
    }),
  )
}
module.exports = { registerOnline }
