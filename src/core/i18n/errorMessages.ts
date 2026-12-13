// Localized presentation of errors, independent of the operation that failed.
import { i18n } from './index.ts';
import { mcpReadMessage } from './mcpReadMessages.ts';
import { errorDetail, SESSION_PROVIDER_UNAVAILABLE } from '../errors.ts';

const signInFailed = ['登录未完成，请重试。', 'Sign-in did not complete. Try again.'] as const;

// Wish-owned wire codes. Text may change independently of the UI copy.
const labels = new Map<string, readonly [zh: string, en: string]>([
  [
    'archive.workspace_unsupported',
    [
      '工作区中有符号链接或特殊文件。为避免丢失文件，已停止归档。请先移走这些条目。',
      'Archive stopped to avoid data loss. Move symlinks or special files out of the workspace first.',
    ],
  ],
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
  [
    'session.instructions_legacy_ambiguous',
    [
      '旧提示词的来源无法确认，原会话保持不变。',
      'The source of the legacy instructions cannot be confirmed. The session was not changed.',
    ],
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
  ['request.invalid', ['请求参数无效，请检查后重试。', 'Check the request and try again.']],
  ['request.not_found', ['请求的内容不存在。', 'The requested item was not found.']],
  ['auth.unauthorized', ['未通过身份验证，请检查访问令牌。', 'Check the access token and try again.']],
  ['auth.forbidden', ['没有执行此操作的权限。', 'You do not have permission for this operation.']],
  ['request.unsupported', ['服务器不支持此操作。', 'The server does not support this operation.']],
  ['upstream.timeout', ['请求超时，请稍后重试。', 'The request timed out. Try again.']],
  ['request.rejected', ['服务拒绝了此请求。', 'The service rejected the request.']],
  ['server.shutting_down', ['服务正在关闭，请稍后重试。', 'The server is shutting down. Try again later.']],
  ['server.internal', ['服务器未能完成请求，请稍后重试。', 'The server could not complete the request. Try again.']],
  [
    'operation.outcome_unknown',
    ['操作可能已经生效，请先核对状态再重试。', 'The operation may have taken effect. Check the state before retrying.'],
  ],
  [
    'upstream.request_invalid',
    ['请求不符合上游协议，请检查设置。', 'The request does not match the upstream protocol. Check the settings.'],
  ],
  ['upstream.failed', ['上游服务未能完成请求。', 'The upstream service could not complete the request.']],
  ['upstream.malformed', ['上游服务返回的响应无法读取。', 'Could not read the upstream response.']],
  ['upstream.transport', ['与上游服务的连接中断。', 'The connection to the upstream service was interrupted.']],
  [
    'upstream.unsupported',
    ['所选上游不支持此项功能。', 'The selected upstream service does not support this feature.'],
  ],
  [
    'archive.package_limit',
    ['已经有打包任务在运行，请稍后重试。', 'Packages are already being prepared. Try again later.'],
  ],
  [
    'archive.running_work',
    [
      '请先关闭此会话的终端和浏览器，并等待后台工具结束。',
      'Close the terminal and browser, and wait for background tools to finish.',
    ],
  ],
  ['archive.export_too_large', ['导出包超过 4 GiB 上限。', 'The archive exceeds the 4 GiB export limit.']],
  [
    'folder.busy_session',
    [
      '文件夹内有会话正在使用，请等待运行和文件写入结束，并关闭其终端或浏览器。',
      'A session in this folder is busy. Wait for its work and uploads to finish, and close its terminal or browser.',
    ],
  ],
  [
    'session.files_pending',
    ['此会话仍在写入文件，请稍后重试。', 'Files are still being added to the session. Try again later.'],
  ],
  [
    'session.running',
    ['请先等待会话结束，或中止后再试。', 'Wait for the session to finish or interrupt it before trying again.'],
  ],
  [
    'session.tree_host_required',
    ['只有宿主管理者可以永久删除会话及其下级。', 'Only the host administrator can permanently delete a session tree.'],
  ],
  [
    'session.settings_locked',
    [
      '会话运行期间只能修改模型、推理强度和输出限制。',
      'Only the model, reasoning effort, and output limit can change during a run.',
    ],
  ],
  [
    SESSION_PROVIDER_UNAVAILABLE,
    [
      '当前提供商不可用，请重新选择已启用的提供商和模型。',
      'The current provider is unavailable. Choose an enabled provider and model.',
    ],
  ],
  ['website.url_invalid', ['请输入本机 HTTP 或 HTTPS 网址。', 'Enter a local HTTP or HTTPS URL.']],
  [
    'website.local_address_required',
    [
      '请输入使用 localhost 或回环地址的 HTTP 或 HTTPS 网址。',
      'Use localhost or a loopback address for the HTTP(S) URL.',
    ],
  ],
  [
    'website.preview_limit',
    ['打开的网站预览过多，请先关闭一些预览。', 'Close an unused website preview before opening another.'],
  ],
  ['question.invalid_answer', ['答案格式无效，请检查填写内容。', 'Check the answer format and try again.']],
  ['question.empty_answer', ['请填写答案。', 'Enter an answer.']],
  ['question.closed', ['此问答已关闭。', 'This question is no longer open.']],
  ['question.already_answered', ['此问题已经回答。', 'This question has already been answered.']],
  [
    'account.binding_conflict',
    ['不能同时指定单个账户和账户池。', 'Set either a single account or an account pool, not both.'],
  ],
  ['account.pool_duplicate', ['账户池中有重复的账户。', 'An account is repeated in the pool.']],
  ['account.pool_incompatible', ['账户池中的账户必须使用相同的预设。', 'Use accounts with the same preset in a pool.']],
  [
    'account.pool_cooling_down',
    ['此服务的所有账户均在冷却，请稍后重试。', 'All accounts in this pool are cooling down. Try again later.'],
  ],
  [
    'config.env_missing',
    ['服务器上未设置所需的环境变量，请检查配置。', 'Set the required environment variable on the server.'],
  ],
  [
    'config.env_empty',
    ['服务器上的所需环境变量为空，请重新设置。', 'The required environment variable on the server is empty.'],
  ],
  ['config.compaction_invalid', ['上下文压缩设置无效，请检查配置。', 'Check the context compaction settings.']],
  [
    'media.invalid_order',
    ['服务优先顺序无效，请检查重复或已删除的服务。', 'Check the service order for duplicate or missing entries.'],
  ],
  ['media.account_required', ['请先为此服务关联账户。', 'Link an account to this service.']],
  ['media.category_mismatch', ['此供应商不支持当前媒体类别。', 'This provider does not support this media category.']],
  ['media.invalid_model', ['此服务的模型 ID 无效，请检查设置。', 'Check the model ID for this service.']],
  [
    'media.account_incompatible',
    ['账户类型与此媒体供应商不匹配。', 'The account type is incompatible with this media provider.'],
  ],
  ['media.invalid_parameters', ['生成参数无效，请检查填写内容。', 'Check the generation parameters.']],
  ['media.image_count', ['图片数量超出范围，请减少数量。', 'The image count is out of range.']],
  ['media.managed_parameter', ['不能覆盖由 Wish 管理的生成参数。', 'Do not override parameters managed by Wish.']],
  [
    'media.status_failed',
    ['无法查询媒体任务状态，请稍后重试。', 'Could not read the media job status. Try again later.'],
  ],
  ['media.generation_failed', ['上游生成失败或已取消。', 'Upstream generation failed or was cancelled.']],
  [
    'media.download_failed',
    [
      '下载失败。查询任务进度可以继续下载，无需重新生成。',
      'Download failed. Check job status to resume downloading without regenerating.',
    ],
  ],
  [
    'terminal.invalid_shell',
    ['请填写已安装且可执行的 Shell 绝对路径。', 'Enter the absolute path to an installed shell executable.'],
  ],
  ['proxy.url_required', ['手动代理需要填写代理地址。', 'Enter a URL for the manual proxy.']],
  ['proxy.url_invalid', ['代理地址格式不正确。', 'Enter a valid proxy URL.']],
  [
    'proxy.url_scheme',
    ['代理地址必须以 HTTP、HTTPS、SOCKS5 或 SOCKS5H 开头。', 'Use an HTTP, HTTPS, SOCKS5, or SOCKS5H proxy URL.'],
  ],
  [
    'proxy.url_credentials',
    [
      '请把代理账号填写在用户名和密码中，不要写在代理地址里。',
      'Enter proxy credentials in their own fields, not in the URL.',
    ],
  ],
  ['proxy.username_required', ['填写代理密码时也需要填写用户名。', 'Enter a username when using a proxy password.']],
  [
    'config.invalid_document',
    ['配置格式无效，请检查字段、类型和取值。', 'Check the configuration field names, types, and values.'],
  ],
  ['config.invalid_field', ['配置中有无效的字段，请检查后重试。', 'Check the configuration fields and try again.']],
  [
    'config.restart_required',
    [
      '这些设置只能在启动时读取，请编辑配置文件并重启服务。',
      'Edit these startup settings in the configuration file and restart.',
    ],
  ],
  [
    'config.secret_missing',
    ['服务器上没有可保留的凭据，请重新填写。', 'The server has no stored value for this secret. Enter it again.'],
  ],
  ['login.preset_mismatch', ['此提供商不支持这种登录方式。', 'This provider does not support this sign-in method.']],
  ['login.not_started', ['请先开始登录，再提交授权链接。', 'Start sign-in before submitting the authorization URL.']],
  ['login.not_pending', ['本次登录已过期或已结束，请重新开始。', 'This sign-in has ended or expired. Start again.']],
  [
    'login.invalid_redirect',
    ['请粘贴浏览器地址栏中的完整授权链接。', 'Paste the complete authorization URL from the browser.'],
  ],
  ['login.redirect_mismatch', ['授权链接与本次登录不匹配。', 'The authorization URL does not match this sign-in.']],
  ['login.duplicate_parameter', ['授权链接中的参数重复。', 'A parameter in the authorization URL is repeated.']],
  ['login.state_mismatch', ['授权状态不匹配，请重新登录。', 'The authorization state did not match. Start again.']],
  ['login.missing_code', ['授权链接中没有授权码。', 'The authorization URL has no code.']],
  [
    'login.attempt_replaced',
    ['本次登录已取消或被新的登录取代。', 'This sign-in was cancelled or replaced by a newer attempt.'],
  ],
  [
    'login.callback_ports_unavailable',
    ['登录回调端口不可用，请检查后重试。', 'The sign-in callback ports are unavailable. Check and try again.'],
  ],
  ['login.token_exchange_failed', ['登录时令牌交换失败，请重试。', 'The token exchange failed. Try signing in again.']],
  ['login.account_id_missing', ['登录没有返回账户 ID。', 'Sign-in did not return an account ID.']],
  ['login.declined', ['授权已被拒绝。', 'Authorization was declined.']],
  [
    'login.account_ineligible',
    [
      '此 Google 账号无法使用 Antigravity，请检查账号权限。',
      'This Google account cannot use Antigravity. Check its access.',
    ],
  ],
  [
    'login.project_required',
    [
      '请在账号设置中填写 Google Cloud 项目 ID，再重新登录。',
      'Enter a Google Cloud project ID in the account settings, then sign in again.',
    ],
  ],
  [
    'login.enrollment_failed',
    ['Google 账号设置未完成，请重新登录。', 'Google account setup did not finish. Sign in again.'],
  ],
  ['login.enrollment_timeout', ['Google 账号设置超时，请重新登录。', 'Google account setup timed out. Sign in again.']],
  ['login.failed', signInFailed],
  ['mcp.not_found', ['没有找到 MCP 服务器。', 'The MCP server was not found.']],
  [
    'mcp.connect_failed',
    ['无法连接 MCP 服务器，请检查设置。', 'Could not connect to the MCP server. Check its settings.'],
  ],
  ['mcp.rejected', ['MCP 服务器拒绝了请求。', 'The MCP server rejected the request.']],
  [
    'mcp.outcome_unknown',
    [
      'MCP 操作结果未知，请勿直接重试有副作用的操作。',
      'The MCP outcome is unknown. Check before retrying an operation with side effects.',
    ],
  ],
  [
    'search.searxng_forbidden',
    [
      'SearXNG 拒绝了请求，请检查服务是否允许 JSON 输出。',
      'SearXNG rejected the request. Check whether the service allows JSON responses.',
    ],
  ],
  [
    'run.tool_outcome_unknown',
    ['上一次操作可能已执行，请先核实结果。', 'The last operation may have taken effect. Check its result first.'],
  ],
  [
    'fetch.check_failed',
    [
      '网页读取服务未能通过检查，请检查设置。',
      'The page-reading service could not complete the check. Check its settings.',
    ],
  ],
  ['shell.disabled', ['此会话的 Shell 已禁用。', 'The shell is disabled for this session.']],
  [
    'shell.start_failed',
    ['无法启动会话的 Shell，请检查设置。', 'Could not start the session shell. Check its settings.'],
  ],
  ['search.disabled', ['此搜索提供商已停用。', 'This search provider is disabled.']],
  ['search.no_available_account', ['没有可用的搜索账户。', 'No search account is available.']],
  [
    'search.account_missing',
    ['借用的模型提供商已不存在。', 'The model provider supplying the search account is missing.'],
  ],
  [
    'search.account_disabled',
    ['借用的模型提供商已停用。', 'The model provider supplying the search account is disabled.'],
  ],
  [
    'search.account_signed_out',
    ['借用的模型提供商还没有登录或填写密钥。', 'Sign in to the model provider supplying the search account.'],
  ],
  ['search.api_key_required', ['请填写搜索提供商的 API Key。', 'Enter an API key for this search provider.']],
  [
    'terminal.invalid_size',
    ['终端窗口需要为 2–500 列、2–300 行。', 'Use a terminal size of 2–500 columns and 2–300 rows.'],
  ],
  ['terminal.input_limit', ['单次终端输入不能超过 32 KiB。', 'Terminal input cannot exceed 32 KiB per message.']],
  ['terminal.input_busy', ['终端正在处理输入，请稍后继续。', 'The terminal is handling input. Wait and try again.']],
  [
    'terminal.input_writer_closed',
    [
      '终端输入通道已关闭；为避免重复执行，不会自动重发输入。',
      'The terminal input channel closed. Input is not resent automatically.',
    ],
  ],
  [
    'terminal.open_limit',
    ['打开的终端过多，请关闭不再使用的终端。', 'Close an unused terminal before opening another.'],
  ],
  [
    'terminal.pending_limit',
    ['正在连接的终端过多，请稍后重试。', 'Too many terminal connections are pending. Try again later.'],
  ],
  ['terminal.invalid_input', ['终端输入格式无效。', 'The terminal input is invalid.']],
  ['terminal.read_failed', ['无法读取终端输出。', 'Could not read terminal output.']],
  ['terminal.wait_failed', ['无法读取终端进程的退出状态。', 'Could not read the terminal process exit status.']],
  [
    'web.attachment_unavailable',
    ['附件无法读取，请移除或重新添加原始文件。', 'Remove the unavailable attachment or add the original file again.'],
  ],
  ['web.attachment_too_large', ['附件超过大小限制，请选择较小的文件。', 'Choose a smaller file for the attachment.']],
  ['web.attachment_kind', ['不支持此附件类型。', 'This attachment type is unsupported.']],
  ['web.attachment_count', ['附件过多，请移除部分附件。', 'Remove some attachments before sending.']],
  ['web.ask_failed', ['模型未能完成请求。', 'The model request failed.']],
  ['terminal.failure', ['终端连接失败。', 'The terminal connection failed.']],
  [
    'web.network',
    ['无法连接到服务，请检查网络或服务是否在运行。', 'Could not reach the service. Check the network and the server.'],
  ],
  ['web.timeout', ['请求超时，请稍后重试。', 'The request timed out. Try again.']],
  [
    'web.model_provider_required',
    ['请先选择一个已存在的提供商，再选择模型。', 'Choose an existing provider before selecting a model.'],
  ],
  [
    'web.model_unavailable',
    [
      '该提供商没有此模型，请使用上游的准确模型 ID。',
      'The model is unavailable for this provider. Use the exact upstream ID.',
    ],
  ],
  [
    'web.catalog_cursor_repeated',
    ['模型目录分页出现重复，无法读完。', 'The model catalog repeated a cursor. The catalog could not be read.'],
  ],
  [
    'upstream.credential_expired',
    [
      '账户凭据已过期。可继续会话以使用更新后的凭据；如果续期失败，请重新登录账户。',
      'Account credentials expired. Resume to use refreshed credentials; sign in again if renewal fails.',
    ],
  ],
]);

// An allowlist of server-owned field/reason pairs; no paths, values, or secrets are interpolated.
const fields = new Map<string, readonly [zh: string, en: string]>([
  ['accounts.credentials/unknown_field', ['此账户凭据字段不受支持。', 'This account credential field is unsupported.']],
  [
    'providers.credentials/unknown_field',
    ['此提供商凭据字段不受支持。', 'This provider credential field is unsupported.'],
  ],
  ['providers.preset/not_found', ['请选择可用的提供商预设。', 'Choose an available provider preset.']],
  ['providers.protocol/unknown_protocol', ['请选择受支持的模型协议。', 'Choose a supported model protocol.']],
  [
    'providers.token_count/unknown_protocol',
    ['请选择受支持的 Token 计数协议。', 'Choose a supported token-count protocol.'],
  ],
  [
    'providers.compaction/unknown_protocol',
    ['请选择受支持的上下文压缩协议。', 'Choose a supported compaction protocol.'],
  ],
  [
    'providers.model_list/unknown_protocol',
    ['请选择受支持的模型目录协议。', 'Choose a supported model-list protocol.'],
  ],
  [
    'providers.account_state/unknown_protocol',
    ['请选择受支持的账户状态协议。', 'Choose a supported account-status protocol.'],
  ],
  ['providers.base_url/invalid_url', ['请为提供商填写有效的 Base URL。', 'Enter a valid provider base URL.']],
  ['providers.path/required', ['请填写提供商的请求路径。', 'Enter the provider request path.']],
  ['ssh.listen/loopback_required', ['SSH 监听地址必须是回环地址。', 'Use a loopback address for the SSH listener.']],
  ['ssh.rekey_seconds/positive_required', ['SSH 密钥更新间隔必须大于 0 秒。', 'Use a positive SSH rekey interval.']],
  [
    'browser_executable/executable_absolute_path',
    ['请填写浏览器可执行文件的绝对路径。', 'Enter the absolute path to the browser executable.'],
  ],
  [
    'terminal.shell/executable_absolute_path',
    ['请填写已安装且可执行的 Shell 绝对路径。', 'Enter the absolute path to an installed shell executable.'],
  ],
  [
    'terminal.session_name/invalid_name',
    [
      '终端会话名不能以短横线开头，也不能使用复用器命令名。',
      'Do not start the terminal session name with a hyphen or use a multiplexer command name.',
    ],
  ],
  [
    'terminal.session_name/length_or_control',
    [
      '终端会话名不能超过 128 字节，也不能包含控制字符。',
      'Use at most 128 bytes and no control characters in the terminal session name.',
    ],
  ],
  ['terminal.font_size/out_of_range', ['终端字号需要在 8 到 32 之间。', 'Use a terminal font size from 8 to 32.']],
  [
    'terminal.colors/invalid_palette',
    ['请使用有效的终端颜色名称和 #RRGGBB 颜色值。', 'Use supported terminal color names and #RRGGBB values.'],
  ],
  [
    'defaults.provider/not_found',
    ['默认模型的提供商不存在，请重新选择。', 'Choose a default model from an existing provider.'],
  ],
  ['defaults.cwd/absolute_path', ['请选择自动，或填写绝对路径。', 'Choose Auto or enter an absolute path.']],
  ['shell.program/absolute_path', ['Shell 程序必须填写绝对路径。', 'Enter an absolute shell path.']],
  ['shell.program/not_executable', ['所选的 Shell 程序不可执行。', 'The selected shell program is not executable.']],
  [
    'shell.env/invalid_name',
    [
      '环境变量名只能包含英文字母、数字和下划线，且不能以数字开头。',
      'Use letters, digits and underscores in environment names, starting with a letter or underscore.',
    ],
  ],
  [
    'shell.env/reserved_name',
    ['WISH_ 开头的环境变量由 Wish 管理，不能覆盖。', 'Environment names starting with WISH_ are reserved.'],
  ],
  ['shell.env/nul_value', ['环境变量值不能包含空字符（NUL）。', 'Environment values cannot contain NUL.']],
  [
    'mcp.servers/invalid_id',
    ['MCP 服务器名称只能使用字母、数字、- 和 _。', 'Use letters, digits, hyphens and underscores in MCP server names.'],
  ],
  ['mcp.timeout/positive_required', ['调用超时至少为 1 秒。', 'Use an MCP timeout of at least one second.']],
  ['mcp.command/required', ['本地 MCP 服务器需要填写命令。', 'Enter a command for the local MCP server.']],
  ['mcp.cwd/absolute_path', ['MCP 工作目录必须是绝对路径。', 'Enter an absolute MCP working directory.']],
  ['mcp.url/url_invalid', ['MCP 地址格式不正确。', 'Enter a valid MCP URL.']],
  ['mcp.url/url_scheme', ['MCP 地址必须使用 HTTP 或 HTTPS。', 'Use an HTTP or HTTPS MCP URL.']],
  [
    'mcp.headers/reserved_header',
    ['此请求头由 MCP 连接自动设置，不可覆盖。', 'The MCP connection sets this header. Do not override it.'],
  ],
  [
    'mcp.headers/duplicate_auth',
    [
      'Authorization 请求头和“使用提供商的密钥”只能选一个。',
      'Set either an Authorization header or a provider credential, not both.',
    ],
  ],
  ['mcp.auth_provider/not_found', ['用于认证的提供商不存在。', 'Choose an existing provider for MCP authentication.']],
  ['search.order/not_found', ['搜索顺序中包含不存在的提供商。', 'The search order contains a missing provider.']],
  ['search.order/duplicate', ['搜索顺序中有重复的提供商。', 'A provider is repeated in the search order.']],
  ['search.preset/not_found', ['请选择可用的搜索预设。', 'Choose an available search preset.']],
  [
    'search.auth_provider/not_found',
    ['用于认证的模型提供商不存在。', 'Choose an existing model provider for authentication.'],
  ],
  [
    'search.auth_provider/incompatible',
    ['所选的模型提供商与搜索预设不兼容。', 'The selected model provider is incompatible with this search preset.'],
  ],
  [
    'search.auth_provider/not_supported',
    ['此搜索预设不能借用模型账户。', 'This search preset cannot borrow a model account.'],
  ],
  [
    'search.auth_provider/required',
    ['请为搜索选择一个用于认证的模型提供商。', 'Choose a model provider to authenticate search.'],
  ],
  [
    'search.api_key/borrowed_account',
    ['借用模型账户时不需要再填写 API Key。', 'Do not enter an API key when borrowing a model account.'],
  ],
  ['search.api_key/required', ['请填写搜索提供商的 API Key。', 'Enter an API key for this search provider.']],
  ['search.base_url/required', ['请填写搜索提供商的 Base URL。', 'Enter the search provider base URL.']],
  ['search.base_url/invalid_url', ['请为搜索提供商填写有效的 URL。', 'Enter a valid URL for the search provider.']],
]);

type Message = readonly [zh: string, en: string];
function label(code: string, details: unknown): Message | undefined {
  if (details && typeof details === 'object') {
    const data = details as {
      field?: unknown;
      reason?: unknown;
      parameter?: unknown;
      status?: unknown;
      retry_after_ms?: unknown;
      max?: unknown;
      limit?: unknown;
    };
    if (
      code === 'run.model_turn_limit' &&
      typeof data.limit === 'number' &&
      Number.isSafeInteger(data.limit) &&
      data.limit > 0
    ) {
      return [
        `本次运行已达到 ${data.limit} 轮模型调用的上限。如需继续，请手动恢复或发送新消息。`,
        `This run reached its limit of ${data.limit} model ${data.limit === 1 ? 'turn' : 'turns'}. Resume or send a new message to continue.`,
      ];
    }
    if (code === 'config.invalid_field' && typeof data.field === 'string' && typeof data.reason === 'string') {
      const message = fields.get(`${data.field}/${data.reason}`);
      if (message) return message;
    }
    if (
      code === 'account.pool_cooling_down' &&
      typeof data.retry_after_ms === 'number' &&
      Number.isSafeInteger(data.retry_after_ms) &&
      data.retry_after_ms > 0
    ) {
      const seconds = Math.ceil(data.retry_after_ms / 1000);
      return [
        `此服务的所有账户均在冷却，请在 ${seconds} 秒后重试。`,
        `All accounts in this pool are cooling down. Try again in ${seconds}s.`,
      ];
    }
    if (code === 'media.image_count' && data.max === 8) {
      return ['图片数量必须在 1 到 8 之间。', 'Use an image count from 1 to 8.'];
    }
    if (code === 'login.duplicate_parameter' && (data.parameter === 'state' || data.parameter === 'code'))
      return [
        `授权链接中的 ${data.parameter} 参数重复。`,
        `The ${data.parameter} parameter is repeated in the authorization URL.`,
      ];
    if (
      code === 'login.token_exchange_failed' &&
      typeof data.status === 'number' &&
      Number.isInteger(data.status) &&
      data.status >= 100 &&
      data.status <= 599
    )
      return [`登录时令牌交换失败（HTTP ${data.status}）。`, `Sign-in token exchange failed (HTTP ${data.status}).`];
  }
  return labels.get(code);
}

/** Normalize a coded failure embedded inside a success response or socket frame.
 * Unlike HTTP, the carrier chooses its generic fallback; it never guesses from message text.
 */
export function describeEmbeddedError(code: unknown, message: unknown, details: unknown, fallback: string): string {
  if (typeof code !== 'string' || !code) return fallback;
  return describeError({ code, message: (typeof message === 'string' && message.trim()) || fallback, details }).message;
}

/** Coding Plan checks never render server wording, even if a future version sends unknown details. */
export function describeCodingPlanCheckError(error: unknown, fallback: string): string {
  const value = error as { code?: unknown; details?: unknown } | null | undefined;
  const index = i18n.locale.value === 'zh' ? 0 : 1;
  const code = typeof value?.code === 'string' ? value.code : '';
  const status = (value?.details as { status?: unknown } | null)?.status;
  if (code === 'upstream.failed') {
    if (status === 401)
      return [
        'Coding Plan 服务未接受此账户的凭据。',
        'The Coding Plan service did not accept the account credentials.',
      ][index]!;
    if (status === 403)
      return ['此账户没有访问此功能的权限。', 'This account does not have access to this feature.'][index]!;
    if (status === 429)
      return [
        'Coding Plan 服务暂时限制了请求，请检查套餐状态。',
        'The Coding Plan service is limiting requests. Check the plan status.',
      ][index]!;
  }
  const diagnostic = ['upstream.malformed', 'upstream.unsupported', 'fetch.check_failed'].includes(code)
    ? mcpReadMessage(value?.details)?.[index]
    : undefined;
  return diagnostic ?? label(code, value?.details)?.[index] ?? fallback;
}

/** Localized copy plus the safe diagnostic, when they differ. */
export function describeError(error: unknown): { message: string; original?: string } {
  const locale = i18n.locale.value;
  const value = error as { code?: unknown; error?: unknown; details?: unknown } | null | undefined;
  const index = locale === 'zh' ? 0 : 1;
  const code = typeof value?.code === 'string' ? value.code : undefined;
  const translated = code && label(code, value?.details)?.[index];
  // Login diagnostics can carry provider data. Render only owned copy, even for a future code.
  if (code?.startsWith('login.')) return { message: translated || signInFailed[index] };
  if (code === SESSION_PROVIDER_UNAVAILABLE && translated) return { message: translated };
  const source = (typeof value?.error === 'string' ? value.error : errorDetail(error)).trim();
  if (translated)
    return source && translated !== source ? { message: translated, original: source } : { message: translated };
  if (error instanceof SyntaxError)
    return {
      message:
        locale === 'zh' ? 'JSON 格式不正确，请检查括号、引号和逗号。' : 'Check the JSON brackets, quotes, and commas.',
    };
  return {
    message: source || (locale === 'zh' ? '操作未完成，请重试。' : 'The operation could not be completed. Try again.'),
  };
}
