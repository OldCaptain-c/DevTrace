const { app, BrowserWindow, ipcMain, shell } = require('electron')
const path = require('node:path')
const { scan } = require('./library.cjs')
const root = app.isPackaged
  ? path.resolve(path.dirname(process.execPath), '../..')
  : path.resolve(__dirname, '../..')

if (!app.requestSingleInstanceLock()) app.quit()
else
  app.whenReady().then(() => {
    const win = new BrowserWindow({
      title: 'DevTrace',
      width: 1360,
      height: 880,
      minWidth: 740,
      minHeight: 470,
      backgroundColor: '#1f1f1f',
      show: false,
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#181818', symbolColor: '#cccccc', height: 36 },
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    win.removeMenu()
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    win.once('ready-to-show', () => win.show())
    app.on('second-instance', () => {
      win.restore()
      win.focus()
    })
    ipcMain.handle('scan', (_, options) => scan(root, options))
    ipcMain.handle('folder', () => shell.openPath(root))
    ipcMain.on('minimize', () => win.minimize())
    ipcMain.on('fullscreen', () => win.setFullScreen(!win.isFullScreen()))
    ipcMain.on('theme', (_, light) =>
      win.setTitleBarOverlay(
        light
          ? { color: '#f3f3f3', symbolColor: '#333333' }
          : { color: '#181818', symbolColor: '#cccccc' },
      ),
    )
    let oldBounds
    ipcMain.on('compact', (_, enabled) => {
      if (enabled && !oldBounds) {
        oldBounds = { bounds: win.getNormalBounds(), maximized: win.isMaximized() }
        win.setFullScreen(false)
        win.unmaximize()
        win.setMinimumSize(410, 180)
        win.setSize(720, 260)
        win.setAlwaysOnTop(true)
      } else if (!enabled && oldBounds) {
        win.setAlwaysOnTop(false)
        win.setMinimumSize(740, 470)
        win.setBounds(oldBounds.bounds)
        if (oldBounds.maximized) win.maximize()
        oldBounds = null
      }
    })
    win.loadFile(path.join(__dirname, 'index.html'))
  })
app.on('window-all-closed', () => app.quit())
