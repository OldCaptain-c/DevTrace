const path = require('node:path')
const fs = require('node:fs/promises')
const { decode } = require('./library.cjs')
const { read, MB } = require('./network.cjs')

function safeName(title) {
  const name = Array.from(
    title
      .normalize('NFKC')
      .replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '_')
      .trim(),
  )
    .slice(0, 70)
    .join('')
    .replace(/[. ]+$/, '')
  if (
    !name ||
    name.startsWith('.') ||
    /^(con|prn|aux|nul|lpt\d|com\d)(\.|$)|^(devtrace|node_modules)$/i.test(name)
  )
    throw Error('书名不能用作本地文件名')
  return name
}
function validateText({ bytes, type }) {
  if (!bytes?.length || bytes.length > 32 * MB) throw Error('文件为空或超过 32 MB')
  if (
    type &&
    !/^(text\/plain|application\/(octet-stream|x-download|download|force-download))\b/i.test(type)
  )
    throw Error('返回的文件类型不是 TXT')
  const { text, encoding } = decode(bytes)
  const prefix = text.trimStart().slice(0, 4096)
  if (
    !prefix ||
    /<!doctype|<html\b|<head\b|<script\b|^%PDF-|^MZ.{0,2}\x00|^PK\x03/i.test(prefix) ||
    /[\0-\x08\x0e-\x1a]/.test(text) ||
    (text.match(/\uFFFD/g) || []).length > text.length / 100 ||
    !/\p{L}{2}/u.test(text)
  )
    throw Error('不是可读的 TXT 正文，请检查书源')
  return encoding
}
async function destination(root, title) {
  const name = safeName(title)
  const dir = path.join(root, 'Downloads')
  try {
    await fs.mkdir(dir)
  } catch (e) {
    if (e.code !== 'EEXIST') throw e
  }
  const stat = await fs.lstat(dir)
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('Downloads 必须是普通文件夹')
  const folder = path.join(dir, name)
  try {
    await fs.lstat(folder)
    throw Error('同名目录已存在，未覆盖本地书籍')
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  return { folder, file: path.join(folder, name + '.txt'), bookId: path.relative(root, folder) }
}
async function download(root, item, resolve, signal, notify, get = read) {
  const { folder, file, bookId } = await destination(root, item.title)
  signal.throwIfAborted()
  const { urls, hosts } = await resolve(item, signal)
  let bytes, encoding, last
  for (const [index, url] of urls.entries()) {
    signal.throwIfAborted()
    try {
      const progress = (received, total) => notify({ received, total, mirror: index + 1 })
      progress(0, 0)
      const response = await get(url, { signal, hosts, download: true, progress })
      encoding = validateText(response)
      bytes = response.bytes
      break
    } catch (e) {
      last = e
    }
  }
  signal.throwIfAborted()
  if (!bytes) throw last || Error('没有可用下载地址')
  // Create the book directory exclusively after validation. The scanner ignores .part files.
  await fs.mkdir(folder)
  const temp = file + '.part'
  let owned = false
  try {
    const handle = await fs.open(temp, 'wx')
    owned = true
    try {
      await handle.writeFile(bytes, { signal })
    } finally {
      await handle.close()
    }
    signal.throwIfAborted()
    await fs.link(temp, file)
    return { bookId, encoding, bytes: bytes.length }
  } finally {
    if (owned) await fs.unlink(temp).catch(() => {})
    await fs.rmdir(folder).catch(() => {}) // only removes an empty folder after a failed write
  }
}
module.exports = { download, validateText, safeName }
