const { load } = require('cheerio/slim')
const { read, webUrl } = require('./network.cjs')
const base = 'https://www.txt80.cc'
const siteOrigins = new Set([base, 'https://www.txt02.com'])
const builtin = {
  txt80: base + '/all/',
  gutenberg: 'https://gutendex.com/books/',
}
const fileHosts = ['d.txt80.la', 'd.txt80.com', 'd.txt80.cc', 'www.txt80.cc']
const detailPath = /^\/[a-z0-9_-]+\/(?:\d{4}\/\d{2}\/)?txt\d+\.html$/i

function normalizeSource(s) {
  if (!s || !['txt80', 'gutenberg', 'json'].includes(s.kind)) throw Error('不支持的书源类型')
  const name = typeof s.name === 'string' ? s.name.trim() : ''
  if (!name || name.length > 40) throw Error('请填写 1–40 字的书源名称')
  const url = builtin[s.kind] || webUrl(s.url).href
  return { name, url, kind: s.kind, enabled: s.enabled !== false }
}
function normalizeSources(rows) {
  if (!Array.isArray(rows) || rows.length > 12) throw Error('书源应为 JSON 数组，最多 12 个')
  const sources = rows.map(normalizeSource)
  if (new Set(sources.map((s) => s.url)).size !== sources.length) throw Error('书源地址重复')
  return sources
}
function clean(value, n = 120) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, n) : ''
}
function metadata(title, author, summary = '', size = '') {
  return {
    title: clean(title),
    author: clean(author, 80),
    summary: clean(summary, 1000),
    size: clean(size, 24),
  }
}
function matches(book, q, field) {
  const value = (field === 'author' ? book.author : book.title).toLowerCase()
  return q
    .toLowerCase()
    .split(/\s+/)
    .every((term) => value.includes(term))
}
function bookTitle(text) {
  return text.trim().replace(/^《(.+)》(?:\s*全本TXT(?:小说|电子书)下载)?$/i, '$1')
}
function parseList(html, searchPage = 0) {
  const $ = load(html)
  const found = new Map()
  function add(a, container) {
    const path = a.attr('href')
    if (!detailPath.test(path) || found.has(path)) return
    const title = bookTitle(a.text())
    const author = container.find('a[href*="/writer/"]').first().text()
    const summary = container
      .find('p:not(.xm):not(.l)')
      .first()
      .text()
      .split('[')[0]
      .replace(/^小说简介：/, '')
    const size = container.find('.l').text().split('小说大小：')[1]
    if (title) found.set(path, { ...metadata(title, author, summary, size), path })
  }
  $('.slist').each((_, row) => add($(row).find('h4 a').first(), $(row)))
  if (searchPage) {
    // Search results have their own zero-based paging and a server-issued search ID.
    // Never treat sidebar recommendations as matches or follow arbitrary page links.
    if (!found.size) {
      const message = $('body').text()
      if (/没有搜索到相关的内容|系统搜索到约有\s*0\s*项/.test(message))
        return { items: [], more: false }
      if (/搜索间隔|过于频繁|秒后再|搜索时间间隔/.test(message))
        throw Error('八零搜索过于频繁，请稍后重试')
      if (/验证码|安全验证/.test(message)) throw Error('八零要求验证，请在浏览器中搜索并粘贴详情页网址')
      throw Error('八零未返回有效的搜索结果，请稍后重试或使用详情页网址')
    }
    const link = $('a[href]').filter((_, a) => $(a).text().trim() === '下一页').first().attr('href')
    let next
    if (link) {
      const url = webUrl(new URL(link, base))
      const id = url.searchParams.get('searchid')
      if (!siteOrigins.has(url.origin) || url.pathname !== '/e/search/result/index.php' ||
          url.searchParams.get('page') !== String(searchPage) || !/^\d{1,16}$/.test(id))
        throw Error('八零搜索分页链接无效，请重新搜索')
      next = base + '/e/search/result/index.php?page=' + searchPage + '&searchid=' + id
    }
    return { items: [...found.values()].slice(0, 120), more: !!next, next }
  }
  $('li a[href*="/txt"]').each((_, a) => add($(a), $(a).closest('li')))
  if (!found.size) throw Error('目录暂时不可用，或网站已改版')
  return { items: [...found.values()], more: !!$('#splitpage .next a').length }
}
function parseDetail(html, path) {
  const $ = load(html)
  const title = $('input[name=title]').attr('value') || $('h2').first().text()
  const author = $('dd a[href*="/writer/"]').first().text()
  const summary = $('meta[name=description]').attr('content')
  const size = $('dd')
    .filter((_, d) => $(d).text().includes('小说大小'))
    .find('span')
    .first()
    .text()
  const down = $('a[href^="/down/"]')
    .toArray()
    .map((a) => $(a).attr('href'))
    .find((h) => /^\/down\/txt[\da-z]+\.html$/i.test(h))
  if (!clean(title) || !down) throw Error('未找到下载入口，请检查详情页')
  return { ...metadata(title, author, summary, size), path, down }
}
function parseMirrors(html) {
  const $ = load(html)
  const urls = new Set()
  $('a[href]').each((_, a) => {
    if (!$(a).text().includes('下载到电脑')) return
    try {
      const u = webUrl(new URL($(a).attr('href').trim(), base))
      if (fileHosts.includes(u.hostname) && /^\/d\/file\/down\/.+\.txt$/i.test(u.pathname))
        urls.add(u.href)
    } catch {}
  })
  if (!urls.size) throw Error('暂无可用的 HTTPS TXT 直链')
  return [...urls].slice(0, 2)
}
function gutenberg(data) {
  if (!Array.isArray(data?.results)) throw Error('古腾堡目录格式异常')
  const items = []
  for (const row of data.results) {
    const url = Object.entries(row.formats || {}).find(([k]) => /^text\/plain\b/.test(k))?.[1]
    if (!url || !clean(row.title) || row.copyright === true) continue
    const u = webUrl(url)
    if (u.hostname !== 'www.gutenberg.org') continue
    items.push({
      ...metadata(row.title, row.authors?.map((a) => a.name).join('、'), row.summaries?.[0]),
      urls: [u.href],
    })
  }
  return { items, more: Boolean(data.next) }
}
function jsonCatalog(data, source) {
  const rows = Array.isArray(data) ? data : data?.books
  if (!Array.isArray(rows) || rows.length > 5000)
    throw Error('需要书籍数组或含 books 数组的 JSON（最多 5000 条）')
  return rows.map((row, i) => {
    const book = metadata(row?.title, row?.author, row?.summary, row?.size)
    if (!book.title || !clean(row?.url, 2048)) throw Error('目录第 ' + (i + 1) + ' 项缺少 title 或 url')
    const u = webUrl(new URL(row.url, source.url))
    if (u.origin !== new URL(source.url).origin || !/\.txt$/i.test(u.pathname))
      throw Error('自定义目录仅支持同源 HTTPS .txt 地址')
    return { ...book, urls: [u.href] }
  })
}

