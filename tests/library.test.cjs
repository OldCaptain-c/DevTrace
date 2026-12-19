const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
const { decode, parse, scan, installedLibrary } = require('../src/library.cjs')

test('installed edition uses desktop books or creates a separate Documents library', async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'devtrace-library-'))
  t.after(() => fs.rm(temp, { recursive: true, force: true }))
  const desktop = path.join(temp, 'Desktop')
  const documents = path.join(temp, 'Documents')
  const books = path.join(desktop, 'books')
  await fs.mkdir(books, { recursive: true })
  assert.equal(await installedLibrary(desktop, documents), books)
  await assert.rejects(fs.stat(documents), { code: 'ENOENT' })

  const newDesktop = path.join(temp, 'NewDesktop')
  const fallback = path.join(documents, 'DevTrace', 'books')
  assert.equal(await installedLibrary(newDesktop, documents), fallback)
  assert.ok((await fs.stat(fallback)).isDirectory())
  assert.equal(await installedLibrary(newDesktop, documents), fallback)
})

test('UTF-8, UTF-16 and GBK decoding', () => {
  assert.equal(decode(Buffer.from('小说')).text, '小说')
  assert.equal(decode(Buffer.from('\ufeff章节', 'utf16le')).text, '章节')
  assert.deepEqual(decode(Buffer.from('d6d0cec4', 'hex')), { text: '中文', encoding: 'GBK' })
  assert.equal(decode(Buffer.alloc(0)).text, '')
})
test('chapter fallback, markup and notes', () => {
  const file = parse(
    '作者：测试\n序章\n开头\n第001章 标题\n<p">段落\n<h4>注释</h4>\n﹝1﹞见本书第一章。\n后记\n最后',
    '示例.txt',
  )
  assert.equal(file.author, '测试')
  assert.deepEqual(
    file.chapters.map((c) => c.title),
    ['序章', '第001章 标题', '后记'],
  )
  assert.deepEqual(file.chapters[1].lines, ['段落', '注释', '﹝1﹞见本书第一章。'])
  assert.deepEqual(file.chapters[1].subheads, [1])
  assert.equal(parse('没有章节\n第二句话', '短篇.txt').chapters.length, 1)
})
test('current library: 7 + 225 numbered chapters, ordered volumes, no corrupt text', async () => {
  const { books, errors } = await scan(path.resolve(__dirname, '../..'))
  assert.deepEqual(errors, [])
  const ming = books.find((b) => b.title === '万历十五年')
  const song = books.find((b) => b.title === '如果这是宋史')
  assert.equal(ming.volumes[0].chapters.length, 11)
  assert.equal(ming.volumes[0].chapters.at(-1).title, '附录二')
  const raw = await scan(path.resolve(__dirname, '../..'), { clean: false })
  const unfiltered = raw.books.find((b) => b.id === ming.id)
  assert.equal(
    unfiltered.volumes[0].chapters.find((c) => c.title === '第一章 万历皇帝').id,
    ming.volumes[0].chapters[2].id,
  )
  assert.deepEqual(
    song.volumes.map((v) => v.chapters.length),
    [25, 26, 25, 23, 23, 23, 23, 21, 22, 26],
  )
  for (const b of [ming, song]) {
    let n = 0
    for (const v of b.volumes) {
      assert.equal(v.encoding, 'GBK')
      const chapters = v.chapters.filter((c) => c.title.startsWith('第'))
      assert.match(chapters[0].title, /^第一章 /)
      n += chapters.length
      for (const c of v.chapters) {
        assert.ok(c.size > 0)
        assert.doesNotMatch(c.lines.join(''), /�|txt80\.com|<\/?[pihb]/i)
      }
    }
    assert.equal(n, b === ming ? 7 : 225)
  }
})
