/**
 * Agent definitions: the built-in catalog plus user-defined agents.
 *
 * Each definition carries what the launcher, terminal and session browser need:
 * the command to run, the token template used to resume a native session, and
 * whether this plugin knows how to read that agent's session history.
 */

import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, isAbsolute } from 'node:path'
import { randomBytes } from 'node:crypto'

/** Built-in agents. `sessions` names the parser; `resume`/`fork` are token templates. */
export const builtinAgents = Object.freeze([
  {
    id: 'claude', label: 'Claude Code', command: 'claude', winget: 'Anthropic.ClaudeCode', npm: '@anthropic-ai/claude-code',
    homepage: 'https://code.claude.com/docs/zh-CN/setup', sessions: 'claude',
    resume: ['--resume', '{id}'], fork: ['--resume', '{id}', '--fork-session'],
  },
  {
    id: 'codex', label: 'Codex', command: 'codex', winget: 'OpenAI.Codex', npm: '@openai/codex',
    homepage: 'https://github.com/openai/codex', sessions: 'codex',
    resume: ['resume', '{id}'], fork: ['fork', '{id}'],
  },
  {
    id: 'opencode', label: 'OpenCode', command: 'opencode', npm: 'opencode-ai',
    homepage: 'https://opencode.ai', sessions: 'opencode',
    resume: ['--session', '{id}'], fork: ['--session', '{id}', '--fork'],
  },
  {
    id: 'kimi', label: 'Kimi Code', command: 'kimi', npm: '@moonshot-ai/kimi-code',
    homepage: 'https://github.com/MoonshotAI/kimi-code', sessions: 'kimi', resume: ['--resume', '{id}'],
  },
  {
    id: 'zcode', label: 'ZCode', command: 'zcode', npm: 'zcode-app-cli',
    homepage: 'https://github.com/zai-org/ZCode', sessions: 'zcode', resume: ['--resume', '{id}'],
  },
  {
    id: 'pi', label: 'Pi', command: 'pi', npm: '@mariozechner/pi-coding-agent',
    homepage: 'https://pi.dev', sessions: 'pi', resume: ['--session', '{id}'], fork: ['--fork', '{id}'],
  },
  {
    id: 'qwen', label: 'Qwen Code', command: 'qwen', npm: '@qwen-code/qwen-code',
    homepage: 'https://github.com/QwenLM/qwen-code', sessions: 'qwen', resume: ['--resume', '{id}'],
  },
  {
    id: 'copilot', label: 'GitHub Copilot CLI', command: 'copilot', npm: '@github/copilot',
    homepage: 'https://github.com/github/copilot-cli', sessions: 'copilot',
    resume: ['--resume={id}'],
  },
  {
    id: 'amp', label: 'Amp', command: 'amp', npm: '@sourcegraph/amp',
    homepage: 'https://ampcode.com', sessions: 'amp',
    resume: ['threads', 'continue', '{id}'], fork: ['threads', 'fork', '{id}'],
  },
  {
    id: 'doubao', label: 'Doubao', command: 'doubao', npm: '@bytedance/doubao-cli',
    homepage: 'https://www.npmjs.com/package/@bytedance/doubao-cli', sessions: null,
    resume: ['--resume', '{id}'],
  },
])

const builtinIds = new Set(builtinAgents.map((agent) => agent.id))
const idPattern = /^[a-z0-9][a-z0-9-]{0,31}$/
const maxCustom = 30

function storePath() {
  return join(homedir(), '.dsh', 'dsh-uat', 'agents-v1.json')
}

