'use strict'
const updateUI = (() => {
  const nav = $('#updateNav')
  let current, startup, status, progress, buttons
  const autoCheck = () => config.checkUpdates ?? current.installed

  function render(state) {
    current = state
    const { phase, installed, version, percent } = state
    const available = ['available', 'downloading', 'ready'].includes(phase)
    nav.classList.toggle('available', available)
    nav.ariaLabel = nav.title = available ? 'DevTrace ' + version + ' · 查看更新' : '检查更新'
    if (!modal.open || !modal.classList.contains('updates')) {
      if (phase === 'available') toast('发现新版本 DevTrace ' + version + '，点击左侧更新图标查看')
      if (phase === 'ready') toast('更新已下载，点击左侧更新图标安装')
      if (phase === 'error' && state.version) toast(state.message)
      return
    }
    const messages = {
      idle: '可从 GitHub 检查正式版本。',
      checking: '正在检查 GitHub Releases…',
      empty: 'GitHub 上暂未发布正式版本。',
      current: '无需更新。GitHub 最新正式版为 ' + version + '。',
      available: '发现新版本 ' + version + '。' +
        (installed ? '下载后可选择何时安装。' : '请前往 GitHub 发布页手动下载，当前程序不会被覆盖。'),
      downloading: '正在下载 ' + version + ' · ' + percent + '%',
      ready: '版本 ' + version + ' 已下载。安装将退出 DevTrace，未完成的书籍下载会中断。',
      installing: '正在校验安装包并启动安装向导…',
      error: state.message,
    }
    status.textContent = messages[phase]
    progress.hidden = phase !== 'downloading'
    progress.value = percent || 0
    if (buttons.dataset.phase === phase) return
    buttons.dataset.phase = phase
    buttons.replaceChildren(
      btn('GitHub 发布页', null, () => api.openReleases().catch((e) => toast(e.message))),
      btn(phase === 'downloading' ? '后台下载' : '关闭', null, () => modal.close()),
    )
    function primary(label, action) {
      buttons.append(btn(label, null, () => action().catch((e) => toast(e.message)), 'primary'))
    }
    if (phase === 'available' && installed) primary('下载更新', api.downloadUpdate)
    else if (phase === 'ready') primary('退出并安装', () => {
      remember()
      return api.installUpdate()
    })
    else if (!['checking', 'downloading', 'installing'].includes(phase))
      primary(phase === 'error' ? '重试' : '重新检查', api.checkUpdate)
  }

  const initial = api.updateStatus().then((state) => {
    current = state
    api.onUpdate(render)
    if (autoCheck()) startup = setTimeout(() => api.checkUpdate().catch(() => {}), 5000)
  })
  async function open() {
    await initial
    clearTimeout(startup)
    popup('软件更新', 'updates')
    const edition = current.installed ? '安装版' : '免安装版 / 开发版'
    status = el('div')
    status.setAttribute('role', 'status')
    progress = el('progress')
    progress.max = 100
    progress.ariaLabel = '下载更新'
    const row = el('label', '', '启动时自动检查更新')
    const checkbox = el('input')
    checkbox.type = 'checkbox'
    checkbox.checked = autoCheck()
    checkbox.onchange = () => {
      config.checkUpdates = checkbox.checked
      save()
    }
    row.append(checkbox)
    buttons = el('div', 'actions')
    content.append(el('div', 'version', 'DevTrace ' + current.current + ' · ' + edition),
      status, progress, row, buttons)
    render(current)
    if (['idle', 'empty', 'current', 'error'].includes(current.phase)) await api.checkUpdate()
  }
  return { open }
})()
