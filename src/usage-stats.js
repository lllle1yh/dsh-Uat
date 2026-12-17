/** Aggregate token usage and rough cost estimates from local Claude Code / Codex transcripts. */
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { homedir } from 'node:os'
import { join } from 'node:path'

const cache = new Map()
const cacheTtl = 5 * 60_000
const maxFiles = 160

const pricing = [
  { test: /opus/i, input: 15, output: 75, cacheRead: 1.5, cacheWrite: 18.75 },
  { test: /sonnet/i, input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
  { test: /haiku/i, input: 0.8, output: 4, cacheRead: 0.08, cacheWrite: 1 },
  { test: /gpt-5|codex/i, input: 1.25, output: 10, cacheRead: 0.125, cacheWrite: 1.25 },
  { test: /gpt-4o/i, input: 2.5, output: 10, cacheRead: 1.25, cacheWrite: 2.5 },
  { test: /deepseek/i, input: 0.28, output: 0.42, cacheRead: 0.028, cacheWrite: 0.28 },
  { test: /qwen/i, input: 0.3, output: 1.2, cacheRead: 0.03, cacheWrite: 0.3 },
  { test: /kimi|moonshot/i, input: 0.6, output: 2.5, cacheRead: 0.06, cacheWrite: 0.6 },
  { test: /glm|zhipu/i, input: 0.6, output: 2.2, cacheRead: 0.06, cacheWrite: 0.6 },
]

function priceFor(model) {
  const name = String(model || '').toLowerCase()
  return pricing.find(entry => entry.test.test(name)) || null
}

function emptyUsage() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, sessions: 0 }
}

function addUsage(target, usage) {
  target.input += Math.max(0, Number(usage.input) || 0)
  target.output += Math.max(0, Number(usage.output) || 0)
  target.cacheRead += Math.max(0, Number(usage.cacheRead) || 0)
  target.cacheWrite += Math.max(0, Number(usage.cacheWrite) || 0)
}

function costFor(usage, model) {
  const price = priceFor(model)
  if (!price) return null
  return (usage.input * price.input + usage.output * price.output +
    usage.cacheRead * price.cacheRead + usage.cacheWrite * price.cacheWrite) / 1_000_000
}

