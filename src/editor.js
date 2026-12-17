'use strict'
let paragraphs = [],
  offsets = [],
  frame,
  lastTick = 0,
  remainder = 0,
  anchor,
  mapHeight = 0
function position() {
  if (!paragraphs.length) return { index: 0, offset: 0, top: true }
  const y = area.getBoundingClientRect().top
  let lo = 0,
    hi = paragraphs.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (paragraphs[mid].getBoundingClientRect().bottom <= y) lo = mid + 1
    else hi = mid
  }
  const box = paragraphs[lo].getBoundingClientRect()
  const ratio = Math.max(0, Math.min(1, (y - box.top) / box.height))
  return { index: lo, offset: Math.floor(ratio * chapter.lines[lo].length), top: area.scrollTop === 0 }
}
function restore(p) {
  area.scrollTop = 0
  if (!p || p.top || !paragraphs.length) return
  if (p.bottom) {
    area.scrollTop = area.scrollHeight
    return
  }
  const i = Math.min(p.index || 0, paragraphs.length - 1)
  const box = paragraphs[i].getBoundingClientRect()
  const delta = (box.height * (p.offset || 0)) / chapter.lines[i].length
  const rowHeight = parseFloat(getComputedStyle(paragraphs[i]).lineHeight)
  area.scrollTop = box.top - area.getBoundingClientRect().top + Math.round(delta / rowHeight) * rowHeight
}
function remember() {
  if (!chapter) return
  config.progress[book.id] = { ...position(), chapter: chapter.id, time: Date.now() }
  save()
}
function applySettings() {
  const body = document.body
  for (const [name, val] of Object.entries({
    font: config.size + 'px',
    leading: config.leading,
    width: config.width + 'px',
    family: '"' + config.family + '", "Microsoft YaHei", sans-serif',
    side: (config.side || 284) + 'px',
  }))
    body.style.setProperty('--' + name, val)
  body.classList.toggle('light', config.light)
  body.classList.toggle('noNum', !config.num)
  body.classList.toggle('comment', config.mode === 'comment')
  $('#map').hidden = !config.map
  $('#mode').textContent = modes[config.mode]
  api.theme(config.light)
}
function render(pos, query = '') {
  applySettings()
  article.replaceChildren()
  const title = el('h1', '', chapter.title)
  title.dataset.n = 1
  title.prepend(el('span', '', '#'))
  article.append(title)
  paragraphs = []
  offsets = []
  let count = 0
  const sub = new Set(chapter.subheads)
  chapter.lines.forEach((line, i) => {
    const p = el('p', sub.has(i) ? 'sub' : '')
    p.dataset.n = i + 2
    if (config.mode === 'comment') p.append(el('span', 'prefix', '// '))
    if (config.mode === 'log')
      p.append(el('span', 'prefix', '[' + String(i + 1).padStart(4, '0') + '] [INFO] '))
    if (query && i === pos?.index) {
      const at = pos.offset
      p.append(
        line.slice(0, at),
        el('mark', '', line.slice(at, at + query.length)),
        line.slice(at + query.length),
      )
      p.classList.add('hit')
    } else p.append(line)
    offsets.push(count)
    count += line.length
    paragraphs.push(p)
    article.append(p)
  })
  const path = $('#path')
  path.replaceChildren(icon('book', 'gold'), el('span', 'label', book.title))
  if (book.volumes.length > 1)
    path.append(icon('chevron-right'), el('span', 'label', chapter.volume.label))
  path.append(icon('chevron-right'), icon('symbol-numeric', 'blue'), el('span', 'label', chapter.title))
  path.title = book.title + ' / ' + label(chapter)
  $('#encoding').textContent = chapter.volume.encoding
  $('#statusTitle').replaceChildren(
    icon('repo'),
    el('span', 'label', book.title + (book.author ? ' · ' + book.author : '')),
  )
  $('#saved').replaceChildren(icon('check'), '自动保存')
  const index = book.chapters.indexOf(chapter)
  $('[data-act=prev]').disabled = index === 0
  $('[data-act=next]').disabled = index === book.chapters.length - 1
  const end = $('#end')
  end.replaceChildren()
  if (index) end.append(btn('← 上一章', null, () => step(-1)))
  if (index < book.chapters.length - 1)
    end.append(btn('下一章 · ' + book.chapters[index + 1].title + ' →', null, () => step(1)))
  else end.append(el('span', '', '全书完'))
  if (!paragraphs.length) article.append(el('div', 'hint', '本节暂无正文'))
  restore(pos)
  if (query) $('mark')?.scrollIntoView({ block: 'center' })
  drawMap()
  paintMarks()
  status()
  remember()
}
function step(dir, bottom = false) {
  if (!chapter) return
  const next = book.chapters[book.chapters.indexOf(chapter) + dir]
  if (next) openBook(book, next, bottom ? { bottom: true } : null)
  else {
    play(false)
    toast(dir > 0 ? '已到全书末尾' : '已到全书开头')
  }
}
function atEnd() {
  return area.scrollHeight - area.clientHeight - area.scrollTop < 1
}
function move(dir, page = true) {
  if (page && (dir > 0 ? atEnd() : !area.scrollTop)) step(dir, dir < 0)
  else
    area.scrollBy(
      0,
      dir *
        (page
          ? Math.max(40, area.clientHeight - config.size * config.leading)
          : config.size * config.leading),
    )
}
function paintMarks() {
  for (const p of $$('.marked')) p.classList.remove('marked')
  for (const m of config.marks)
    if (m.chapter === chapter?.id) paragraphs[m.index]?.classList.add('marked')
  status()
}
function toggleMark() {
  if (!chapter) return
  const p = position()
  const i = config.marks.findIndex((m) => m.chapter === chapter.id && m.index === p.index)
  if (i < 0) config.marks.unshift({ ...p, book: book.id, chapter: chapter.id })
  else config.marks.splice(i, 1)
  toast(i < 0 ? '已添加书签' : '已移除书签')
  save()
  paintMarks()
  bookmarks()
}
function status() {
  if (!chapter) return
  const p = position()
  anchor = p
  const read = atEnd() && area.scrollTop ? chapter.size : (offsets[p.index] || 0) + p.offset
  const pct = ((chapter.start + read) * 100) / Math.max(book.size, 1)
  $('#percent').textContent = '全书 ' + pct.toFixed(2) + '%'
  $('#line').textContent = 'Ln ' + (p.index + 2) + ' / ' + (paragraphs.length + 1)
  $('[data-act=mark]').classList.toggle(
    'lit',
    paragraphs[p.index]?.classList.contains('marked') || false,
  )
  const v = $('#viewport')
  const h = Math.max(15, (area.clientHeight / Math.max(area.scrollHeight, 1)) * mapHeight)
  v.style.height = h + 'px'
  v.style.top =
    ((mapHeight - h) * area.scrollTop) / Math.max(1, area.scrollHeight - area.clientHeight) + 'px'
}
function drawMap() {
  const canvas = $('canvas')
  if (!chapter || !canvas.clientWidth) return
  const w = (canvas.width = canvas.clientWidth * 2),
    h = (canvas.height = canvas.clientHeight * 2)
  const ctx = canvas.getContext('2d')
  const width = Math.max(1, (article.clientWidth - 96) / config.size)
  const rows = chapter.lines.reduce((n, line) => n + Math.ceil(line.length / width) + 0.45, 1)
  const dy = Math.min(7, h / rows)
  mapHeight = Math.ceil((dy * rows) / 2)
  ctx.fillStyle = '#569cd6'
  ctx.fillRect(3, 0, 49, 3)
  let y = dy
  for (const [i, line] of chapter.lines.entries()) {
    ctx.fillStyle = paragraphs[i].classList.contains('sub') ? '#dcb67a' : '#85898e'
    for (let j = 0; j < line.length; j += width) {
      const n = (w - 9) * Math.min(1, (line.length - j) / width)
      for (let x = 3; x < n; x += 5) {
        ctx.fillRect(
          x,
          y,
          2 + (line.charCodeAt(Math.floor(j + (x * width) / w)) % 3),
          Math.min(3, dy * 0.68),
        )
      }
      y += dy
    }
    y += dy * 0.45
  }
}
function seek(e) {
  const rect = $('#map').getBoundingClientRect()
  area.scrollTop =
    ((e.clientY - rect.top) / Math.max(mapHeight, 1)) * area.scrollHeight - area.clientHeight / 2
}
$('#map').onpointerdown = (e) => {
  $('#map').setPointerCapture(e.pointerId)
  seek(e)
}
$('#map').onpointermove = (e) => {
  if ($('#map').hasPointerCapture(e.pointerId)) seek(e)
}
area.onscroll = () => {
  status()
  clearTimeout(timer)
  timer = setTimeout(remember, 220)
}
window.addEventListener('beforeunload', remember)
let previousWidth = 0
new ResizeObserver(() => {
  if (chapter && anchor && previousWidth && previousWidth !== area.clientWidth) restore(anchor)
  previousWidth = area.clientWidth
  drawMap()
  status()
}).observe(area)
function tick(now) {
  if (!auto) return
  if (!modal.open && !document.hidden) {
    remainder += (Math.min(80, now - lastTick) * config.speed) / 1000
    if (remainder >= 1) {
      if (atEnd()) step(1)
      else area.scrollTop += Math.floor(remainder)
      remainder %= 1
    }
  }
  lastTick = now
  if (auto) frame = requestAnimationFrame(tick)
}
function play(enabled) {
  auto = enabled && !!chapter
  cancelAnimationFrame(frame)
  const b = $('[data-act=play]')
  b.replaceChildren(icon(auto ? 'debug-pause' : 'play'))
  b.classList.toggle('lit', auto)
  b.title = auto ? '暂停滚动 (F5)' : '自动滚动 (F5)'
  if (auto) {
    lastTick = performance.now()
    frame = requestAnimationFrame(tick)
  }
}
