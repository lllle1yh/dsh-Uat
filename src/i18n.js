const storageKey = 'dsh-uat:language-v1'
const legacyKey = 'dsh-agent-hangar:language-v1'

export function currentLanguage() {
  try {
    const value = localStorage.getItem(storageKey) ?? localStorage.getItem(legacyKey)
    return value === 'en' ? 'en' : 'zh'
  } catch { return 'zh' }
}

export function tr(zh, en, lang = currentLanguage()) {
  return lang === 'en' ? en : zh
}

const exact = {
  '会话路径无效': 'Invalid session path',
  '无法写入回收站索引': 'Unable to write trash index',
  '回收站条目无效': 'Invalid trash entry',
  '回收站条目不存在或已还原': 'Trash entry does not exist or has already been restored',
  '该回收站条目缺少原始路径记录，无法自动还原': 'This trash entry has no original path record and cannot be restored automatically',
  '原位置已存在同名文件或目录，无法还原': 'A file or folder with the same name already exists at the original location',
  '会话文件不存在或已删除': 'Session file does not exist or was deleted',
  ' (标题)': ' (title)',
  '会话目录不存在或已删除': 'Session directory does not exist or was deleted',
  '该智能体暂不支持删除本机会话': 'Deleting local sessions is not supported for this agent yet',
  '仅支持粘贴 PNG、JPEG、GIF、WebP 或 BMP 图片': 'Only PNG, JPEG, GIF, WebP or BMP images can be pasted',
  '图片超过 20 MB，无法粘贴': 'Image exceeds 20 MB and cannot be pasted',
  '图片内容为空': 'Image is empty',
  '图片内容与格式不符，无法粘贴': 'Image content does not match its format',
  '该智能体仅支持终端模式': 'This agent only supports terminal mode',
  '目前仅支持迁移 Claude Code 会话': 'Only Claude Code sessions can be moved for now',
  '请填写有效的目标项目目录': 'Enter a valid target project folder',
  '无法读取会话原项目目录': 'Unable to read the original project folder of this session',
  '目标项目与当前项目相同': 'Target project is the same as the current project',
  '该会话正在运行，请先关闭对应终端标签后再迁移': 'This session is running. Close its terminal tab before moving it',
  '目标项目中已存在相同 ID 的会话': 'The target project already contains a session with the same ID',
  '目标项目中已存在同 ID 的附属会话目录': 'The target project already contains a companion folder with the same ID',
  '终端已关闭，请重新启动': 'Terminal closed; please start it again',
  '工作目录不存在或不可用': 'Working directory does not exist or is unavailable',
  '插件已关闭': 'Plugin has been closed',
  '该智能体不支持服务商配置': 'This agent does not support provider profiles',
  '服务商配置标识无效': 'Invalid provider profile ID',
  '该标签已关联其他终端': 'This tab is already associated with another terminal',
  '终端已关闭': 'Terminal closed',
  '终端进程已退出': 'Terminal process has exited',
  '终端未连接': 'Terminal not connected',
  '请通过 DSH 本机页面操作': 'Please use the local DSH page',
  'Windows 本地服务不可用，请重试': 'Windows local service unavailable, please retry',
  '当前系统不支持本地配置加密': 'Local config encryption is not supported on this system',
  '无法读取本机密钥，请重新输入': 'Unable to read the stored key, please enter it again',
  '本地服务商文件无法读取，原文件已保留': 'Unable to read local provider file; the original file was preserved',
  'CC Switch 配置暂时无法读取。': 'CC Switch profiles are temporarily unavailable.',
  '请选择智能体': 'Please select an agent',
  '请填写服务商名称': 'Please enter a provider name',
  '请选择有效的接口协议': 'Please select a valid interface protocol',
  '请输入有效的 HTTP(S) 接口地址，建议使用 HTTPS': 'Enter a valid HTTP(S) endpoint; HTTPS is recommended',
  '请填写接口根地址，去掉末尾的消息或响应路径': 'Enter the API root URL without the trailing messages/responses path',
  '请填写有效的模型 ID': 'Please enter a valid model ID',
  '请选择有效的鉴权方式': 'Please select a valid authentication type',
  '请选择有效的推理强度': 'Please select a valid reasoning effort',
  '服务商已移除，请刷新': 'Provider has been removed, please refresh',
  '该智能体已有同名本地配置，请更换名称': 'A local profile with this name already exists for this agent',
  '首次配置或修改接口地址时，请重新填写 API Key': 'Enter the API Key for a new profile or after changing the endpoint',
  '请填写不含空格和前缀的密钥': 'Enter the API key without spaces or prefixes',
  '无法保存本地服务商，请重试': 'Unable to save the local provider, please retry',
  'Pi 的 models.json 无法解析，无法注入服务商配置': 'Unable to parse Pi models.json; cannot inject provider config',
  '所选本地配置已移除，请重选': 'The selected local profile was removed, please reselect',
  '该服务商需要重新填写 API Key': 'This provider needs its API Key entered again',
  '本地服务商配置不完整，请重新编辑': 'Local provider profile is incomplete, please edit it again',
  '鉴权失败（401）：请检查 API Key 或鉴权方式': 'Authentication failed (401): check the API Key or auth type',
  '没有权限读取模型列表（403）：请检查密钥权限': 'No permission to read models (403): check key permissions',
  '接口地址不正确或该服务不支持模型列表（404）': 'Incorrect endpoint or model listing is not supported (404)',
  '请求过于频繁（429），请稍后重试': 'Too many requests (429), please retry later',
  '不支持该智能体的服务商配置': 'Provider profiles are not supported for this agent',
  '所选服务商配置不可用，请刷新后重试': 'The selected provider profile is unavailable, refresh and retry',
  '仅支持 Claude Code 和 Codex 服务商': 'Only Claude Code and Codex providers are supported here',
  '请先填写有效的接口地址': 'Enter a valid endpoint first',
  '请先填写 API Key，再获取模型列表': 'Enter the API Key first, then fetch models',
  '请填写不含空格的密钥': 'Enter an API key without spaces',
  '连接超时，请检查接口地址或网络': 'Connection timed out; check the endpoint or network',
  '模型列表响应过大': 'Model list response is too large',
  '接口返回的不是 JSON，请检查接口地址': 'The endpoint did not return JSON; check the endpoint URL',
  '接口未返回模型列表，请手动填写模型 ID': 'No models returned; enter a model ID manually',
  '无法获取模型列表': 'Unable to fetch the model list',
  '余额响应格式异常': 'Unexpected balance response format',
  '余额不可用': 'Balance unavailable',
  '该服务商未提供公开的余额查询接口': 'This provider does not offer a public balance API',
  '余额查询超时，请检查网络': 'Balance query timed out; check your network',
  '无法连接余额查询接口': 'Unable to reach the balance API',
  '鉴权失败，无法查询余额': 'Authentication failed; cannot query balance',
  '该接口不支持余额查询': 'This endpoint does not support balance queries',
  '余额查询响应读取失败': 'Failed to read the balance response',
  '余额查询返回的不是 JSON': 'Balance response is not JSON',
  '环境变量': 'Environment variable',
  'Claude Code 登录凭据': 'Claude Code credentials',
  '已检测到原生登录': 'Native login detected',
  '未检测到原生登录凭据': 'No native credentials detected',
  '无法检测原生登录状态': 'Unable to detect native login status',
  '环境变量 OPENAI_API_KEY': 'OPENAI_API_KEY environment variable',
  'Codex 登录凭据': 'Codex credentials',
  '无法读取 CC Switch，请检查本机数据库或选择「使用原有登录」': 'Unable to read CC Switch; check its local database or choose "Use existing login"',
  '所选 CC Switch 配置不可用，请刷新后重选或选择「使用原有登录」': 'Selected CC Switch profile is unavailable; refresh and reselect or choose "Use existing login"',
  '仅支持 Windows': 'Windows only',
  '当前安装由外部工具管理，请使用原渠道更新': 'This installation is managed by an external tool; update it through that tool',
  '未找到 npm，请先安装 Node.js': 'npm not found; install Node.js first',
  '未找到 WinGet，请使用官方下载页': 'WinGet not found; use the official download page',
  'Microsoft Store 未公布版本时，请通过商店检查更新': 'Microsoft Store did not publish a version; check updates in the Store',
  '版本格式错误': 'Invalid version format',
  '未获得版本信息': 'Unable to obtain version information',
  '软件中心已关闭': 'Software center has been closed',
  '版本检查失败，请检查网络或软件源后重试': 'Version check failed; check network or registry and retry',
  '请等待当前软件操作结束': 'Please wait for the current operation to finish',
  '不支持的软件操作': 'Unsupported software operation',
  '此操作不能自定义目录': 'A custom folder is not allowed for this operation',
  '正在确认本机安装状态…': 'Checking local installation…',
  '已取消，请刷新确认本机状态': 'Cancelled; refresh to confirm local state',
  '尚未安装，请先刷新': 'Not installed; refresh first',
  '已经安装，请改用更新': 'Already installed; use Update instead',
  '当前版本不低于软件源版本': 'Current version is not older than the available version',
  '此软件暂不支持该操作': 'This software does not support this operation yet',
  '当前安装渠道不支持选择目录': 'The current installation method does not support choosing a folder',
  '正在选择可用的软件源…': 'Choosing an available registry…',
  '正在核对安装结果…': 'Verifying installation…',
  '未检测到目标安装，请刷新或检查安装位置': 'Target installation not detected; refresh or check the install location',
  '未检测到版本变化，可能已是最新版本': 'No version change detected; it may already be up to date',
  '已更新': 'Updated',
  '已安装': 'Installed',
  'Codex 桌面端': 'Codex Desktop',
  '豆包电脑版': 'Doubao Desktop',
  '请选择本机绝对目录，例如 D:\\Apps\\Agents': 'Choose a local absolute folder, e.g. D:\\Apps\\Agents',
  '请选择磁盘下的独立安装目录': 'Choose a dedicated install folder on a drive',
  '无法启动本机软件管理工具': 'Unable to start the local software manager',
  '操作超时，请检查网络后刷新软件状态': 'Operation timed out; check the network and refresh software status',
  '无法读取 Windows 已安装应用，请重试': 'Unable to read installed Windows applications, please retry',
  '检查更新超时，请检查网络后重试': 'Update check timed out; check your network and retry',
  'npm 上尚未发布 dsh-uat': 'dsh-uat has not been published to npm yet',
  '统计来自本机 Claude Code 与 Codex 会话记录；费用按常见公开模型单价估算，仅供参考。': 'Statistics come from local Claude Code and Codex transcripts; costs are rough estimates based on common public model prices.',
  '参数数量无效': 'Invalid number of arguments',
  '参数不能为空或包含空白、控制字符和命令连接符': 'Arguments cannot be empty or contain whitespace, control characters or shell separators',
  '自定义智能体配置损坏，已保留原文件': 'Custom agent config is corrupted; the original file was preserved',
  '请填写智能体名称（最多 40 个字符）': 'Enter an agent name (up to 40 characters)',
  '该名称已被内置智能体使用': 'This name is already used by a built-in agent',
  '请填写命令名称或本机程序的绝对路径': 'Enter a command name or absolute path to a local program',
  '续聊参数需要包含 {id} 占位符，留空则不支持续聊': 'Resume arguments need an {id} placeholder; leave empty to disable resume',
  '该智能体已移除，请刷新': 'This agent has been removed, please refresh',
  '已有同名自定义智能体': 'A custom agent with this name already exists',
  '无法保存自定义智能体，请重试': 'Unable to save the custom agent, please retry',
  '智能体标识无效': 'Invalid agent ID',
  '内置智能体不能删除': 'Built-in agents cannot be deleted',
  '自定义智能体已移除': 'Custom agent removed',
  '无法删除自定义智能体，请重试': 'Unable to delete the custom agent, please retry',
  '会话 ID 无效，请重新选择会话': 'Invalid session ID; please select the session again',
  '分叉需要原生会话 ID': 'Forking requires a native session ID',
  '会话 ID 无效': 'Invalid session ID',
  '会话数据库不存在': 'Session database does not exist',
  '会话存储格式不支持删除': 'This session storage format does not support deletion',
  '会话不存在或已删除': 'Session does not exist or was deleted',
  '数据库正被占用，请关闭对应 CLI 后重试': 'Database is in use; close the corresponding CLI and retry',
  '会话文件不存在或过大': 'Session file does not exist or is too large',
  '应用中心尚未加载，请刷新或重启 DSH。': 'App Center is not loaded yet; refresh or restart DSH.',
  '无法读取剪贴板中的图片': 'Unable to read the image from the clipboard',
  '当前宿主尚不支持粘贴图片，请刷新或重启 DSH 后重试': 'This host does not support image pasting yet; refresh or restart DSH',
  '正在粘贴图片…': 'Pasting image…',
  '宿主未返回图片路径': 'Host did not return an image path',
  '终端尚未就绪，请稍后再试': 'Terminal is not ready yet, please try again',
  '宿主尚未更新，请刷新或重启 DSH 后重试': 'Host is outdated; refresh or restart DSH and retry',
  '宿主尚未更新，请重启 DSH 后重试': 'Host is outdated; restart DSH and retry',
  '进程已结束': 'Process ended',
  '正在重新连接': 'Reconnecting',
  '连接失败': 'Connection failed',
  '会话': 'Session',
  '后台任务已结束': 'Background task finished',
  '后台终端有新提醒': 'Background terminal needs attention',
  '后台终端已结束': 'Background terminal finished',
  '恢复会话': 'Resume session',
  '服务商模块尚未更新。请刷新配置，或重启 DSH 后再试。': 'Provider module is outdated. Refresh profiles or restart DSH and retry.',
  '服务商模块正在更新，请刷新配置。': 'Provider module is updating; refresh profiles.',
  '服务商模块尚未更新，请刷新后重试': 'Provider module is outdated; refresh and retry',
  '请刷新服务商模块后重试。': 'Refresh the provider module and try again.',
  '当前插件版本': 'Current plugin version',
  '发现插件新版本': 'Plugin update available',
  '正在检查插件更新…': 'Checking plugin updates…',
  '检查更新失败': 'Update check failed',
}

