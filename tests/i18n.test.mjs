import test from 'node:test'
import assert from 'node:assert/strict'
import { currentLanguage, localizeError, localizeMessage, tr } from '../src/i18n.js'

test('language preference reads the current key and legacy fallback', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const store = new Map()
  globalThis.localStorage = { getItem: key => store.get(key) ?? null }
  try {
    assert.equal(currentLanguage(), 'zh')
    store.set('dsh-agent-hangar:language-v1', 'en')
    assert.equal(currentLanguage(), 'en')
    store.set('dsh-uat:language-v1', 'zh')
    assert.equal(currentLanguage(), 'zh')
    assert.equal(tr('中文', 'English'), '中文')
    assert.equal(tr('中文', 'English', 'en'), 'English')
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else delete globalThis.localStorage
  }
})

test('localizeMessage translates exact, prefixed, patterned and nested server errors', () => {
  assert.equal(localizeMessage('会话路径无效', 'zh'), '会话路径无效')
  assert.equal(localizeMessage('Already English', 'en'), 'Already English')
  assert.equal(localizeMessage('会话路径无效', 'en'), 'Invalid session path')
  assert.equal(localizeMessage('请选择本机绝对目录，例如 D:\\Apps\\Agents', 'en'), 'Choose a local absolute folder, e.g. D:\\Apps\\Agents')
  assert.equal(localizeMessage('自定义智能体最多 5 个', 'en'), 'Maximum number of custom agents: 5')
  assert.equal(localizeMessage('写入迁移后的会话文件失败：boom', 'en'), 'Failed to write migrated session file: boom')
  assert.equal(localizeMessage('无法删除会话：数据库正被占用，请关闭对应 CLI 后重试', 'en'),
    'Unable to delete session: Database is in use; close the corresponding CLI and retry')
  assert.equal(localizeMessage('无法连接接口地址（ECONNREFUSED），请检查地址或网络', 'en'),
    'Unable to reach endpoint (ECONNREFUSED); check URL or network')
  assert.equal(localizeMessage('无法连接 npm 源（ENOTFOUND），请检查网络', 'en'),
    'Unable to reach npm registry (ENOTFOUND); check network')
  assert.equal(localizeMessage('命令未完成（退出码 1），请检查软件源和权限后刷新', 'en'),
    'Command did not finish (exit code 1); check registry and permissions, then refresh')
  assert.equal(localizeMessage('服务商返回错误（HTTP 502）', 'en'), 'Provider error (HTTP 502)')
  assert.equal(localizeMessage('余额查询失败（HTTP 429）', 'en'), 'Balance query failed (HTTP 429)')
  assert.equal(localizeMessage('正在更新 Claude Code · registry.npmjs.org', 'en'), 'Updating Claude Code · registry.npmjs.org')
  assert.equal(localizeMessage('Claude Code 不支持续聊', 'en'), 'Claude Code does not support resuming')
})

test('localizeError only creates a translated error when the message changed', () => {
  const source = new Error('插件已关闭')
  const translated = localizeError(source, 'en')
  assert.notEqual(translated, source)
  assert.equal(translated.message, 'Plugin has been closed')
  assert.equal(localizeError(source, 'zh'), source)
  assert.equal(localizeError(null, 'en'), null)
})