function createSources(get = read) {
  const cache = new Map()
  const searches = new Map()
  async function searchSite(query, field, number, fresh, signal) {
    const keyword = field === 'author' ? query : bookTitle(query)
    const show = field === 'author' ? 'softwriter' : 'title'
    const key = (page) => JSON.stringify([show, keyword, page])
    const cached = (page) => {
      const entry = searches.get(key(page))
      return entry && Date.now() - entry.time < 300000 ? entry.data : null
    }
    const hit = cached(number)
    if (hit && !fresh) return hit
    let url = base + '/e/search/index.php'
    let form
    if (number === 1) {
      form = new URLSearchParams({ show, keyboard: keyword, tbname: 'download', tempid: '1' }).toString()
    } else {
      url = cached(number - 1)?.next
      if (!url) throw Error('八零搜索分页已过期，请重新搜索')
    }
    const response = await get(url, { signal, form })
    const data = parseList(response.bytes.toString('utf8'), number)
    if (searches.size >= 24) searches.delete(searches.keys().next().value)
    searches.set(key(number), { time: Date.now(), data })
    return data
  }
  async function page(url, signal, fresh = false) {
    const hit = cache.get(url)
    if (!fresh && hit && Date.now() - hit.time < 300000) return hit.html
    const html = (await get(url, { signal })).bytes.toString('utf8')
    if (cache.size >= 12) cache.delete(cache.keys().next().value)
    cache.set(url, { html, time: Date.now() })
    return html
  }
  async function detail(item, signal) {
    if (!item.path || item.down) return item
    if (!detailPath.test(item.path)) throw Error('不支持的详情页')
    return parseDetail(await page(base + item.path, signal), item.path)
  }
  async function search(input, { query = '', field = 'title', number = 1, fresh = false } = {}, signal) {
    const s = normalizeSource(input)
    const q = clean(query, 400)
    if (!Number.isInteger(number) || number < 1 || number > 10000) throw Error('无效的目录页')
    if (/^https?:\/\//i.test(q)) {
      if (s.kind !== 'txt80') return { items: [], more: false }
      const u = webUrl(q)
      if (!siteOrigins.has(u.origin) || !detailPath.test(u.pathname))
        throw Error('请粘贴 www.txt80.cc 或 www.txt02.com 的 HTTPS 书籍详情页链接')
      return { items: [await detail({ path: u.pathname }, signal)], more: false }
    }
    let data
    if (s.kind === 'txt80') {
      if (q) return searchSite(q, field, number, fresh, signal)
      const url = s.url + (number === 1 ? '' : 'index_' + number + '.html')
      data = parseList(await page(url, signal, fresh))
    } else {
      const url = new URL(s.url)
      if (s.kind === 'gutenberg') {
        if (q) url.searchParams.set('search', q)
        if (number > 1) url.searchParams.set('page', number)
      }
      let json
      const raw = await page(url.href, signal, fresh)
      try {
        json = JSON.parse(raw)
      } catch {
        throw Error('书源没有返回有效 JSON')
      }
      if (s.kind === 'gutenberg') data = gutenberg(json)
      else {
        const rows = jsonCatalog(json, s).filter((row) => matches(row, q, field))
        return { items: rows.slice((number - 1) * 50, number * 50), more: rows.length > number * 50 }
      }
    }
    data.items = data.items.filter((row) => matches(row, q, field)).slice(0, 120)
    return data
  }
  async function resolve(item, signal) {
    if (item.urls) return { urls: item.urls }
    const info = await detail(item, signal)
    const html = await page(base + info.down, signal, true)
    return { urls: parseMirrors(html), hosts: fileHosts }
  }
  return { search, detail, resolve }
}
module.exports = {
  normalizeSources,
  createSources,
  parseList,
  parseDetail,
  parseMirrors,
  jsonCatalog,
  gutenberg,
}
