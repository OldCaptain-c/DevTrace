const fs = require('node:fs')
const path = require('node:path')
const runtime = path.dirname(require('electron'))
const dest = path.join(__dirname, 'release')
const appDir = path.join(dest, 'resources', 'app')
// Reuse an identical runtime so an open reader can finish its session.
const exe = path.join(dest, 'DevTrace.exe')
if (
  !fs.existsSync(exe) ||
  !fs.existsSync(path.join(dest, 'version')) ||
  fs.readFileSync(path.join(dest, 'version'), 'utf8') !==
    fs.readFileSync(path.join(runtime, 'version'), 'utf8')
) {
  fs.cpSync(runtime, dest, {
    recursive: true,
    filter: (source) => !['default_app.asar', 'electron.exe'].includes(path.basename(source)),
  })
  fs.copyFileSync(path.join(runtime, 'electron.exe'), exe)
}
const production = Object.entries(require('./package-lock.json').packages)
  .filter(([name, pkg]) => name && !pkg.dev)
  .map(([name]) => name)
for (const file of [...production, 'package.json', 'src']) {
  fs.cpSync(path.join(__dirname, file), path.join(appDir, file), { recursive: true })
}
console.log('Built release/DevTrace.exe')