const prefixes = [
  ['写入迁移后的会话文件失败：', 'Failed to write migrated session file: '],
  ['迁移附属会话目录失败：', 'Failed to migrate companion session folder: '],
  ['迁移会话文件失败：', 'Failed to migrate session file: '],
  ['工作目录不可用：', 'Working directory unavailable: '],
  ['工作目录不存在或不可用：', 'Working directory missing or unavailable: '],
  ['无法写入 Pi 服务商配置：', 'Unable to write Pi provider config: '],
  ['无法连接接口地址', 'Unable to reach endpoint'],
  ['正在更新 ', 'Updating '],
  ['正在安装 ', 'Installing '],
  ['无法读取会话数据库：', 'Unable to read session database: '],
  ['无法备份会话数据库，已取消删除', 'Unable to back up session database; deletion cancelled'],
  ['无法删除会话：', 'Unable to delete session: '],
  ['未知智能体：', 'Unknown agent: '],
  ['会话目录不存在或已删除：', 'Session directory missing or deleted: '],
]

const patterns = [
  [/^服务商返回错误（HTTP (\d+)）$/, 'Provider error (HTTP $1)'],
  [/^余额查询失败（HTTP (\d+)）$/, 'Balance query failed (HTTP $1)'],
  [/^npm 返回错误（HTTP (\d+)）$/, 'npm returned an error (HTTP $1)'],
  [/^无法连接接口地址(?:（([^）]+)）)?，请检查地址或网络$/, (_, code) => 'Unable to reach endpoint' + (code ? ' (' + code + ')' : '') + '; check URL or network'],
  [/^无法连接 npm 源(?:（([^）]+)）)?，请检查网络$/, (_, code) => 'Unable to reach npm registry' + (code ? ' (' + code + ')' : '') + '; check network'],
  [/^无法连接 npm 源（([^）]+)）$/, 'Unable to reach npm registry ($1)'],
  [/^命令未完成（退出码 (\d+)），请检查软件源和权限后刷新$/, 'Command did not finish (exit code $1); check registry and permissions, then refresh'],
  [/^自定义智能体最多 (\d+) 个$/, 'Maximum number of custom agents: $1'],
  [/^已更新 · (.+)$/, 'Updated · $1'],
  [/^已安装 · (.+)$/, 'Installed · $1'],
  [/^正在更新 (.+) · (.+)$/, 'Updating $1 · $2'],
  [/^正在安装 (.+) · (.+)$/, 'Installing $1 · $2'],
  [/^进程已退出，退出码 (\d+)$/, 'Process exited with code $1'],
  [/^图片粘贴失败：(.+)$/, 'Image paste failed: $1'],
  [/^已粘贴图片：(.+)$/, 'Image pasted: $1'],
  [/^(.+) 不支持续聊$/, '$1 does not support resuming'],
  [/^会话不存在或已删除：(.+)$/, 'Session missing or deleted: $1'],
]

export function localizeMessage(value, lang = currentLanguage()) {
  if (lang !== 'en' || typeof value !== 'string' || !value) return value
  if (Object.prototype.hasOwnProperty.call(exact, value)) return exact[value]
  for (const [pattern, replacement] of patterns) {
    if (pattern.test(value)) return value.replace(pattern, replacement)
  }
  for (const [prefix, replacement] of prefixes) {
    if (value.startsWith(prefix)) {
      const rest = value.slice(prefix.length)
      return replacement + localizeMessage(rest, lang)
    }
  }
  // Common mixed sentences with a known Chinese suffix
  const colon = value.indexOf('：')
  if (colon > 0) {
    const left = value.slice(0, colon)
    const right = value.slice(colon + 1)
    const rightLocalized = localizeMessage(right, lang)
    const leftLocalized = localizeMessage(left, lang)
    if (rightLocalized !== right || leftLocalized !== left) return leftLocalized + ': ' + rightLocalized
  }
  return value
}

export function localizeError(error, lang = currentLanguage()) {
  if (!error) return error
  const message = typeof error === 'string' ? error : error.message
  const translated = localizeMessage(String(message || ''), lang)
  if (translated === message) return error
  return new Error(translated)
}
