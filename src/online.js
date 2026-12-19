'use strict'
const onlineUI = (() => {
  const defaults = [
    { kind: 'txt80', name: '八零电子书', url: 'https://www.txt80.cc/all/', enabled: true },
    { kind: 'gutenberg', name: '古腾堡计划', url: 'https://gutendex.com/books/', enabled: true },
  ]
  const kinds = { txt80: '八零全站搜索', gutenberg: 'Gutendex API', json: 'JSON 目录' }
  const keyword = $('#keyword'),
    field = $('#field'),
    hits = $('#hits'),
    report = $('#report')
  config.sources ??= defaults
  config.queries ??= []
  config.downloads ??= []
  let rows = [],
    activePage = 'browse',
    current = null,
    started = false
  const jobs = [...config.downloads]
  const textKey = (t) =>
    t
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s《》]/g, '')
  const matchBook = (item) =>
    lookup(item.bookId || config.downloads.find((d) => d.title === item.title)?.bookId) ||
    books.find((b) => textKey(b.title) === textKey(item.title))
  function read(item) {
    const local = matchBook(item)
    if (!local) return toast('文件已移走，请刷新书库')
    showPanel('tree')
    openBook(local)
  }
  function visible(on) {
    document.body.classList.toggle('withOnline', on)
    $('#catalog').hidden = $('#onlineTab').hidden = !on
    $('#editor').inert = $('#crumb').inert = on
    if (on) {
      play(false)
      switchPage('browse')
    } else {
      $('#queueNav').classList.remove('lit')
      area.focus({ preventScroll: true })
    }
  }
  function open(name) {
    if (panel !== 'online' || document.body.matches('.hideSide,.focus')) showPanel('online')
    switchPage(name)
  }
  function switchPage(name) {
    activePage = name
    for (const [tab, view] of Object.entries({
      browse: 'discovery',
      tasks: 'jobs',
      sources: 'providers',
    })) {
      $('#' + tab).classList.toggle('selected', tab === name)
      $('#' + view).hidden = tab !== name
    }
    $('#queueNav').classList.toggle('lit', name === 'tasks')
    refresh()
    if (name === 'browse') keyword.focus()
  }
  function refresh() {
    sourceList()
    history()
    results()
    showJobs()
    if (activePage === 'sources') manage()
  }
  function history() {
    const list = $('#queries')
    list.replaceChildren()
    for (const h of config.queries) {
      const button = btn(h.query, null, () => {
        switchPage('browse')
        field.value = h.field
        keyword.value = h.query
        searchOnline()
      })
      button.prepend(icon('history'))
      list.append(button)
    }
    if (!config.queries.length) list.append(el('div', 'hint', '暂无搜索记录'))
  }
  function sourceList() {
    const list = $('#sourceList')
    list.replaceChildren()
    for (const s of config.sources) {
      const label = el('label'),
        check = el('input')
      check.type = 'checkbox'
      check.checked = s.enabled
      check.onchange = () => {
        s.enabled = check.checked
        changed()
      }
      const info = el('div', 'label')
      info.append(el('span', '', s.name), el('small', '', kinds[s.kind]))
      label.append(check, info)
      list.append(label)
    }
    if (!config.sources.length) list.append(el('div', 'hint', '请添加书源'))
    $('#scope').textContent = config.sources.some((s) => s.enabled && s.kind === 'txt80')
      ? '八零支持按书名或作者全站搜索，留空浏览目录。也可粘贴书籍详情页网址。'
      : '搜索已勾选的书源，下载仅限你有权获取的 TXT。'
  }
  function changed() {
    cancelSearch()
    current = null
    rows = []
    started = false
    save()
    refresh()
  }
  function cancelSearch() {
    if (!current?.busy) return
    for (const id of current.ids) api.cancel(id)
    current.busy = false
    current.stopped = true
    current.messages.push('已停止搜索')
    current.pending = []
    results()
  }
  async function searchOnline(next = false) {
    if (current?.busy) return cancelSearch()
    if (!next) {
      const query = keyword.value.trim()
      current = {
        query,
        field: field.value,
        number: 0,
        pending: config.sources.filter((s) => s.enabled),
        messages: [],
        ids: [],
      }
      if (/^https?:\/\//i.test(query))
        current.pending = current.pending.filter((s) => s.kind === 'txt80')
      rows = []
      started = true
      if (!current.pending.length) {
        current.messages.push(
          /^https?:/i.test(query) ? '请勾选八零电子书，再粘贴详情页链接' : '请先在左侧勾选书源',
        )
        return results()
      }
      if (query) {
        config.queries = [
          { query, field: field.value },
          ...config.queries.filter((h) => h.query !== query),
        ].slice(0, 10)
        history()
        save()
      }
    }
    const state = current
    state.busy = true
    state.number++
    state.messages = []
    state.failures = 0
    state.ids = []
    const batch = state.pending
    state.pending = []
    results()
    await Promise.all(
      batch.map(async (s) => {
        const id = crypto.randomUUID()
        state.ids.push(id)
        try {
          const data = await api.searchBooks(id, s, {
            query: state.query,
            field: state.field,
            number: state.number,
          })
          if (state !== current || !state.busy) return
          if (data.more) state.pending.push(s)
          for (const item of data.items) {
            const key = textKey(item.title) + '|' + textKey(item.author)
            const existing = rows.find((row) => row.key === key)
            if (existing) {
              if (!existing.variants.some((v) => v.source === s.name))
                existing.variants.push({ ...item, source: s.name })
            } else rows.push({ key, variants: [{ ...item, source: s.name }] })
          }
          state.messages.push(s.name + ' ' + data.items.length + ' 条')
        } catch (e) {
          if (state === current && state.busy) {
            state.failures++
            state.messages.push(s.name + '：' + e.message)
          }
        }
        if (state === current) results()
      }),
    )
    if (state === current) {
      state.busy = false
      results()
    }
  }
  function results() {
    const busy = !!current?.busy
    $('#goSearch').textContent = busy ? '停止' : keyword.value.trim() ? '搜索' : '浏览目录'
    $('#moreBooks').hidden = busy || !current?.pending.length
    report.textContent = started
      ? [
          (busy ? '正在检索…' : '已去重 ' + rows.length + ' 本') +
            (current.number ? '  ·  第 ' + current.number + ' 页' : ''),
          ...current.messages,
        ].join('　')
      : ''
    hits.replaceChildren()
    if (!started) {
      const intro = el('div', 'discoveryIntro')
      intro.append(
        icon('library'),
        el('h2', '', '查找在线书籍'),
        el('div', '', '按书名或作者搜索，也可以留空浏览目录。'),
      )
      const samples = el('div', 'toolrow')
      for (const title of ['红楼梦', 'Pride and Prejudice'])
        samples.append(
          btn(title, null, () => {
            keyword.value = title
            field.value = 'title'
            searchOnline()
          }),
        )
      intro.append(samples)
      hits.append(intro)
      return
    }
    if (!rows.length && !busy && current.number && !current.stopped) {
      const hint = current.failures
        ? '有书源请求失败，搜索结果不完整。请查看上方提示，或在书源管理中检测后重试。'
        : '没有匹配的书籍。请尝试更短的关键词或切换到作者搜索。'
      hits.append(el('div', 'hint', hint))
    }
    for (const row of rows) {
      const item = row.variants[0]
      const line = el('div', 'catalogLine')
      const info = btn(item.title, null, () => details(row), 'bookInfo')
      info.append(
        el(
          'small',
          'label',
          [item.author || '佚名', row.variants.map((v) => v.source).join(' / '), item.size]
            .filter(Boolean)
            .join('  ·  '),
        ),
      )
      const local = matchBook(item)
      const running = jobs.find((j) => j.key === row.key && ['排队中', '下载中'].includes(j.state))
      const action = local
        ? btn('已入库 · 阅读', null, () => read(item), 'lit')
        : running
          ? btn(running.state, null, () => switchPage('tasks'))
          : btn('下载', null, () => enqueue(row, item), 'downloadBtn')
      action.prepend(icon(local ? 'book' : running ? 'clock' : 'cloud-download'))
      line.append(
        icon('book', 'gold'),
        info,
        btn('详情', null, () => details(row), 'detailsBtn'),
        action,
      )
      hits.append(line)
    }
  }
  async function details(row, index = 0) {
    const item = row.variants[index]
    popup(item.title, 'detail')
    if (row.variants.length > 1) {
      const select = choice(
        '下载来源',
        Object.fromEntries(row.variants.map((v, i) => [i, v.source])),
        String(index),
      )
      select.onchange = () => details(row, Number(select.value))
    }
    const info = el('div', 'metadata', item.source)
    const summary = el('div', 'summary', '正在获取简介…')
    content.append(info, summary)
    const local = matchBook(item)
    actions(
      () => {
        modal.close()
        if (local) read(item)
        else enqueue(row, item)
      },
      local ? '阅读' : '下载 TXT',
    )
    try {
      const data = await api.bookDetails(item.token)
      info.textContent = [data.author, item.source, data.size].filter(Boolean).join(' · ')
      summary.textContent = data.summary || '暂无简介'
    } catch (e) {
      summary.textContent = e.message
    }
  }
  function enqueue(row, item) {
    if (jobs.some((j) => j.key === row.key && ['排队中', '下载中'].includes(j.state)))
      return toast('已在下载队列')
    jobs.unshift({ ...item, key: row.key, id: crypto.randomUUID(), state: '排队中' })
    toast('已加入下载队列 · ' + item.title)
    runNext()
  }
  function size(n) {
    return n >= 1048576 ? (n / 1048576).toFixed(2) + ' MB' : Math.ceil(n / 1024) + ' KB'
  }
  function paintProgress(j) {
    const node = document.getElementById(j.id)
    if (!node) return
    const label = node.querySelector('small')
    const bar = node.querySelector('progress')
    if (j.state !== '下载中') return
    label.textContent =
      '下载中 · ' +
      (j.mirror
        ? '线路 ' + j.mirror + ' · ' + size(j.received) + (j.total ? ' / ' + size(j.total) : '')
        : '正在获取下载地址…')
    if (j.total) bar.value = j.received / j.total
    else bar.removeAttribute('value')
  }
  api.onProgress((info) => {
    const j = jobs.find((j) => j.id === info.id)
    if (j) {
      Object.assign(j, info)
      paintProgress(j)
    }
  })
  let working = false
  async function runNext() {
    results()
    showJobs()
    if (working) return
    const j = jobs.findLast((j) => j.state === '排队中')
    if (!j) return
    working = true
    j.state = '下载中'
    results()
    showJobs()
    try {
      const done = await api.download(j.id, j.token)
      Object.assign(j, done, { state: '已完成' })
      config.downloads = jobs
        .filter((t) => t.state === '已完成')
        .slice(0, 100)
        .map(({ title, source, bookId, bytes, encoding, state }) => ({
          title,
          source,
          bookId,
          bytes,
          encoding,
          state,
        }))
      save()
      await load()
      toast('已入库 · ' + j.title)
    } catch (e) {
      j.state = j.cancel ? '已取消' : '下载失败'
      j.error = j.cancel ? '' : e.message
      if (!j.cancel) toast(j.title + '：' + e.message)
    } finally {
      working = false
      runNext()
    }
  }
  function showJobs() {
    const list = $('#jobs')
    const count = jobs.filter((j) => ['下载中', '排队中'].includes(j.state)).length
    $('#taskCount').textContent = count || ''
    $('#queueNav').classList.toggle('busy', count > 0)
    list.replaceChildren()
    const tools = el('div', 'toolrow')
    tools.append(
      el('span', 'label', '保存至 books\\Downloads'),
      el('div', 'push'),
      btn('打开书库', 'folder-opened', () => api.folder()),
    )
    list.append(tools)
    if (!jobs.length)
      list.append(el('div', 'hint', '暂无下载任务。在线搜书后点击“下载”，完成后即可离线阅读。'))
    for (const j of jobs) {
      const line = el('div', 'catalogLine'),
        info = el('div', 'jobInfo')
      const active = j.state === '下载中',
        queued = j.state === '排队中',
        done = j.state === '已完成'
      line.id = j.id
      const status = done
        ? [j.state, size(j.bytes), j.encoding, j.source].join(' · ')
        : [j.state, j.error].filter(Boolean).join(' · ')
      info.append(el('div', 'label', j.title), el('small', '', status))
      if (active) info.append(el('progress'))
      line.append(
        icon(
          done ? 'pass' : active ? 'cloud-download' : queued ? 'clock' : 'error',
          done ? 'success' : 'blue',
        ),
        info,
      )
      if (active || queued)
        line.append(
          btn('取消', null, () => {
            if (active) {
              j.cancel = true
              api.cancel(j.id)
            } else {
              j.state = '已取消'
              showJobs()
              results()
            }
          }),
        )
      else if (done) {
        const go = btn(matchBook(j) ? '阅读' : '文件已移走', null, () => read(j), 'lit')
        go.disabled = !matchBook(j)
        line.append(go)
      } else
        line.append(
          btn('重试', null, () => {
            if (matchBook(j)) return read(j)
            if (jobs.some((other) => other.key === j.key && ['下载中', '排队中'].includes(other.state)))
              return toast('已在下载队列')
            Object.assign(j, {
              id: crypto.randomUUID(),
              state: '排队中',
              cancel: false,
              error: '',
              mirror: 0,
            })
            runNext()
          }),
        )
      list.append(line)
      paintProgress(j)
    }
  }
  function sourceForm(index = -1) {
    const original = config.sources[index]
    popup(original ? '编辑书源' : '添加书源')
    const kind = choice('适配器', kinds, original?.kind || 'json')
    const name = el('input'),
      url = el('input'),
      why = el('div', 'helper')
    name.maxLength = 40
    name.placeholder = '书源名称'
    name.value = original?.name || ''
    url.type = 'url'
    url.placeholder = 'https://example.org/books.json'
    function adapt() {
      const builtin = defaults.find((s) => s.kind === kind.value)
      url.disabled = !!builtin
      url.value = builtin?.url || (original?.kind === 'json' ? original.url : '')
      name.value = original?.kind === kind.value ? original.name : builtin?.name || ''
      why.textContent = builtin
        ? '内置适配器使用固定站点。'
        : '填写公开 HTTPS JSON 目录地址。每项包含 title、author 和同域名的 TXT 地址 url，详见 README。'
    }
    kind.onchange = adapt
    adapt()
    name.ariaLabel = '书源名称'
    url.ariaLabel = '目录地址'
    content.append(name, url, why)
    const err = el('div', 'sourceError')
    content.append(err)
    actions(async () => {
      const data = {
        kind: kind.value,
        name: name.value,
        url: url.value,
        enabled: original?.enabled ?? true,
      }
      const rows = [...config.sources]
      rows[index < 0 ? rows.length : index] = data
      try {
        config.sources = await api.validateSources(rows)
        modal.close()
        changed()
        switchPage('sources')
      } catch (e) {
        err.textContent = e.message
      }
    }, '保存')
  }
  async function importJSON(file) {
    if (!file) return
    try {
      if (file.size > 65536) throw Error('配置文件不能超过 64 KB')
      const entries = await api.validateSources(JSON.parse((await file.text()).replace(/^\uFEFF/, '')))
      const merged = new Map(config.sources.map((s) => [s.url, s]))
      for (const item of entries)
        if (!merged.has(item.url)) merged.set(item.url, { ...item, enabled: false })
      const valid = await api.validateSources([...merged.values()])
      const added = valid.length - config.sources.length
      config.sources = valid
      changed()
      toast('新增 ' + added + ' 个书源，审核地址后请手动启用')
    } catch (e) {
      toast('导入失败：' + e.message)
    }
  }
  function manage() {
    const list = $('#providers'),
      tools = el('div', 'toolrow')
    const input = el('input')
    input.type = 'file'
    input.accept = '.json'
    input.hidden = true
    input.onchange = () => importJSON(input.files[0])
    tools.append(
      btn('添加书源', null, () => sourceForm(), 'primary'),
      btn('导入 JSON', null, () => input.click()),
      btn('导出 JSON', null, async () => {
        try {
          if (await api.exportSources(config.sources)) toast('书源已导出')
        } catch (e) {
          toast(e.message)
        }
      }),
      input,
    )
    list.replaceChildren(tools)
    for (const [i, s] of config.sources.entries()) {
      const line = el('div', 'catalogLine')
      const check = el('input')
      check.type = 'checkbox'
      check.checked = s.enabled
      check.ariaLabel = '启用 ' + s.name
      check.onchange = () => {
        s.enabled = check.checked
        changed()
      }
      const info = el('div', 'jobInfo')
      info.append(el('div', 'label', s.name), el('small', '', kinds[s.kind] + ' · ' + s.url))
      const probe = btn('检测', null, async () => {
        probe.disabled = true
        probe.textContent = '检测中…'
        try {
          const data = await api.searchBooks(crypto.randomUUID(), s, { probe: true, fresh: true })
          probe.textContent = '可用'
          probe.classList.add('success')
          toast(s.name + '：可访问，首屏 ' + data.count + ' 条')
        } catch (e) {
          probe.textContent = '失败'
          toast(e.message)
        } finally {
          probe.disabled = false
        }
      })
      line.append(
        check,
        info,
        probe,
        btn('编辑 ' + s.name, 'edit', () => sourceForm(i)),
        btn('删除 ' + s.name, 'trash', () => {
          popup('删除书源？')
          content.append(el('div', 'helper', '移除「' + s.name + '」不会删除已下载的文件。'))
          actions(() => {
            config.sources.splice(i, 1)
            modal.close()
            changed()
          }, '删除')
        }),
      )
      list.append(line)
    }
    list.append(
      el('div', 'helper', '导入时按地址去重，新增书源默认停用。请只使用可信目录并下载有权获取的作品。'),
    )
  }
  for (const id of ['browse', 'tasks', 'sources']) $('#' + id).onclick = () => switchPage(id)
  $('#onlineForm').onsubmit = (e) => {
    e.preventDefault()
    searchOnline()
  }
  keyword.oninput = () => {
    if (!current?.busy) $('#goSearch').textContent = keyword.value.trim() ? '搜索' : '浏览目录'
  }
  $('#moreBooks').onclick = () => searchOnline(true)
  $('#exitOnline').onclick = () => showPanel('tree')
  $('#manageSources').onclick = () => switchPage('sources')
  $('#newSource').onclick = () => sourceForm()
  $('#queueNav').onclick = () => open('tasks')
  $('#site').onclick = () => api.sourceWebsite().catch((e) => toast(e.message))
  $('#clearQueries').onclick = () => {
    config.queries = []
    save()
    history()
  }
  return { open, visible, refresh }
})()
