const dns = require('node:dns/promises')
const https = require('node:https')
const ipaddr = require('ipaddr.js')

const MB = 1024 * 1024
function webUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw Error('请输入完整的 HTTPS 网址')
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.href.length > 2048 ||
    !url.hostname.includes('.') ||
    ipaddr.isValid(url.hostname) ||
    /(?:^|\.)(?:local|localhost|internal)$/.test(url.hostname)
  )
    throw Error('仅支持公网 HTTPS 域名，不允许凭据或自定义端口')
  return url
}

// Resolve once and pin the connection to a public address. Re-check every redirect.
async function request(url, signal, form) {
  const addresses = await dns.lookup(url.hostname, { all: true, family: 4 })
  signal.throwIfAborted()
  if (!addresses.length || addresses.some((a) => ipaddr.process(a.address).range() !== 'unicast'))
    throw Error('书源未解析到有效公网地址，请检查 DNS 或代理的 Fake-IP 设置')
  const headers = { 'User-Agent': 'DevTrace/2.1 (desktop TXT reader)', 'Accept-Encoding': 'identity' }
  if (form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8'
    headers['Content-Length'] = Buffer.byteLength(form)
    headers.Origin = url.origin
    headers.Referer = url.origin + '/'
  }
  return new Promise((resolve, reject) => {
    https
      .request(
        url,
        {
          signal,
          agent: false,
          family: 4,
          autoSelectFamily: false,
          lookup: (_host, _opts, cb) => cb(null, addresses[0].address, 4),
          method: form ? 'POST' : 'GET',
          headers,
        },
        resolve,
      )
      .on('error', reject)
      .end(form)
  })
}

async function read(urlString, { signal, download = false, progress, hosts, form } = {}) {
  const timeout = AbortSignal.timeout(download ? 90000 : 15000)
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout
  const limit = (download ? 32 : 3) * MB
  let url = webUrl(urlString)
  const allowed = hosts || [url.hostname]
  try {
    for (let n = 0; n <= 3; n++) {
      if (!allowed.includes(url.hostname)) throw Error('书源未授权的跳转域名')
      const res = await request(url, stop, form)
      const code = res.statusCode
      if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
        res.destroy()
        const next = webUrl(new URL(res.headers.location, url))
        if (code !== 307 && code !== 308) form = undefined
        if (form && next.origin !== url.origin) throw Error('不允许跨站提交搜索词')
        url = next
        continue
      }
      const total = Number(res.headers['content-length']) || 0
      if (code !== 200 || total > limit) {
        res.destroy()
        throw Error(code !== 200 ? '网站返回 HTTP ' + code : '文件超过 ' + limit / MB + ' MB')
      }
      const chunks = []
      let bytes = 0,
        last = 0
      for await (const chunk of res) {
        bytes += chunk.length
        if (bytes > limit) throw Error('文件超过 ' + limit / MB + ' MB')
        chunks.push(chunk)
        if (Date.now() - last > 120) {
          progress?.(bytes, total)
          last = Date.now()
        }
      }
      if (!res.complete || (total && bytes !== total)) throw Error('传输中断，文件不完整')
      progress?.(bytes, bytes)
      return { bytes: Buffer.concat(chunks), type: res.headers['content-type'] || '' }
    }
    throw Error('网站跳转次数过多')
  } catch (e) {
    if (signal?.aborted) throw Error('已取消')
    if (timeout.aborted) throw Error('连接超时，请稍后重试')
    if (e.code) throw Error('网络连接失败：' + e.code)
    throw e
  }
}
module.exports = { webUrl, read, MB }
