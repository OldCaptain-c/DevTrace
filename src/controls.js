'use strict'
const content = $('#dialogContent')
function popup(title, cls = '') {
  modal.className = cls
  content.replaceChildren()
  if (title) content.append(el('h2', '', title))
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
modal.onclick = (e) => {
  if (e.target === modal) modal.close()
}
function actions(fn, label = '完成') {
  const row = el('div', 'actions')
  row.append(
    btn('取消', null, () => modal.close()),
    btn(label, null, fn, 'primary'),
  )
  content.append(row)
}
function quick() {
  popup('', 'quick')
  const input = el('input'),
    list = el('div', 'list')
  input.placeholder = '输入书名、卷名或章节名…'
  input.ariaLabel = '快速打开'
  content.append(input, list)
  let active = 0
  function update() {
    list.replaceChildren()
    active = 0
    const match = (text) => text.toLowerCase().includes(input.value.trim().toLowerCase())
    function item(text, desc, fn) {
      const b = btn(text, null, () => {
        modal.close()
        if (panel === 'online') showPanel('tree')
        fn()
      })
      b.prepend(icon('symbol-numeric', 'blue'))
      b.append(el('span', 'suffix label', desc))
      list.append(b)
    }
    for (const b of books) if (match(b.title)) item(b.title, '打开书籍', () => openBook(b))
    for (const b of books)
      for (const c of b.chapters) {
        if (match(b.title + ' ' + label(c)))
          item(c.title, b.title + (b.volumes.length > 1 ? ' · ' + c.volume.label : ''), () =>
            openBook(b, c),
          )
      }
    list.firstChild?.classList.add('active')
    if (!list.childElementCount) list.append(el('div', 'hint', '没有匹配的章节'))
    list.scrollTop = 0
  }
  input.oninput = update
  input.onkeydown = (e) => {
    if (e.isComposing) return
    const opts = list.querySelectorAll('button')
    if (!opts.length) return
    if (e.key === 'Enter') opts[active].click()
    if (!['ArrowDown', 'ArrowUp'].includes(e.key)) return
    e.preventDefault()
    opts[active].classList.remove('active')
    active = (active + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length
    opts[active].classList.add('active')
    opts[active].scrollIntoView({ block: 'nearest' })
  }
  update()
  input.focus()
}
function choice(label, opts, value) {
  const row = el('label', '', label),
    select = el('select')
  for (const [id, text] of Object.entries(opts)) select.add(new Option(text, id))
  select.value = value
  row.append(select)
  content.append(row)
  return select
}
function settings() {
  popup('阅读设置')
  const fields = {}
  fields.mode = choice('显示模式', modes, config.mode)
  fields.family = choice(
    '正文字体',
    { 'Microsoft YaHei': '微软雅黑', SimSun: '宋体', KaiTi: '楷体', Consolas: 'Consolas' },
    config.family,
  )
  for (const [key, name, min, max, step] of [
    ['size', '字号', 13, 32, 1],
    ['leading', '行距', 1.3, 2.6, 0.05],
    ['width', '栏宽', 640, 1800, 20],
    ['speed', '自动滚动 (px/s)', 8, 100, 2],
  ]) {
    const row = el('label'),
      caption = el('span'),
      input = el('input')
    Object.assign(input, { type: 'range', min, max, step, value: config[key] })
    input.oninput = () => (caption.textContent = name + '  ' + input.value)
    input.oninput()
    row.append(caption, input)
    content.append(row)
    fields[key] = input
  }
  for (const [key, name] of [
    ['light', '浅色主题'],
    ['num', '显示行号'],
    ['map', '显示缩略图（宽窗口）'],
    ['clean', '隐藏已识别的网站声明'],
  ]) {
    const row = el('label', '', name),
      input = el('input')
    input.type = 'checkbox'
    input.checked = config[key]
    row.append(input)
    content.append(row)
    fields[key] = input
  }
  actions(() => {
    const p = position(),
      wasClean = config.clean
    for (const [key, node] of Object.entries(fields))
      config[key] =
        node.type === 'checkbox' ? node.checked : node.type === 'range' ? Number(node.value) : node.value
    modal.close()
    save()
    if (chapter) render(p)
    else applySettings()
    if (wasClean !== config.clean) load(true)
  }, '应用')
}
function encoding() {
  if (!chapter) return
  popup('以编码重新打开')
  const id = chapter.volume.id
  content.append(el('div', 'hint', id))
  const options = { '': '自动检测' }
  for (const name of ['UTF-8', 'GBK', 'GB18030', 'Big5', 'UTF-16LE', 'UTF-16BE']) options[name] = name
  const select = choice('仅此文件', options, config.encodings[id] || '')
  actions(() => {
    config.encodings[id] = select.value
    save()
    modal.close()
    load()
  })
}
function jump() {
  if (!chapter) return
  popup('跳转到全书进度 (%)')
  const input = el('input')
  Object.assign(input, {
    type: 'number',
    min: 0,
    max: 100,
    step: 'any',
    required: true,
    value: parseFloat($('#percent').textContent.slice(3)),
  })
  content.append(input)
  function go() {
    if (!input.reportValidity()) return
    const target = (Number(input.value) * book.size) / 100
    const c = book.chapters.find((c) => c.start + c.size > target) || book.chapters.at(-1)
    let offset = target - c.start,
      index = 0
    while (index < c.lines.length - 1 && offset >= c.lines[index].length)
      offset -= c.lines[index++].length
    modal.close()
    openBook(book, c, { index, offset, bottom: target === book.size, top: target === 0 })
  }
  actions(go, '跳转')
  input.select()
  input.onkeydown = (e) => {
    if (e.key === 'Enter') go()
  }
}
const shortcuts = [
  ['在线搜书 / 下载管理', 'Ctrl+Shift+F / Ctrl+J'],
  ['快速打开', 'Ctrl+P'],
  ['全文搜索', 'Ctrl+F'],
  ['跳转进度', 'Ctrl+G'],
  ['添加 / 取消书签', 'Ctrl+D'],
  ['显示 / 隐藏侧栏', 'Ctrl+B'],
  ['刷新书库', 'Ctrl+R'],
  ['阅读设置', 'Ctrl+,'],
  ['放大 / 缩小', 'Ctrl+滚轮'],
  ['下一页 / 上一页', 'Space / Shift+Space'],
  ['上一章 / 下一章', '← / →'],
  ['自动滚动 / 暂停', 'F5'],
  ['切换显示模式', 'F6'],
  ['专注阅读', 'F8'],
  ['置顶小窗', 'F9'],
  ['全屏', 'F11'],
  ['最小化窗口', 'Esc'],
]
function help() {
  popup('键盘快捷键')
  for (const [text, key] of shortcuts) {
    const row = el('label', '', text)
    row.append(el('kbd', '', key))
    content.append(row)
  }
  content.append(btn('关闭', null, () => modal.close(), 'primary'))
}
function more() {
  popup('', 'menu')
  const list = el('div', 'list')
  for (const [key, text, shortcut] of [
    ['quick', '快速打开', 'Ctrl+P'],
    ['find', '全文搜索', 'Ctrl+F'],
    ['jump', '跳转阅读进度', 'Ctrl+G'],
    ['mode', '切换显示模式', 'F6'],
    ['focus', '专注阅读', 'F8'],
    ['compact', '置顶小窗', 'F9'],
    ['full', '切换全屏', 'F11'],
    ['encoding', '以编码重新打开', ''],
    ['help', '键盘快捷键', ''],
    ['updates', '检查更新', ''],
  ]) {
    const item = btn(text, null, () => {
      modal.close()
      commands[key]()
    })
    item.append(el('span', 'suffix', shortcut))
    list.append(item)
  }
  content.append(list)
}
function zoom(amount) {
  const p = position()
  config.size = Math.max(13, Math.min(32, config.size + amount))
  applySettings()
  restore(p)
  save()
  drawMap()
  toast('字号 ' + config.size)
}
const commands = {
  updates: () => updateUI.open(),
  quick,
  settings,
  encoding,
  jump,
  help,
  more,
  mark: toggleMark,
  side: toggleSide,
  play: () => play(!auto),
  prev: () => step(-1),
  next: () => step(1),
  tree: () => showPanel('tree'),
  find: () => showPanel('search'),
  refresh: () => load(true),
  folder: async () => {
    const msg = await api.folder()
    if (msg) toast(msg)
  },
  collapse: () => {
    expanded = new Set(['root'])
    tree()
  },
  focus: () => document.body.classList.toggle('focus'),
  full: () => api.fullscreen(),
  compact: () => {
    if (panel === 'online') showPanel('tree')
    compact = !compact
    document.body.classList.toggle('compact', compact)
    api.compact(compact)
    $('[data-act=compact]').replaceChildren(icon(compact ? 'screen-normal' : 'window'))
    area.focus()
  },
  mode: () => {
    const keys = Object.keys(modes)
    config.mode = keys[(keys.indexOf(config.mode) + 1) % keys.length]
    if (chapter) render(position())
    toast(modes[config.mode])
  },
}
for (const b of $$('[data-icon]')) {
  b.append(icon(b.dataset.icon))
  b.ariaLabel = b.title
}
for (const b of $$('[data-act]')) b.onclick = () => commands[b.dataset.act]()
for (const b of $$('[data-panel]')) b.onclick = () => showPanel(b.dataset.panel, true)
const grip = $('#grip')
grip.onpointerdown = (e) => {
  grip.setPointerCapture(e.pointerId)
  grip.classList.add('drag')
}
grip.onpointermove = (e) => {
  if (!grip.hasPointerCapture(e.pointerId)) return
  config.side = Math.min(innerWidth * 0.4, Math.max(195, e.clientX - side.offsetLeft))
  document.body.style.setProperty('--side', config.side + 'px')
}
grip.onlostpointercapture = () => {
  grip.classList.remove('drag')
  save()
}
area.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey) {
      e.preventDefault()
      zoom(e.deltaY > 0 ? -1 : 1)
    }
  },
  { passive: false },
)
window.addEventListener('keydown', (e) => {
  if (modal.open || e.isComposing || e.altKey) return
  const control = e.ctrlKey || e.metaKey
  const text = e.target.matches('input,select,textarea')
  const key = e.key.toLowerCase()
  if (control && !compact && ((e.shiftKey && key === 'f') || key === 'j')) {
    e.preventDefault()
    onlineUI.open(key === 'j' ? 'tasks' : 'browse')
    return
  }
  if (panel === 'online' && !control && key !== 'f11') {
    if (key === 'escape') showPanel('tree')
    return
  }
  if (text && key === 'escape') {
    e.preventDefault()
    area.focus()
    return
  }
  if (text && !control) return
  const action = control
    ? {
        p: 'quick',
        b: 'side',
        f: 'find',
        d: 'mark',
        g: 'jump',
        r: 'refresh',
        ',': 'settings',
        e: 'tree',
      }[key]
    : {
        f5: 'play',
        f6: 'mode',
        f8: 'focus',
        f9: 'compact',
        f11: 'full',
        arrowleft: 'prev',
        arrowright: 'next',
      }[key]
  if (action) {
    e.preventDefault()
    commands[action]()
    return
  }
  if (text) return
  if (control) {
    if (['+', '=', '-'].includes(key)) {
      e.preventDefault()
      zoom(key === '-' ? -1 : 1)
    }
    return
  }
  if (key === 'escape') {
    play(false)
    api.minimize()
    return
  }
  if (!chapter) return
  if ([' ', 'pagedown', 'pageup', 'arrowup', 'arrowdown', 'home', 'end'].includes(key)) {
    e.preventDefault()
    if (key === 'home' || key === 'end') area.scrollTop = key === 'home' ? 0 : area.scrollHeight
    else
      move(
        key === 'pageup' || key === 'arrowup' || (key === ' ' && e.shiftKey) ? -1 : 1,
        !key.startsWith('arrow'),
      )
  }
})
applySettings()
showPanel('tree')
load()
