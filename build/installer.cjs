const fs = require('node:fs')
const path = require('node:path')
const { build, Platform, Arch } = require('electron-builder')

// Reuse the matching NSIS plugins from older electron-builder caches when available.
if (process.env.LOCALAPPDATA && !process.env.ELECTRON_BUILDER_NSIS_RESOURCES_DIR) {
  const resources = path.join(process.env.LOCALAPPDATA, 'electron-builder', 'Cache', 'nsis', 'nsis-resources-3.4.1')
  if (fs.existsSync(path.join(resources, 'plugins', 'x86-unicode', 'nsis7z.dll')))
    process.env.ELECTRON_BUILDER_NSIS_RESOURCES_DIR = resources
}

build({ targets: Platform.WINDOWS.createTarget('nsis', Arch.x64), publish: 'never' }).catch((error) => {
  console.error(error)
  process.exitCode = 1
})
