/** Check the latest published version of dsh-Uat on npm without modifying the install. */

const registries = [
  'https://registry.npmjs.org/',
  'https://registry.npmmirror.com/',
]

export function parseVersion(value) {
  const match = String(value || '').trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/)
  if (!match) return null
  return {
    parts: match.slice(1, 5).map(part => part === undefined ? 0 : Number(part)),
    pre: match[5] || '',
  }
}

export function isNewerVersion(current, latest) {
  const local = parseVersion(current)
  const remote = parseVersion(latest)
  if (!local || !remote) return false
  for (let i = 0; i < Math.max(local.parts.length, remote.parts.length); i++) {
    const delta = (remote.parts[i] || 0) - (local.parts[i] || 0)
    if (delta) return delta > 0
  }
  // Stable release is newer than a prerelease of the same version.
  if (!!local.pre !== !!remote.pre) return !!local.pre && !remote.pre
  if (local.pre && remote.pre) return remote.pre.localeCompare(local.pre, undefined, { numeric: true }) > 0
  return false
}

function errorText(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return '检查更新超时，请检查网络后重试'
  if (error?.status) return error.status === 404 ? 'npm 上尚未发布 dsh-uat' : 'npm 返回错误（HTTP ' + error.status + '）'
  const code = error?.cause?.code || error?.code
  return '无法连接 npm 源' + (code ? '（' + code + '）' : '') + '，请检查网络'
}

export async function checkPluginUpdate({ current = '', name = 'dsh-uat', request = fetch } = {}) {
  const checkedAt = Date.now()
  const base = { name, current, latest: null, updateAvailable: false, checkedAt, error: '',
    command: 'dsh plugin --profile web update ' + name, url: 'https://www.npmjs.com/package/' + name }
  let lastError = null
  for (const registry of registries) {
    try {
      const response = await request(registry + encodeURIComponent(name) + '/latest', {
        headers: { Accept: 'application/json' }, redirect: 'follow', signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) {
        const error = new Error('npm HTTP ' + response.status)
        error.status = response.status
        lastError = error
        continue
      }
      const data = await response.json()
      const latest = typeof data?.version === 'string' ? data.version.trim() : ''
      if (!parseVersion(latest)) {
        lastError = new Error('invalid version')
        continue
      }
      return { ...base, latest, updateAvailable: isNewerVersion(current, latest) }
    } catch (error) {
      lastError = error
    }
  }
  return { ...base, error: errorText(lastError) }
}
