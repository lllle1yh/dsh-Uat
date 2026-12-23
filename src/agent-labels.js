/** Label table shared by the launcher UI and the workspace state. */
export const labels = {
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
  kimi: 'Kimi Code',
  zcode: 'ZCode',
  pi: 'Pi',
  qwen: 'Qwen Code',
  copilot: 'GitHub Copilot CLI',
  amp: 'Amp',
  doubao: 'Doubao',
}

/** Merge labels reported by the host (includes user-defined agents). */
export function updateLabels(list) {
  if (!Array.isArray(list)) return
  for (const agent of list) {
    if (agent?.id && typeof agent.label === 'string' && agent.label.trim()) labels[agent.id] = agent.label.trim()
  }
}
