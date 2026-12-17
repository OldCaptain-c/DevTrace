const fs = require('node:fs/promises')
const path = require('node:path')
const collator = new Intl.Collator('zh-CN', { numeric: true })
const heading =
  /^(?:第[零〇一二三四五六七八九十百千万两\d０-９]+[章节回部篇卷集](?![，。；！？、])|(?:chapter|part)\s+[\divxlc]+\b|(?:内容简介|简介|引子|前言|序章?|自序|序言|楔子|代序|尾声|终章|结语|后记|附录[零〇一二三四五六七八九十\d]*|跋|番外\d*)(?:$|[\s：:·—]))/i

function decode(bytes, override) {
  let encoding = override
  if (!encoding && bytes.length >= 2) {
    const bom = bytes.readUInt16LE(0)
    if (bom === 0xfeff) encoding = 'UTF-16LE'
    if (bom === 0xfffe) encoding = 'UTF-16BE'
  }
  if (!encoding) {
    try {
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'UTF-8' }
    } catch {
      encoding = 'GB18030'
    }
  }
  const text = new TextDecoder(encoding).decode(bytes)
  if (
    !override &&
    encoding === 'GB18030' &&
    !/[\x81-\xfe][0-9][\x81-\xfe][0-9]/.test(bytes.toString('latin1'))
  )
    encoding = 'GBK'
  return { text, encoding }
}

function parse(text, file, clean = true) {
  const lines = text
    .replace(/^\uFEFF/, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .split(/\r\n?|\n/)
  const stem = path.basename(file, path.extname(file))
  let author = '',
    title = stem
  const chapters = []
  let current
  function start(name) {
    current = { title: name, lines: [], subheads: [], size: 0 }
    chapters.push(current)
  }
  for (const raw of lines) {
    let line = raw.trim()
    if (!line) continue
    if (
      clean &&
      (/^-+用户上传之内容(?:开始|结束)-+$/.test(line) ||
        /^声明：本书为八零电子书\(txt80\.com\)/i.test(line))
    )
      continue
    const sub = /^<h[1-6]\b/i.test(line)
    line = line
      .replace(/<\/?(?:[pib]|em|strong|h[1-6])(?:\s[^>]*)?"?>/gi, '')
      .replaceAll('&nbsp;', ' ')
      .trim()
    if (!line) continue
    if (!current && line === stem) {
      title = line
      continue
    }
    if (!current && /^作者[:：]/.test(line)) {
      author = line.slice(3).trim()
      continue
    }
    if (line.length <= 64 && heading.test(line)) {
      start(line)
      continue
    }
    if (!current) start('正文')
    if (sub) current.subheads.push(current.lines.length)
    current.lines.push(line)
    current.size += line.length
  }
  if (!chapters.length) start(title)
  return { title, author, chapters }
}

// One folder is a series; unrelated stand-alone files can be placed at the root.
async function scan(root, { encodings = {}, clean = true } = {}) {
  const books = [],
    errors = []
  async function visit(dir) {
    let entries
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch (error) {
      errors.push(error.message)
      return
    }
    entries.sort((a, b) => collator.compare(a.name, b.name))
    const volumes = []
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue
      const file = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!['devtrace', 'node_modules'].includes(entry.name.toLowerCase())) await visit(file)
      } else if (entry.isFile() && /\.txt$/i.test(entry.name)) {
        const id = path.relative(root, file)
        try {
          const { text, encoding } = decode(await fs.readFile(file), encodings[id])
          const volume = { id, encoding, ...parse(text, file, clean) }
          if (dir === root) books.push(makeBook(id, [volume]))
          else volumes.push(volume)
        } catch (error) {
          errors.push(id + '：' + error.message)
        }
      }
    }
    if (volumes.length) books.push(makeBook(path.relative(root, dir), volumes))
  }
  await visit(root)
  books.sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }))
  return { books, errors }
}

function makeBook(id, volumes) {
  let title = volumes[0].title
  if (volumes.length > 1) {
    const series = title.match(/^(.+?)\s*(?:第?\d+卷?)[·. _-]/)?.[1]
    title = series && volumes.every((v) => v.title.startsWith(series)) ? series : path.basename(id)
  }
  let size = 0
  for (const v of volumes) {
    v.label = v.title === title ? title : v.title.replace(/^.*?(\d+)[·. _-](.+)$/, '第$1卷 · $2')
    // Inserting a preface or toggling cleanup must not move existing bookmarks.
    const seen = new Map()
    for (const chapter of v.chapters) {
      const occurrence = (seen.get(chapter.title) || 0) + 1
      seen.set(chapter.title, occurrence)
      chapter.id = JSON.stringify([v.id, chapter.title, occurrence])
      chapter.start = size
      size += chapter.size
    }
  }
  return { id, title, author: volumes[0].author, volumes, size }
}
module.exports = { decode, parse, scan }
