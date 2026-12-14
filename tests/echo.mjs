// This fixture never evaluates its input. Use a real terminal line editor for IME and resize tests.
import { createInterface } from 'node:readline'

const { stdin: input, stdout: output } = process
const terminal = createInterface({ input, output, terminal: true, prompt: '> ' })
const dimensions = () => `${output.columns}x${output.rows}`
output.write(`PTY ready (${dimensions()})\n`)
terminal.prompt()
terminal.on('line', (line) => {
  if (line === 'exit') return terminal.close()
  output.write(line === 'size' ? `size: ${dimensions()}\n` : `echo: ${line}\n`)
  terminal.prompt()
})
terminal.on('SIGINT', () => {
  terminal.write(null, { ctrl: true, name: 'u' })
  output.write('^C\n')
  terminal.prompt()
})
