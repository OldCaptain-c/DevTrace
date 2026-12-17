const fs = require('node:fs')
const path = require('node:path')
const runtime = path.dirname(require('electron'))
const dest = path.join(__dirname, 'release')
const appDir = path.join(dest, 'resources', 'app')
fs.cpSync(runtime, dest, {
  recursive: true,
  filter: (source) => !['default_app.asar', 'electron.exe'].includes(path.basename(source)),
})
fs.copyFileSync(path.join(runtime, 'electron.exe'), path.join(dest, 'DevTrace.exe'))
for (const file of [
  'package.json',
  'src',
  'node_modules/@vscode/codicons/dist',
  'node_modules/@vscode/codicons/LICENSE',
  'node_modules/@vscode/codicons/LICENSE-CODE',
]) {
  fs.cpSync(path.join(__dirname, file), path.join(appDir, file), { recursive: true })
}
console.log('Built release/DevTrace.exe')
