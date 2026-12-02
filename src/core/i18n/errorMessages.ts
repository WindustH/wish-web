// Localized presentation of errors, independent of the operation that failed.
import { i18n } from './index.ts';
import { errorDetail } from '../errors.ts';

type Rule = [RegExp, (...groups: string[]) => string];

const phases: Record<string, string> = { connect: '连接', 'await headers': '等待响应', 'read body': '读取响应' };
const secrets: Record<string, string> = {
  'API key': 'API 密钥',
  'refresh token': '刷新令牌',
  credential: '凭据',
  header: '请求头',
};

// What is wrong with one MCP server's configuration (server/mcp.rs), after its name.
const mcpReasons: Rule[] = [
  [/^timeout must be at least one second$/, () => '调用超时至少为 1 秒'],
  [/^a stdio server needs a command$/, () => '本地服务器需要填写命令'],
  [/^cwd must be an absolute path$/, () => '工作目录必须是绝对路径'],
  [/^url must be valid$/, () => '地址格式不正确'],
  [/^url must use http:\/\/ or https:\/\/$/, () => '地址必须以 http:// 或 https:// 开头'],
  [/^the transport sets `(.+)` itself$/, (name) => `请求头 ${name} 由连接自动设置，不能手动填写`],
  [/^set either an Authorization header or auth_provider$/, () => 'Authorization 请求头和“使用提供商的密钥”只能选一个'],
  [/^auth_provider `(.+)` does not exist$/, (id) => `用于认证的提供商 ${id} 不存在`],
];
const mcpReason = (reason: string) => {
  for (const [pattern, render] of mcpReasons) {
    const match = pattern.exec(reason);
    if (match) return render(...match.slice(1));
  }
  return reason;
};

// Wish-owned wire codes. Text may change independently of the UI copy.
const labels = new Map<string, readonly [zh: string, en: string]>([
  ['input.delivery_consumed', ['这条输入已不在队列中。', 'This input is no longer queued.']],
  [
    'request.conflict',
    [
      '当前状态不允许执行此操作，请刷新后重试。',
      'The current state does not allow this operation. Refresh and try again.',
    ],
  ],
  [
    'session.running_work',
    ['会话仍有进行中的工作，请先停止再删除。', 'Stop the active work before deleting this session.'],
  ],
  [
    'session.not_settled',
    ['会话的工作未能及时停止，请稍后重试。', 'The session work did not stop in time. Try again.'],
  ],
  [
    'session.tree_changed',
    [
      '会话的下级或权限已变化，请重新预览并确认。',
      'Session descendants or permissions changed. Review again before deleting.',
    ],
  ],
  ['session.archiving', ['会话正在归档，暂时无法执行此操作。', 'The session is being archived. Try again later.']],
  [
    'session.has_subagents',
    ['此会话有子代理，请改用归档整组。', 'This session has subagents. Archive the group instead.'],
  ],
  [
    'folder.contents_changed',
    ['文件夹内容已变化，请核对最新数量后再确认。', 'Folder contents changed. Review the new counts before confirming.'],
  ],
  ['config.changed', ['配置已在其他地方修改，请重新载入后再保存。', 'Configuration changed. Reload before saving.']],
  [
    'session.changed',
    ['会话已在其他地方修改，请重新打开会话设置后再保存。', 'Session settings changed. Reload before saving.'],
  ],
  ['library.link_is_directory', ['此路径为目录，不是文件。', 'This path is a directory, not a file.']],
  [
    'provider.model_catalog_not_configured',
    ['这个提供商没有配置模型列表路径。', 'This provider has no model catalog configured.'],
  ],
  [
    'provider.model_catalog_unsupported',
    ['这个提供商不支持列出模型。', 'This provider does not support listing models.'],
  ],
  ['browser.client_already_connected', ['另一台设备已连接此会话。', 'Another device is connected to this session.']],
]);