async function listRecentFiles(root, matcher, cutoff, limit) {
  const result = []
  async function walk(folder, depth) {
    if (depth > 5) return
    let entries = []
    try { entries = await readdir(folder, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      const path = join(folder, entry.name)
      if (entry.isDirectory()) { await walk(path, depth + 1); continue }
      if (!entry.isFile() || !matcher(entry.name)) continue
      const info = await stat(path).catch(() => null)
      if (!info || info.mtimeMs < cutoff) continue
      result.push({ path, mtimeMs: info.mtimeMs })
    }
  }
  await walk(root, 0)
  result.sort((a, b) => b.mtimeMs - a.mtimeMs)
  return result.slice(0, limit)
}

async function scanClaude(cutoff, add) {
  const root = join(homedir(), '.claude', 'projects')
  const files = await listRecentFiles(root, name => name.toLowerCase().endsWith('.jsonl'), cutoff, maxFiles)
  let scanned = 0
  for (const file of files) {
    const seen = new Set()
    let sessionAdded = false
    const lines = createInterface({ input: createReadStream(file.path, { encoding: 'utf8' }), crlfDelay: Infinity })
    try {
      for await (const line of lines) {
        if (!line || line[0] !== '{' || !line.includes('"usage"')) continue
        let record
        try { record = JSON.parse(line) } catch { continue }
        if (record?.type !== 'assistant' || !record.message || typeof record.message !== 'object') continue
        const usage = record.message.usage
        if (!usage || typeof usage !== 'object') continue
        const id = record.message.id || record.requestId || record.uuid
        if (id) { if (seen.has(id)) continue; seen.add(id) }
        const timestamp = Date.parse(record.timestamp || '') || file.mtimeMs
        if (timestamp < cutoff) continue
        const model = typeof record.message.model === 'string' && record.message.model ? record.message.model : 'unknown'
        const normalized = {
          input: Math.max(0, Number(usage.input_tokens) || 0),
          output: Math.max(0, Number(usage.output_tokens) || 0),
          cacheRead: Math.max(0, Number(usage.cache_read_input_tokens) || 0),
          cacheWrite: Math.max(0, Number(usage.cache_creation_input_tokens) || 0),
        }
        if (!normalized.input && !normalized.output && !normalized.cacheRead && !normalized.cacheWrite) continue
        add('claude', model, normalized)
        sessionAdded = true
      }
    } finally { lines.close() }
    if (sessionAdded) scanned++
  }
  return scanned
}

async function scanCodex(cutoff, add) {
  const root = join(homedir(), '.codex', 'sessions')
  const files = await listRecentFiles(root, name => /^rollout-.*\.jsonl$/i.test(name), cutoff, maxFiles)
  let scanned = 0
  for (const file of files) {
    let model = 'unknown'
    let last = null
    const lines = createInterface({ input: createReadStream(file.path, { encoding: 'utf8' }), crlfDelay: Infinity })
    try {
      for await (const line of lines) {
        if (!line || line[0] !== '{') continue
        if (!line.includes('token_count') && !line.includes('turn_context')) continue
        let record
        try { record = JSON.parse(line) } catch { continue }
        if (record?.type === 'turn_context' && record.payload?.model) model = String(record.payload.model)
        if (record?.type === 'event_msg' && record.payload?.type === 'token_count') {
          const total = record.payload.info?.total_token_usage
          if (total && typeof total === 'object') last = total
          else if (record.payload.info?.last_token_usage) last = record.payload.info.last_token_usage
        }
      }
    } finally { lines.close() }
    if (!last) continue
    const input = Math.max(0, Number(last.input_tokens) || 0)
    const cached = Math.max(0, Number(last.cached_input_tokens) || 0)
    const normalized = {
      input: Math.max(0, input - cached),
      output: Math.max(0, Number(last.output_tokens) || 0),
      cacheRead: cached,
      cacheWrite: Math.max(0, Number(last.cache_write_input_tokens) || 0),
    }
    if (!normalized.input && !normalized.output && !normalized.cacheRead && !normalized.cacheWrite) continue
    add('codex', model, normalized)
    scanned++
  }
  return scanned
}

export async function usageStats(args = {}) {
  const days = Math.min(365, Math.max(1, Math.round(Number(args?.days) || 30)))
  const refresh = args?.refresh === true
  const cacheKey = 'usage|' + days
  const cached = cache.get(cacheKey)
  if (!refresh && cached && Date.now() - cached.at < cacheTtl) return { ...cached.value, cached: true }
  const cutoff = Date.now() - days * 24 * 60 * 60_000
  const byModel = new Map()
  const byAgent = { claude: emptyUsage(), codex: emptyUsage() }
  const add = (agent, model, usage) => {
    if (!byModel.has(model)) byModel.set(model, { model, ...emptyUsage(), agents: {} })
    const entry = byModel.get(model)
    addUsage(entry, usage)
    entry.agents[agent] = (entry.agents[agent] || 0) + 1
    addUsage(byAgent[agent] ||= emptyUsage(), usage)
  }
  const claudeSessions = await scanClaude(cutoff, add).catch(() => 0)
  const codexSessions = await scanCodex(cutoff, add).catch(() => 0)
  const models = [...byModel.values()].map(entry => {
    const cost = costFor(entry, entry.model)
    return { ...entry, costUSD: cost }
  }).sort((a, b) => (b.input + b.output + b.cacheRead + b.cacheWrite) - (a.input + a.output + a.cacheRead + a.cacheWrite))
  const totals = emptyUsage()
  for (const entry of models) addUsage(totals, entry)
  const sessions = claudeSessions + codexSessions
  const estimatedCostUSD = models.reduce((sum, entry) => sum + (entry.costUSD || 0), 0)
  const hasKnownCost = models.some(entry => entry.costUSD !== null)
  const value = {
    days, since: cutoff, until: Date.now(), generatedAt: Date.now(),
    inputTokens: totals.input, outputTokens: totals.output, cacheReadTokens: totals.cacheRead, cacheWriteTokens: totals.cacheWrite,
    totalTokens: totals.input + totals.output + totals.cacheRead + totals.cacheWrite,
    estimatedCostUSD: hasKnownCost ? estimatedCostUSD : null,
    sessions,
    byAgent: { claude: { ...byAgent.claude, sessions: claudeSessions }, codex: { ...byAgent.codex, sessions: codexSessions } },
    byModel: models,
    note: '统计来自本机 Claude Code 与 Codex 会话记录；费用按常见公开模型单价估算，仅供参考。',
  }
  if (cache.size >= 8) cache.clear()
  cache.set(cacheKey, { at: Date.now(), value })
  return value
}