function validCommand(command) {
  if (typeof command !== 'string' || command.length > 500) return false
  if (/^[\w@+-][\w.@+-]*$/.test(command)) return true
  if (!isAbsolute(command) || /[\x00-\x1f"<>|&%!^]/.test(command)) return false
  return process.platform !== 'win32' || /^[a-z]:[\\/].+\.(exe|cmd|bat)$/i.test(command)
}

function tokens(value, limit = 20) {
  if (value === undefined || value === null || value === '') return []
  const list = Array.isArray(value) ? value : typeof value === 'string' ? value.trim().split(/\s+/).filter(Boolean) : null
  if (!list || list.length > limit) throw new Error('参数数量无效')
  for (const item of list) {
    if (typeof item !== 'string' || !item || item.length > 200 || /[\s\x00-\x1f"&|<>^%!]/.test(item)) {
      throw new Error('参数不能为空或包含空白、控制字符和命令连接符')
    }
  }
  return [...list]
}

function visible(row) {
  return {
    id: row.id,
    label: row.label,
    command: row.command,
    args: Array.isArray(row.args) ? row.args : [],
    resume: Array.isArray(row.resume) ? row.resume : [],
    homepage: typeof row.homepage === 'string' ? row.homepage : '',
    custom: true,
    sessions: null,
    npm: null,
  }
}

/** Custom agents stored on the host under `~/.dsh/dsh-uat/agents-v1.json`. */
export async function customAgents(strict = false) {
  try {
    const raw = JSON.parse(await readFile(storePath(), 'utf8'))
    if (!Array.isArray(raw)) throw Error()
    const rows = []
    for (const row of raw) {
      try {
        if (!row || !idPattern.test(row.id || '') || builtinIds.has(row.id) || !validCommand(row.command) ||
            typeof row.label !== 'string' || !row.label.trim() || rows.some(item => item.id === row.id)) throw Error()
        rows.push(visible({ ...row, args: tokens(row.args), resume: tokens(row.resume) }))
      } catch { if (strict) throw Error() }
    }
    return rows
  } catch (error) {
    if (strict && error.code !== 'ENOENT') throw Error('自定义智能体配置损坏，已保留原文件')
    return []
  }
}

export async function allAgents() {
  return [...builtinAgents.map((agent) => ({ ...agent, custom: false })), ...(await customAgents())]
}

export async function resolveAgent(id) {
  const agent = (await allAgents()).find((item) => item.id === id)
  if (!agent) throw new Error('未知智能体：' + id)
  return agent
}

export async function saveCustomAgent(input) {
  const label = typeof input?.label === 'string' ? input.label.trim() : ''
  if (!label || label.length > 40 || /[\0\r\n]/.test(label)) throw new Error('请填写智能体名称（最多 40 个字符）')
  if (builtinAgents.some((agent) => agent.label.toLowerCase() === label.toLowerCase())) {
    throw new Error('该名称已被内置智能体使用')
  }
  const command = typeof input?.command === 'string' ? input.command.trim() : ''
  if (!validCommand(command)) throw new Error('请填写命令名称或本机程序的绝对路径')
  const args = tokens(input?.args)
  const resume = tokens(input?.resume)
  if (resume.length && !resume.some((token) => token.includes('{id}'))) {
    throw new Error('续聊参数需要包含 {id} 占位符，留空则不支持续聊')
  }
  const homepage = typeof input?.homepage === 'string' && /^https:\/\//.test(input.homepage.trim())
    ? input.homepage.trim().slice(0, 300) : ''
  const rows = await customAgents(true)
  const existing = input.id && rows.find(row => row.id === input.id)
  if (input.id && !existing) throw new Error('该智能体已移除，请刷新')
  if (!existing && rows.length >= maxCustom) throw new Error('自定义智能体最多 ' + maxCustom + ' 个')
  if (rows.some((row) => row !== existing && row.label.toLowerCase() === label.toLowerCase())) throw new Error('已有同名自定义智能体')
  const row = { id: existing?.id || 'custom-' + randomBytes(4).toString('hex'), label, command, args, resume, homepage }
  const folder = join(homedir(), '.dsh', 'dsh-uat')
  const temp = join(folder, 'agents-' + randomBytes(4).toString('hex') + '.tmp')
  try {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await writeFile(temp, JSON.stringify([...rows.filter(item => item !== existing).map(({ id, label, command, args, resume, homepage }) => ({ id, label, command, args, resume, homepage })), row], null, 2), { mode: 0o600 })
    await rename(temp, storePath())
  } catch {
    await rm(temp, { force: true }).catch(() => {})
    throw new Error('无法保存自定义智能体，请重试')
  }
  return visible(row)
}

export async function deleteCustomAgent(id) {
  if (typeof id !== 'string' || !idPattern.test(id)) throw new Error('智能体标识无效')
  if (builtinIds.has(id)) throw new Error('内置智能体不能删除')
  const rows = await customAgents(true)
  const next = rows.filter((row) => row.id !== id)
  if (next.length === rows.length) throw new Error('自定义智能体已移除')
  const folder = join(homedir(), '.dsh', 'dsh-uat')
  const temp = join(folder, 'agents-' + randomBytes(4).toString('hex') + '.tmp')
  try {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await writeFile(temp, JSON.stringify(next.map(({ id, label, command, args, resume, homepage }) => ({ id, label, command, args, resume, homepage })), null, 2), { mode: 0o600 })
    await rename(temp, storePath())
  } catch {
    await rm(temp, { force: true }).catch(() => {})
    throw new Error('无法删除自定义智能体，请重试')
  }
  return { removed: true, id }
}

/** Launch tokens (command, configured args, resume tokens). */
export function agentTokens(agent, options = {}) {
  const resumeId = String(options?.resumeId ?? '')
  if (resumeId && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,149}$/.test(resumeId)) {
    throw new Error('会话 ID 无效，请重新选择会话')
  }
  const tokensList = [agent.command, ...(Array.isArray(agent.args) ? agent.args : [])]
  if (resumeId) {
    const template = options.fork ? agent.fork : agent.resume
    if (!template || template.length === 0) throw new Error((agent.label || agent.id) + ' 不支持续聊')
    for (const token of template) tokensList.push(token.replaceAll('{id}', resumeId))
  } else if (options.fork) {
    throw new Error('分叉需要原生会话 ID')
  }
  return tokensList
}