// Plain-text status, history and browser validations are migrated separately.
const zh: Rule[] = [
  [
    /^(?:(?:search|fetch|image|media) )?provider cannot set both credential_id and credential_ids$/,
    () => '不能同时指定单个账户和账户池。',
  ],
  [
    /^(?:(?:search|fetch|image|media) )?provider credential_ids cannot contain duplicate account (.+)$/,
    (id) => `账户池里重复添加了账户 ${id}。`,
  ],
  [
    /^(?:(?:search|fetch|image|media) provider )?pooled accounts must share the same preset$/,
    () => '账户池中的账户必须使用相同的预设。',
  ],
  [
    /(?:^|: )all accounts in (?:provider|search|fetch|image|media) pool are cooling down; retry after (\d+)s$/,
    (secs) => `此服务的所有账户均在冷却，请在 ${secs} 秒后重试。`,
  ],
  [
    /^folder contains a busy session: (.+)$/,
    (id) => `会话 ${id} 正在使用中。请等待运行和文件写入结束，关闭会话终端或浏览器后重试。`,
  ],
  [/^two packages are already being prepared$/, () => '已有两个打包任务，请稍后重试。'],
  [
    /^close the terminal or browser and wait for running tools before archiving$/,
    () => '请先关闭该会话的终端和浏览器，并等待后台工具结束。',
  ],
  [/^files are being added to this session$/, () => '文件正在写入，请稍后重试。'],
  [/^interrupt and wait for the session before deleting or packaging$/, () => '请先等待会话结束，或中止后再试。'],
  [/^export exceeds 4 GiB$/, () => '导出包超过 4 GiB 上限。'],
  [/^terminal\.font_size must be between 8 and 32$/, () => '终端字号需要在 8 到 32 之间。'],
  [/^terminal\.session_name must be at most 128 bytes.*$/, () => '终端会话名不能超过 128 字节，也不能包含控制字符。'],
  [/^terminal\.session_name cannot start.*$/, () => '终端会话名不能以短横线开头，也不能使用复用器命令名。'],
  [/^terminal\.colors must use.*$/, () => '请使用有效的终端颜色名称和 #RRGGBB 颜色值。'],
  [
    /^(?:terminal\.shell must.*|the selected terminal shell is not executable)$/,
    () => '请填写已安装且可执行的 Shell 绝对路径。',
  ],
  [/^too many open terminals.*$/, () => '已达到 16 个运行终端的上限，请先关闭不再使用的终端。'],
  [/^too many pending terminal connections$/, () => '待连接终端过多，请稍后重试。'],
  [/^terminal size must.*$/, () => '终端窗口需要为 2–500 列、2–300 行。'],
  [/^terminal input exceeds 32 KiB$/, () => '单次终端输入不能超过 32 KiB。'],
  [/^terminal input is busy$/, () => '终端正在处理输入，请稍后继续。'],
  [/^terminal input writer closed.*$/, () => '终端输入通道已关闭；为避免重复执行，不会自动重发输入。'],
  [/^(?:media|image) service requires an account$/, () => '请先为此服务关联账户。'],
  [/^invalid (?:image|media) provider order$/, () => '服务优先顺序无效，请检查重复或已删除的服务。'],
  [/^provider belongs to a different media category$/, () => '此供应商不支持当前媒体类别。'],
  [/^invalid media model ID$/, () => '模型 ID 不能为空，且不能超过 200 个字符。'],
  [/^unsupported ASR model$/, () => '不支持此语音转写模型。'],
  [/^account type is incompatible with this media provider$/, () => '账户类型与此媒体供应商不匹配。'],
  [/^ASR defaults are specified per tool call$/, () => '语音转写参数应在调用工具时指定。'],
  [/^image count must be between 1 and 8$/, () => '图片数量必须在 1 到 8 之间。'],
  [/^image parameter (.+) is managed by Wish$/, (name) => `参数 ${name} 由 Wish 管理，不能覆盖。`],
  [
    /^ChatGPT subscription credentials cannot be used as an image API key$/,
    () => 'ChatGPT 订阅凭据不能作为图片 API 密钥使用。',
  ],

  [/^Attachment is unavailable.*$/, () => '附件无法读取，可能已被清理，请重新添加。'],
  [/^Attachment exceeds size limit.*$/, () => '附件超过大小限制，请选择较小的文件。'],
  [/^Too many attachments.*$/, () => '附件数量超过限制，请移除部分附件。'],
  [/^Invalid attachment kind.*$/, () => '不支持此附件类型。'],
  [/^Provider is unavailable.*$/, () => '提供商不可用，请检查配置与连接。'],
  // Configuration saves (server/configuration.rs, server/config.rs).
  [
    /^redacted (API key|refresh token|credential|header) has no stored value$/,
    (kind) => `${secrets[kind] ?? kind}显示为已隐藏，但服务器上没有保存它的值，请重新填写。`,
  ],
  [
    /^listen, data_dir, bearer_token_env, web_dir and allowed_hosts are startup settings; edit the file and restart$/,
    () => 'listen、data_dir、bearer_token_env、web_dir 和 allowed_hosts 是启动参数，请直接编辑配置文件并重启服务。',
  ],
  [/^default provider does not exist$/, () => '默认模型所属的提供商不存在，请重新选择默认模型。'],
  [/^default cwd must be absolute$/, () => '默认工作目录必须是绝对路径。'],
  [/^shell program must be an absolute path$/, () => 'Shell 程序必须填写绝对路径。'],
  [/^shell program (.+) is not an executable file$/, (path) => `Shell 程序 ${path} 不是可执行文件。`],
  [
    /^shell environment names must start with a letter or underscore and contain only letters, digits and underscores$/,
    () => '环境变量名只能包含英文字母、数字和下划线，且不能以数字开头。',
  ],
  [/^shell environment names starting with WISH_ are reserved$/, () => 'WISH_ 开头的环境变量由 Wish 管理，不能覆盖。'],
  [/^shell environment values cannot contain NUL$/, () => '环境变量值不能包含空字符（NUL）。'],
  [
    /^redacted shell env value `(.+)` has no stored value$/,
    (name) => `变量 ${name} 没有可保留的已存值，请重新填写；若修改了变量名，也需要填写对应的值。`,
  ],
  [/^Too many active website previews$/, () => '打开的网站预览过多，请先关闭一些预览。'],
  [/^Enter a local HTTP or HTTPS URL$/, () => '请输入本机 HTTP 或 HTTPS 网址。'],
  [
    /^Use an HTTP\(S\) URL on localhost or a loopback address$/,
    () => '请输入使用 localhost 或回环地址的 HTTP 或 HTTPS 网址。',
  ],
  [/^Invalid website name$/, () => '网站名称无效。'],
  [/^browser_executable must be an absolute executable path$/, () => '请输入浏览器可执行文件的绝对路径。'],
  [/^manual proxy requires a URL$/, () => '手动代理需要填写代理地址。'],
  [/^proxy URL must be valid$/, () => '代理地址格式不正确。'],
  [
    /^manual proxy URL must use http:\/\/, https:\/\/, socks5:\/\/ or socks5h:\/\/$/,
    () => '代理地址必须以 HTTP、HTTPS、SOCKS5 或 SOCKS5H 开头。',
  ],
  [/^manual proxy URL must use http:\/\/ or https:\/\/$/, () => '代理地址必须以 http:// 或 https:// 开头。'],
  [
    /^put proxy credentials in the username and password fields, not the URL$/,
    () => '请把代理账号填写在用户名和密码中，不要写在代理地址里。',
  ],
  [/^proxy username is required when password is set$/, () => '填写代理密码时也需要填写用户名。'],
  [/^environment variable (\S+) is missing$/, (name) => `服务器上没有环境变量 ${name}。`],
  [/^environment variable (\S+) is empty$/, (name) => `服务器上的环境变量 ${name} 为空。`],
  [
    /^invalid compaction configuration: require 0 < target_tokens < trigger_tokens and segment_tokens > 0$/,
    () => '上下文压缩设置无效：压缩后的目标 Token 数必须大于 0 且小于触发压缩的 Token 数，分段摘要阈值必须大于 0。',
  ],
  [
    /^invalid compaction configuration: bytes_per_token must be finite and positive$/,
    () => '上下文压缩设置无效：bytes_per_token 必须是正数。',
  ],
  // Provider validation (server/provider.rs and the protocol layer).
  [/^unknown provider preset: (.+)$/, (id) => `未知的提供商预设：${id}`],
  [/^unknown credential: (.+)$/, (field) => `未知的凭据字段：${field}`],
  [/^unknown token-count protocol$/, () => '未知的 Token 计数协议。'],
  [/^unknown compaction protocol$/, () => '未知的上游压缩协议。'],
  [/^unknown model-use protocol: (.+)$/, (name) => `未知的模型协议：${name}`],
  [/^request build failed: unknown model list protocol `(.+)`$/, (id) => `未知的模型列表协议：${id}`],
  [/^request build failed: unknown account protocol `(.+)`$/, (id) => `未知的账户协议：${id}`],
  [
    /^request build failed: outbound base URL `(.*)` is not an absolute http\(s\) URL$/,
    (url) => `服务地址 ${url || '（空）'} 不是完整的 http:// 或 https:// 地址。`,
  ],
  [/^request build failed: outbound path is empty$/, () => '请求路径不能为空。'],
  [/^request build failed: proxy (\S+): (.+)$/, (url, reason) => `代理 ${url} 无法使用：${reason}`],
  [/^request build failed: client build failed: (.+)$/, (reason) => `无法创建网络客户端：${reason}`],
  [/^request build failed: this call needs the `(.+)` credential$/, (field) => `缺少凭据 ${field}。`],
  [/^request build failed: (.+)$/, (reason) => `无法构造请求：${reason}`],
  [/^unsupported token counting on `(.+?)`: .+$/, (id) => `Token 计数协议 ${id} 不适用于这个提供商的模型协议或部署。`],
  [
    /^unsupported upstream compaction on `(.+?)`: .+$/,
    (id) => `上游压缩协议 ${id} 不适用于这个提供商的模型协议或部署。`,
  ],
  [/^unsupported model list on `(.+?)`: .+$/, (id) => `${id} 不提供模型列表。`],
  [/^unsupported (.+?) on `(.+?)`: (.+)$/, (feature, id, reason) => `${id} 不支持 ${feature}：${reason}`],
  // Per-session settings.
  [
    /^only model(?:, reasoning and output limit| and reasoning settings) can change while running$/,
    () => '会话运行时只能修改模型、思考强度和输出上限，请等本轮运行结束后再保存这些设置。',
  ],
  [/^session is running$/, () => '会话正在运行，请等本轮运行结束后再试。'],
  [/^this session has no shell tool$/, () => '这个会话没有启用 Shell 工具。'],
  [/^could not start the shell: (.+)$/s, (reason) => `无法启动 Shell：${reason}`],
  // Answers to ask_user (tool/ask_user.rs).
  [/^the question is no longer open$/, () => '这个提问已经结束，不再接收回答。'],
  [/^the question is already answered$/, () => '这个提问已经回答过了。'],
  [/^answer at least one question, or skip the form$/, () => '请至少回答一个问题，或者选择跳过。'],
  [/^answer (\d+): (.+)$/, (index, reason) => `第 ${index} 个问题的回答无效：${reason}`],
  // MCP servers (server/mcp.rs, mcp.rs).
  [
    /^MCP server name `(.+)` may only use letters, digits, `-` and `_`$/,
    (id) => `MCP 服务器名称 ${id} 只能使用字母、数字、- 和 _。`,
  ],
  [/^MCP server `(.+?)`: (.+)$/, (id, reason) => `MCP 服务器 ${id}：${mcpReason(reason)}。`],
  [
    /^redacted MCP (env|headers) value `(.+)` has no stored value$/,
    (field, name) =>
      `MCP ${field === 'env' ? '环境变量' : '请求头'} ${name} 显示为已隐藏，但服务器上没有保存它的值，请重新填写。`,
  ],
  [/^no MCP server `(.+)`$/, (id) => `没有名为 ${id} 的 MCP 服务器。`],
  [/^provider `(.+)` is not available$/, (id) => `提供商 ${id} 不可用，无法借用它的密钥。`],
  [/^could not start `(.+?)`: (.+)$/s, (command, reason) => `无法启动 ${command}：${reason}`],
  [/^the server failed to start: (.+)$/s, (reason) => `服务器启动失败：${reason}`],
  [
    /^the server did not finish starting within (\d+) seconds(.*)$/s,
    (seconds, rest) => `服务器在 ${seconds} 秒内没有完成启动。${rest}`,
  ],
  [/^could not connect: (.+)$/s, (reason) => `无法连接：${reason}`],
  [
    /^the server did not answer the handshake within (\d+) seconds$/,
    (seconds) => `服务器在 ${seconds} 秒内没有回应握手。`,
  ],
  [/^listing the tools failed: (.+)$/s, (reason) => `读取工具列表失败：${reason}`],
  // Search providers (server/search.rs).
  [/^search order names unknown provider (.+)$/, (id) => `搜索顺序里的 ${id} 不存在。`],
  [/^search order names (.+) twice$/, (id) => `搜索顺序里 ${id} 出现了两次。`],
  [/^search provider (.+?): unknown preset (.+)$/, (id, preset) => `搜索提供商 ${id} 的预设 ${preset} 不存在。`],
  [
    /^search provider (.+?) borrows missing provider (.+)$/,
    (id, lender) => `搜索提供商 ${id} 借用的模型提供商 ${lender} 不存在。`,
  ],
  [
    /^search provider (.+?) cannot borrow (.+?): (.+?) comes only with (.+)$/,
    (id, lender, _preset, lenders) => `搜索提供商 ${id} 不能借用 ${lender}：它只随 ${lenders} 附带。`,
  ],
  [
    /^search provider (.+?) borrows (.+?)'s account and takes no key of its own$/,
    (id, lender) => `搜索提供商 ${id} 借用 ${lender} 的账户，不能再填自己的密钥。`,
  ],
  [
    /^search provider (.+?): (.+?) has no account to borrow$/,
    (id) => `搜索提供商 ${id} 不是订阅附带的搜索，不能借用模型提供商的账户。`,
  ],
  [
    /^search provider (.+?): (.+?) needs the model provider it comes with$/,
    (id) => `搜索提供商 ${id} 需要选择它所属的模型提供商。`,
  ],
  [/^search provider (.+?) needs an API key$/, (id) => `搜索提供商 ${id} 需要填写 API Key。`],
  [/^search provider (.+?) needs the address of its service$/, (id) => `搜索提供商 ${id} 需要填写服务地址。`],
  [
    /^search provider (.+?): the address must start with http:\/\/ or https:\/\/$/,
    (id) => `搜索提供商 ${id} 的地址必须以 http:// 或 https:// 开头。`,
  ],
  [
    /^redacted search provider key `(.+)` has no stored value$/,
    (id) => `搜索提供商 ${id} 的密钥显示为已隐藏，但服务器上没有保存它的值，请重新填写。`,
  ],
  [
    /^redacted search header `(.+)` has no stored value$/,
    (name) => `搜索请求头 ${name} 显示为已隐藏，但服务器上没有保存它的值，请重新填写。`,
  ],
  [/^switched off$/, () => '已停用。'],
  [/^its model provider (.+) no longer exists$/, (id) => `它借用的模型提供商 ${id} 已不存在。`],
  [/^its model provider (.+) is off$/, (id) => `它借用的模型提供商 ${id} 已停用。`],
  [/^its model provider (.+) is not signed in$/, (id) => `它借用的模型提供商 ${id} 还没有登录或填写密钥。`],
  [/^it has no API key$/, () => '还没有填写 API Key。'],
  [/^no answer within (\d+) seconds$/, (seconds) => `${seconds} 秒内没有响应。`],
  // Model catalog and runtime failures.
  [
    /^session provider '(.+)' is unavailable; select an enabled provider and model for this session$/,
    (id) => `此会话的提供商「${id}」已移除或停用。请为会话选择一个已启用的提供商和模型。`,
  ],
  [/^server is shutting down$/, () => '服务正在关闭，请稍后重试。'],
  [/^not found$/, () => '请求的内容不存在。'],
  [/^unauthorized$/, () => '未通过身份验证，请检查访问令牌。'],
  [/^malformed upstream payload: (.+)$/s, (reason) => `上游返回的数据无法解析：${reason}`],
  [/^upstream error \((.+?)\): (.+)$/s, (code, message) => `上游服务返回错误（${code}）：${message}`],
  [/^upstream error: (.+)$/s, (message) => `上游服务返回错误：${message}`],
  [
    /^transport failed: (connect|await headers|read body): (.+)$/s,
    (phase, message) => `网络请求失败（${phases[phase] ?? phase}）：${message}`,
  ],
  [
    /^credential renewal needed: the material expired at (.+)$/,
    (time) => `凭据已于 ${time} 过期，请重新登录或更新凭据。`,
  ],
  // ChatGPT sign-in (server/codex_login.rs).
  [/^provider is not an OpenAI Codex preset$/, () => '这个提供商不是 OpenAI Codex 预设。'],
  [/^configuration kept changing during Codex login$/, () => '登录期间配置一直在变化，请重试。'],
  [/^ChatGPT login is available only for the Codex preset$/, () => '只有 Codex 预设支持通过 ChatGPT 登录。'],
  [/^start a ChatGPT login before submitting its redirect URL$/, () => '请先开始 ChatGPT 登录，再提交授权链接。'],
  [/^ChatGPT login expired or is no longer pending; start again$/, () => 'ChatGPT 登录已过期或已结束，请重新开始。'],
  [/^paste the complete redirect URL from the browser$/, () => '请粘贴浏览器地址栏中的完整授权链接。'],
  [/^redirect URL does not match this login attempt$/, () => '授权链接与本次登录不匹配。'],
  [/^redirect URL has duplicate (state|code)$/, (name) => `授权链接中的 ${name} 参数重复。`],
  [/^authorization state did not match$/, () => '授权状态不匹配，请重新登录。'],
  [/^redirect URL contains no authorization code$/, () => '授权链接中没有授权码。'],
  [/^login attempt is no longer pending$/, () => '本次登录已经结束。'],
  [/^login attempt was replaced$/, () => '本次登录已被新的登录取代。'],
  [/^Codex login callback ports 1455 and 1457 are unavailable$/, () => 'Codex 登录回调端口 1455 和 1457 都已被占用。'],
  [/^ChatGPT token exchange returned HTTP (\d+)$/, (status) => `ChatGPT 令牌交换失败（HTTP ${status}）。`],
  [/^ChatGPT login did not return a Codex account ID$/, () => 'ChatGPT 登录没有返回 Codex 账户 ID。'],
  [/^access_denied$/, () => '授权已被拒绝。'],
  [
    /^Account credentials expired\. Resume to use refreshed credentials; sign in again if renewal fails\.$/,
    () => '账户凭据已过期。可继续会话以使用更新后的凭据；如果续期失败，请重新登录账户。',
  ],
  // Configuration shape errors reported by serde.
  [/^missing field `(.+)`$/, (field) => `缺少必填字段 ${field}。`],
  [/^unknown field `(.+?)`, (?:expected .+|there are no fields)$/, (field) => `不支持的字段 ${field}。`],
  [
    /^unknown variant `(.*?)`, expected (?:one of )?(.+)$/,
    (value, expected) =>
      `无效的选项 ${value || '（空）'}，可选值：${expected.replaceAll('`', '').replaceAll(', ', '、')}`,
  ],
  [
    /^invalid type: string "", expected (?:u8|u16|u32|u64|usize|i32|i64|f32|f64|.*integer.*|.*number.*)$/,
    () => '数字不能为空。',
  ],
  [/^invalid type: (.+), expected (.+)$/, (actual, expected) => `类型不正确：需要 ${expected}，实际是 ${actual}。`],
  [/^invalid value: (.+), expected (.+)$/, (actual, expected) => `取值无效：${actual}，需要 ${expected}。`],
  [/^duplicate field `(.+)`$/, (field) => `字段 ${field} 重复。`],
  // Checks made in the browser before saving.
  [/^Choose an existing provider before selecting a model\.$/, () => '请先选择一个已存在的提供商，再选择模型。'],
  [
    /^Model ID "(.+)" is unavailable for provider "(.+)"\. Use the exact upstream ID\.$/,
    (model, provider) => `提供商 ${provider} 没有模型 ${model}，请使用上游的准确模型 ID。`,
  ],
  [/^Model catalog repeated a cursor: (.+)$/, (id) => `${id} 的模型目录分页出现重复，无法读完。`],
  [/^request timed out$/, () => '请求超时，请稍后重试。'],
  [
    /^(?:Failed to construct 'URL': Invalid URL|URL constructor: .+ is not a valid URL\.|The string did not match the expected pattern\.)$/,
    () => '服务地址格式不正确，请填写完整的 http:// 或 https:// 地址。',
  ],
  [
    /^(?:Failed to fetch|NetworkError when attempting to fetch resource\.|Load failed)$/,
    () => '无法连接到服务，请检查网络或服务是否在运行。',
  ],
];

/** Localized text plus the original message when the two differ. */
export function describeError(error: unknown): { message: string; original?: string } {
  const value = error as { code?: unknown; error?: unknown } | null | undefined;
  const source = (typeof value?.error === 'string' ? value.error : errorDetail(error)).trim();
  if (typeof value?.code === 'string') {
    const known = labels.get(value.code);
    const message =
      known?.[i18n.locale.value === 'zh' ? 0 : 1] ?? (i18n.locale.value === 'zh' ? source : sentence(source));
    return message !== source && source ? { message, original: source } : { message };
  }
  if (i18n.locale.value !== 'zh') return { message: sentence(source) };
  if (error instanceof SyntaxError) return { message: 'JSON 格式不正确，请检查括号、引号和逗号。', original: source };
  for (const [pattern, render] of zh) {
    const match = pattern.exec(source);
    if (match) return { message: render(...match.slice(1)), original: source };
  }
  return { message: source };
}

function sentence(text: string) {
  if (!text) return text;
  const head = text[0]!.toUpperCase() + text.slice(1);
  return /[.!?。！？)]$/.test(head) ? head : `${head}.`;
}
