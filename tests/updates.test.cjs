const { test } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const { createUpdates, latestRelease, installerInfo } = require('../src/updates.cjs')

const base = 'https://github.com/OldCaptain-c/DevTrace/releases'
const fixture = fs.readFileSync(__filename)
const file = {
  sha512: createHash('sha512').update(fixture).digest('base64'),
  size: fixture.length,
  url: 'DevTrace-Setup-2.10.0-x64.exe',
}
const manifest = (asset) => ({
  isUpdateAvailable: true,
  updateInfo: { version: '2.10.0', files: [asset] },
})

test('GitHub stable release redirects are limited to this repository', async (t) => {
  let location = base
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(url, base + '/latest')
    assert.equal(options.redirect, 'manual')
    assert.equal(options.method, 'HEAD')
    return Response.redirect(location)
  })
  assert.equal(await latestRelease(), null)
  for (const tag of ['v2.10.0', '2.10.0']) {
    location = base + '/tag/' + tag
    assert.equal(await latestRelease(), tag)
  }
  for (location of [base + '/tag/v2.2.0-beta', base + '/tag/v02.1.0', 'https://example.org/tag/v9.0.0'])
    await assert.rejects(latestRelease)
})

test('empty, older, equal, newer and offline results; portable cannot install', async () => {
  let tag
  const updates = createUpdates('2.9.0', null, () => {}, async () => {
    if (tag === 'offline') throw Error('Offline')
    return tag
  })
  for (const [value, phase] of [[null, 'empty'], ['v2.8.0', 'current'], ['2.9.0', 'current'],
    ['v2.10.0', 'available'], ['offline', 'error']]) {
    tag = value
    assert.equal((await updates.check()).phase, phase)
    assert.equal((await updates.download()).phase, phase)
    assert.equal((await updates.install()).phase, phase)
  }
})

test('reject mismatched version, external files and incomplete update manifests', () => {
  assert.throws(() => installerInfo(manifest(file), '2.11.0'))
  for (const patch of [{ sha512: '' }, { url: 'https://example.org/setup.exe' }, { size: -1 }])
    assert.throws(() => installerInfo(manifest({ ...file, ...patch }), '2.10.0'))
})

test('only explicit download and install; recheck cached installer before launch', async () => {
  for (const valid of [true, false]) {
    const phases = []
    let installed = false
    const updater = Object.assign(new EventEmitter(), {
      installerPath: __filename,
      setFeedURL({ url }) { assert.equal(url, base + '/download/v2.10.0/') },
      checkForUpdates: () => manifest(valid ? file : { ...file, sha512: Buffer.alloc(64).toString('base64') }),
      downloadUpdate: () => updater.emit('download-progress', { percent: 42 }),
      quitAndInstall(silent) {
        assert.equal(silent, false)
        installed = true
      },
    })
    const service = createUpdates('2.1.0', updater, (state) => phases.push(state.phase), async () => 'v2.10.0')
    assert.equal(updater.autoDownload, false)
    assert.equal(updater.autoInstallOnAppQuit, false)
    await service.install()
    await Promise.all([service.check(), service.check()])
    assert.deepEqual(phases, ['checking', 'available'])
    await Promise.all([service.download(), service.download()])
    assert.deepEqual(phases.slice(2), ['downloading', 'downloading', 'ready'])
    assert.equal(installed, false)
    await service.install()
    assert.equal(installed, valid)
    assert.equal(service.status().phase, valid ? 'installing' : 'error')
  }
})
