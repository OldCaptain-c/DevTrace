'use strict'
const $ = (s) => document.querySelector(s)
const $$ = (s) => [...document.querySelectorAll(s)]
const area = $('#scroll'),
  article = $('article'),
  side = $('aside'),
  modal = $('dialog')
const api = window.desktop
const config = Object.assign(
  {
    size: 18,
    leading: 1.95,
    width: 1100,
    family: 'Microsoft YaHei',
    speed: 32,
    mode: 'editor',
    clean: true,
    num: true,
    map: true,
    light: false,
    encodings: {},
    progress: {},
    marks: [],
    tabs: null,
  },
  JSON.parse(localStorage.getItem('workspace') || '{}'),
)
const modes = { editor: '文本编辑器', comment: 'C 注释', log: '日志' }
let books = [],
  book,
  chapter,
  panel = 'tree',
  compact = false,
  auto = false
let expanded = new Set(['root']),
  errors = [],
  pending,
  timer,
  notice,
  loading = false
const save = () => localStorage.setItem('workspace', JSON.stringify(config))
function el(tag, cls, label) {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  if (label != null) node.textContent = label
  return node
}
function icon(name, cls = '') {
  const i = el('i', 'codicon codicon-' + name + ' ' + cls)
  i.ariaHidden = 'true'
  return i
}
function btn(title, name, fn, cls = '') {
  const node = el('button', cls)
  node.title = title
  node.ariaLabel = title
  if (name) node.append(icon(name))
  else node.append(el('span', 'label', title))
  node.onclick = fn
  return node
}
function toast(msg) {
  $('#toast').hidden = false
  $('#toast').textContent = msg
  clearTimeout(notice)
  notice = setTimeout(() => ($('#toast').hidden = true), 2700)
}
function lookup(id) {
  return books.find((b) => b.id === id)
}
function locate(b, id) {
  return b?.chapters.find((c) => c.id === id)
}
function defaultChapter(b) {
  return b.chapters.find((c) => /^(?:[上中下]卷\s+)?第.+[章节回]/.test(c.title)) || b.chapters[0]
}
function label(c) {
  return (c.book.volumes.length > 1 ? c.volume.label + '  /  ' : '') + c.title
}
async function load(refresh = false) {
  if (loading) {
    loadingAgain = true
    return
  }
  loading = true
  try {
    const data = await api.scan({ clean: config.clean, encodings: config.encodings })
    remember()
    books = data.books
    errors = data.errors
    for (const b of books) {
      b.chapters = b.volumes.flatMap((v) =>
        v.chapters.map((c) => Object.assign(c, { volume: v, book: b })),
      )
    }
    config.tabs = (config.tabs || books.slice(0, 2).map((b) => b.id)).filter(lookup)
    book = chapter = null
    if (books.length) openBook(lookup(config.active) || books[0])
    else {
      play(false)
      $('#tabList').replaceChildren()
      $('#path').textContent = 'BOOKS'
      article.replaceChildren(
        el('div', 'hint', '未找到 TXT 文件。请把小说放入 books 下，然后按 Ctrl+R 刷新。'),
        btn('打开书库文件夹', null, () => api.folder(), 'primary'),
      )
      $('#end').replaceChildren()
      $('#map').hidden = true
      for (const n of $$('#statusTitle,#line,#percent,#encoding,#saved')) n.textContent = ''
      tree()
    }
    if (panel === 'online') onlineUI.refresh()
    else if (panel !== 'tree') showPanel(panel)
    if (errors.length) toast(errors.join('；'))
    else if (refresh)
      toast(
        '已刷新 · ' +
          books.length +
          ' 部书，' +
          books.reduce((n, b) => n + b.volumes.length, 0) +
          ' 个文件',
      )
  } catch (e) {
    toast('读取失败：' + e.message)
    console.error(e)
  } finally {
    loading = false
    if (loadingAgain) {
      loadingAgain = false
      return load()
    }
  }
}
let loadingAgain = false
function openBook(b, target, pos, query = '') {
  if (!b) return
  remember()
  const lastVolume = chapter?.volume
  const prev = config.progress[b.id]
  book = b
  config.active = b.id
  if (!config.tabs.includes(b.id)) config.tabs.push(b.id)
  chapter = target || locate(b, prev?.chapter) || defaultChapter(b)
  if (lastVolume && lastVolume !== chapter.volume && lastVolume.id !== book.id)
    expanded.delete(lastVolume.id)
  expanded.add('root')
  expanded.add(b.id)
  expanded.add(chapter.volume.id)
  tabs()
  tree(true)
  render(pos ?? (target ? null : prev), query)
  if (panel === 'history') recent()
  if (panel !== 'online') area.focus({ preventScroll: true })
}
function tabs() {
  $('#tabList').replaceChildren()
  for (const id of config.tabs) {
    const b = lookup(id)
    const t = el('div', 'tab' + (b === book ? ' active' : ''))
    const open = btn(b.title, null, () => {
      if (panel === 'online') showPanel('tree')
      openBook(b)
    })
    open.prepend(icon('markdown', 'blue'))
    t.append(
      open,
      btn('关闭标签页', 'close', () => {
        if (config.tabs.length === 1) return toast('已是最后一个标签页')
        config.tabs = config.tabs.filter((k) => k !== id)
        if (b === book) openBook(lookup(config.tabs.at(-1)))
        else {
          tabs()
          save()
        }
      }),
    )
    $('#tabList').append(t)
  }
  $('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
function branch(key, title, depth, kind, count) {
  const open = expanded.has(key)
  const node = btn(
    title,
    null,
    () => {
      if (open) expanded.delete(key)
      else expanded.add(key)
      tree()
    },
    kind ? 'branch' : 'root',
  )
  node.ariaExpanded = String(open)
  node.style.paddingLeft = 6 + depth * 15 + 'px'
  if (kind) node.prepend(icon(kind, kind === 'book' ? 'gold' : 'blue'))
  node.prepend(icon(open ? 'chevron-down' : 'chevron-right'))
  if (count) node.append(el('span', 'count', count))
  return node
}
function tree(reveal = false) {
  const list = $('#books'),
    top = list.scrollTop
  list.replaceChildren(branch('root', 'BOOKS', 0, null, books.length))
  if (expanded.has('root'))
    for (const b of books) {
      const row = branch(b.id, b.title, 1, 'book')
      row.title = b.title + ' · ' + (b.author || '佚名') + ' · ' + b.chapters.length + ' 个目录项'
      list.append(row)
      if (!expanded.has(b.id)) continue
      const multi = b.volumes.length > 1
      for (const v of b.volumes) {
        if (multi) {
          list.append(branch(v.id, v.label, 2, 'folder'))
          if (!expanded.has(v.id)) continue
        }
        for (const c of v.chapters) {
          const item = btn(
            c.title,
            null,
            () => openBook(b, c),
            'chapter' + (c === chapter ? ' current' : ''),
          )
          item.style.paddingLeft = (multi ? 65 : 50) + 'px'
          item.prepend(icon('symbol-numeric'))
          list.append(item)
        }
      }
    }
  for (const msg of errors) list.append(el('div', 'hint', msg))
  list.scrollTop = top
  if (reveal) $('#books .current')?.scrollIntoView({ block: 'nearest' })
  const outline = $('#outline')
  outline.replaceChildren(branch('@outline', '大纲', 0))
  if (chapter && expanded.has('@outline')) {
    const items = chapter.subheads
    outline.append(btn(chapter.title, null, () => (area.scrollTop = 0)))
    for (const i of items) outline.append(btn(chapter.lines[i], null, () => restore({ index: i })))
  }
}
function showPanel(name, toggle = false) {
  if (toggle && panel === name && !document.body.matches('.hideSide,.focus')) return toggleSide()
  if (panel === 'online' || name === 'online') onlineUI.visible(name === 'online')
  document.body.classList.remove('hideSide', 'focus')
  panel = name
  for (const s of $$('aside section')) s.hidden = s.id !== name
  for (const b of $$('[data-panel]')) b.classList.toggle('on', b.dataset.panel === name)
  $('#panelName').textContent = {
    tree: '资源管理器',
    search: '搜索',
    marks: '书签',
    history: '最近阅读',
    online: '在线书库',
  }[name]
  $('[data-act=collapse]').hidden = name !== 'tree'
  if (name === 'tree') tree(true)
  if (name === 'search') {
    $('#query').focus()
    $('#query').select()
    search()
  }
  if (name === 'marks') bookmarks()
  if (name === 'history') recent()
}
function toggleSide() {
  if (document.body.classList.contains('focus')) document.body.classList.remove('focus')
  else document.body.classList.toggle('hideSide')
}
function result(title, subtitle, fn) {
  const node = btn(title, null, fn, 'result')
  node.append(el('small', '', subtitle))
  node.title = title + '\n' + subtitle
  return node
}
function recent() {
  const list = $('#history')
  list.replaceChildren()
  const records = Object.entries(config.progress).sort((a, b) => b[1].time - a[1].time)
  for (const [id, p] of records) {
    const b = lookup(id),
      c = locate(b, p.chapter)
    if (c) list.append(result(b.title, label(c), () => openBook(b)))
  }
}
function bookmarks() {
  const list = $('#marks')
  list.replaceChildren()
  for (const m of config.marks) {
    const b = lookup(m.book),
      c = locate(b, m.chapter)
    if (!c) continue
    const row = el('div', 'row')
    row.append(
      result(b.title + ' · ' + c.title, c.lines[m.index] || label(c), () => openBook(b, c, m)),
      btn('删除书签', 'close', () => {
        config.marks.splice(config.marks.indexOf(m), 1)
        save()
        bookmarks()
        paintMarks()
      }),
    )
    list.append(row)
  }
  if (!list.childElementCount) list.append(el('div', 'hint', '暂无书签。按 Ctrl+D 标记当前段落。'))
}
function search() {
  const q = $('#query').value.trim().toLowerCase(),
    list = $('#results')
  list.replaceChildren()
  if (!q) return
  const summary = el('div', 'hint')
  list.append(summary)
  let n = 0
  for (const b of books)
    for (const c of b.chapters) {
      c.lines.forEach((line, index) => {
        const at = line.toLowerCase().indexOf(q)
        if (at < 0 || ++n > 150) return
        const node = result(b.title + ' · ' + c.title, line.slice(Math.max(0, at - 6), at + 50), () =>
          openBook(b, c, { index, offset: at }, q),
        )
        list.append(node)
      })
    }
  summary.textContent = n + ' 个匹配段落' + (n > 150 ? ' · 显示前 150 条' : '')
}
$('#query').oninput = () => {
  clearTimeout(pending)
  pending = setTimeout(search, 160)
}
$('#query').onkeydown = (e) => {
  if (e.key === 'Enter') {
    search()
    $('#results button')?.click()
  }
}
