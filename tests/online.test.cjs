const { test } = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs/promises')
const os = require('node:os')
const { webUrl } = require('../src/network.cjs')
const { createSources, normalizeSources, parseMirrors } = require('../src/sources.cjs')
const { download, validateText, safeName } = require('../src/downloads.cjs')
const { parse, scan } = require('../src/library.cjs')
const eight = { name: '八零', kind: 'txt80' }
const custom = { name: '自建目录', kind: 'json', url: 'https://books.example.org/dir/books.json' }
const sample = { title: '测试书', author: '作者某', url: 'a.txt' }
const txt = {
  bytes: Buffer.from('第一章 开始\n这是测试正文\n第二章 结束\n这是结尾'),
  type: 'text/plain; charset=utf-8',
}
const response = (body) => ({ bytes: Buffer.from(body) })
test('volume titles are not confused with references or duplicated internal headings', () => {
  const parsed = parse(
    '[红楼梦 / 曹雪芹 著 ]\n书籍介绍:\n简介文字\n上卷 第一回 标题\n更新时间:2007 本章字数:100\n第一回中既将事情表明。\n下卷 第一一九回　下篇\n第一一九回 下篇\n最后一段',
    'sample.txt',
  )
  assert.equal(parsed.author, '曹雪芹')
  assert.deepEqual(
    parsed.chapters.map((c) => c.title),
    ['内容简介', '上卷 第一回 标题', '下卷 第一一九回　下篇'],
  )
  assert.deepEqual(parsed.chapters[1].lines, ['第一回中既将事情表明。'])
})
test('TXT80: empty query uses the catalog; both public detail domains resolve to the same book', async () => {
  const requests = []
  const catalog = createSources(async (url) => {
    requests.push(url)
    const path = new URL(url).pathname
    if (path === '/all/')
      return response(
        '<li><a href="/wenxue/2017/07/txt6593.html">红楼梦</a> / <a href="/writer/曹雪芹/">曹雪芹</a></li><div id="splitpage"><li class="next"><a href="/all/index_2.html">下一页</a></li></div>',
      )
    if (path === '/wenxue/2017/07/txt6593.html')
      return response('<h2>红楼梦</h2><a href="/down/txt8c6593b0.html">下载</a>')
    if (path === '/down/txt8c6593b0.html')
      return response(
        '<a href=" https://d.txt80.la/d/file/down/8/abc.txt ">下载到电脑</a><a href="https://example.org/d/file/down/8/abc.txt">下载到电脑</a>',
      )
    throw Error('unexpected URL')
  })
  const row = await catalog.search(eight)
  assert.equal(row.more, true)
  assert.equal(row.items.length, 1)
  assert.equal((await catalog.search(eight)).items.length, 1)
  assert.equal(requests.length, 1)
  const { items } = await catalog.search(eight, {
    query: 'https://www.txt80.cc/wenxue/2017/07/txt6593.html',
  })
  assert.deepEqual((await catalog.search(eight, {
    query: 'https://www.txt02.com/wenxue/2017/07/txt6593.html',
  })).items, items)
  assert.deepEqual((await catalog.resolve(items[0])).urls, ['https://d.txt80.la/d/file/down/8/abc.txt'])
  await assert.rejects(catalog.search(eight, { query: 'https://www.txt80.cc/e/search/index.php' }))
  assert.throws(() => parseMirrors('<a href="https://d.txt80.la/d/file/down/8/file.exe">下载到电脑</a>'))
})
test('TXT80 submits full-site title and author searches, isolates caches and follows result pages', async () => {
  const calls = []
  const row = (title, id) =>
    '<div class="slist"><h4><a href="/junshi/txt' + id + '.html">《' + title +
    '》全本TXT电子书下载</a></h4><p class="xm"><a href="/writer/1/">当年明月</a></p>' +
    '<p class="l">小说大小：3.1 MB</p></div>'
  const catalog = createSources(async (url, { form }) => {
    calls.push(url)
    if (form) {
      assert.equal(url, 'https://www.txt80.cc/e/search/index.php')
      const params = new URLSearchParams(form)
      assert.equal(params.get('tbname'), 'download')
      assert.equal(params.get('tempid'), '1')
      if (params.get('show') === 'softwriter') {
        assert.equal(params.get('keyboard'), '当年明月')
        return response(row('明朝那些事儿', 27146))
      }
      assert.equal(params.get('show'), 'title')
      assert.equal(params.get('keyboard'), '明朝那些事')
      return response(row('明朝那些事儿', 27146) +
        '<li><a href="/junshi/txt77.html">其他推荐</a></li>' +
        '<a href="/e/search/result/index.php?page=1&amp;searchid=324">下一页</a>')
    }
    assert.equal(url, 'https://www.txt80.cc/e/search/result/index.php?page=1&searchid=324')
    return response(row('明朝那些事续篇', 2))
  })
  const first = await catalog.search(eight, { query: '明朝那些事' })
  assert.deepEqual(first.items.map((i) => [i.title, i.author, i.size]), [['明朝那些事儿', '当年明月', '3.1 MB']])
  assert.equal(first.more, true)
  assert.deepEqual(await catalog.search(eight, { query: '《明朝那些事》全本TXT电子书下载' }), first)
  assert.equal(calls.length, 1)
  assert.equal((await catalog.search(eight, { field: 'author', query: '当年明月' })).items.length, 1)
  const second = await catalog.search(eight, { query: '明朝那些事', number: 2 })
  assert.equal(second.more, false)
  assert.equal(second.items[0].title, '明朝那些事续篇')
  await assert.rejects(catalog.search(eight, { query: '其他查询', number: 2 }), /分页/)
  assert.equal(calls.length, 3)
})
test('TXT80 distinguishes empty searches from error pages and refuses external pagination', async () => {
  const search = (body) => createSources(async () => response('<body>' + body + '</body>'))
    .search(eight, { query: '示例' })
  assert.deepEqual(await search('<b>没有搜索到相关的内容</b>'), { items: [], more: false })
  await assert.rejects(search('搜索间隔过短'), /频繁/)
  await assert.rejects(search('验证码'), /验证/)
  await assert.rejects(search('unexpected page'), /有效的搜索结果/)
  await assert.rejects(search('<div class="slist"><h4><a href="/junshi/txt1.html">测试</a></h4></div>' +
    '<a href="https://example.org/e/search/result/index.php?page=1&amp;searchid=9">下一页</a>'), /分页链接/)
})
test('custom catalogs: HTTPS, same origin, inert JSON, de-duplication', async () => {
  for (const url of [
    'http://example.org/',
    'https://localhost',
    'https://127.0.0.1',
    'file:///tmp/book.json',
    'https://user@example.com',
  ])
    assert.throws(() => webUrl(url))
  assert.throws(() => normalizeSources([custom, custom]))
  assert.equal(normalizeSources([{ ...custom, script: 'not executable' }])[0].script, undefined)
  const catalog = createSources(async () => response(JSON.stringify({ books: [sample] })))
  const data = await catalog.search(custom, { query: '测试' })
  assert.deepEqual(data.items[0].urls, ['https://books.example.org/dir/a.txt'])
  const bad = createSources(async () =>
    response(JSON.stringify([{ ...sample, url: 'https://other.example.org/book.txt' }])),
  )
  await assert.rejects(bad.search(custom), /同源/)
})
test('reject HTML and binary files, reserved names and empty data', () => {
  assert.throws(() => validateText(response('<!doctype html><html>error</html>')))
  assert.throws(() => validateText(response('PK\x03\x04\0')))
  assert.throws(() => validateText(response('')))
  assert.throws(() => validateText({ ...txt, type: 'application/zip' }))
  assert.throws(() => safeName('CON.txt'))
  assert.throws(() => safeName('../../outside'))
  assert.equal(validateText(txt), 'UTF-8')
})
test('failed mirror falls back, library sees one complete book and duplicate cannot overwrite', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devtrace-files-'))
  const signal = new AbortController().signal
  const resolve = async () => ({ urls: ['a', 'b'] })
  const calls = []
  const get = async (u) => {
    calls.push(u)
    return u === 'a' ? response('<html>bad response</html>') : txt
  }
  const go = () => download(root, sample, resolve, signal, () => {}, get)
  const saved = await go()
  assert.deepEqual(calls, ['a', 'b'])
  const { books } = await scan(root)
  assert.equal(books.length, 1)
  assert.equal(books[0].id, saved.bookId)
  assert.equal(books[0].volumes[0].chapters.length, 2)
  await assert.rejects(go(), /同名/)
  const dir = path.join(root, saved.bookId)
  assert.deepEqual(await fs.readdir(dir), ['测试书.txt'])
  assert.deepEqual(await fs.readFile(path.join(dir, '测试书.txt')), txt.bytes)
})
test('cancellation never publishes a partial book; retry succeeds', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'devtrace-cancel-'))
  const stop = new AbortController()
  const resolve = async () => ({ urls: ['a'] })
  await assert.rejects(
    download(
      root,
      sample,
      resolve,
      stop.signal,
      () => {},
      async () => {
        stop.abort()
        return txt
      },
    ),
    /abort/i,
  )
  assert.deepEqual(await fs.readdir(path.join(root, 'Downloads')), [])
  await download(
    root,
    sample,
    resolve,
    new AbortController().signal,
    () => {},
    async () => txt,
  )
  assert.equal((await scan(root)).books.length, 1)
})
