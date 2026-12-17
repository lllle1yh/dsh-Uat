import test from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { mkdir, mkdtemp, rm, writeFile, utimes } from 'node:fs/promises'

test('usageStats aggregates Claude and Codex token usage with deduplication', async t => {
  const dir = await mkdtemp(join(os.tmpdir(), 'dsh-uat-usage-'))
  const mock = t.mock.method(os, 'homedir', () => dir)
  syncBuiltinESMExports()
  t.after(async () => { mock.mock.restore(); syncBuiltinESMExports(); await rm(dir, { recursive: true, force: true }) })
  const claude = join(dir, '.claude', 'projects', 'demo')
  const codex = join(dir, '.codex', 'sessions', '2026', '12', '17')
  await mkdir(claude, { recursive: true }); await mkdir(codex, { recursive: true })
  const now = new Date().toISOString()
  const usageLine = (id, model, input, output, cacheRead) => JSON.stringify({ type: 'assistant', timestamp: now,
    message: { id, model, usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: 0 } } })
  await writeFile(join(claude, 's1.jsonl'), [
    usageLine('m1', 'claude-sonnet-4', 1000, 200, 500),
    usageLine('m1', 'claude-sonnet-4', 1000, 200, 500),
    usageLine('m2', 'claude-sonnet-4', 300, 100, 0),
  ].join('\n'))
  const tokenLine = JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: {
    total_token_usage: { input_tokens: 2000, cached_input_tokens: 500, cache_write_input_tokens: 0, output_tokens: 300, total_tokens: 2300 } } } })
  const turnLine = JSON.stringify({ type: 'turn_context', payload: { model: 'gpt-5-codex' } })
  await writeFile(join(codex, 'rollout-2026-12-17T00-00-00-test.jsonl'), [turnLine, tokenLine].join('\n'))
  const { usageStats } = await import('../src/usage-stats.js')
  const result = await usageStats({ days: 30, refresh: true })
  assert.equal(result.inputTokens, 1000 + 300 + 1500)
  assert.equal(result.outputTokens, 200 + 100 + 300)
  assert.equal(result.cacheReadTokens, 500 + 500)
  assert.equal(result.sessions, 0 + 2)
  const sonnet = result.byModel.find(m => m.model === 'claude-sonnet-4')
  assert.equal(sonnet.input, 1300)
  assert.ok(sonnet.costUSD > 0)
  const gpt = result.byModel.find(m => m.model === 'gpt-5-codex')
  assert.equal(gpt.input, 1500)
  assert.ok(result.estimatedCostUSD > 0)
})
