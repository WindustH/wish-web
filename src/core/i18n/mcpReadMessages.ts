// Match only the stage/reason pairs emitted by Core. No wire text is translated or displayed.
const wire = [
  'session_metadata',
  'media_type',
  'body_too_large',
  'sse_frame',
  'sse_missing_reply',
  'json',
  'rpc_version',
  'rpc_id',
  'rpc_envelope',
];
const reasons: Record<string, readonly string[]> = {
  initialize: [...wire, 'protocol_version', 'tools_capability'],
  initialized_notification: ['session_metadata'],
  tools_list: [
    ...wire,
    'list_shape',
    'list_cursor',
    'tool_not_found',
    'tool_duplicate',
    'output_schema',
    'input_schema',
    'required_arguments',
    'argument_schema',
    'refresh_unsupported',
  ],
  tools_call: wire,
  result_decode: [
    'tool_result',
    'structured_content',
    'text_block',
    'text_not_json',
    'nested_text_not_json',
    'text_nesting_limit',
    'text_value_type',
    'credential_reflection',
    'body_too_large',
  ],
  result_validate: ['search_result_list', 'search_entry', 'search_entry_url', 'reader_shape', 'reader_body'],
};

type Message = readonly [string, string];
const labels: Record<string, Message> = {
  initialize: [
    '无法与 Coding Plan 服务完成连接协商。',
    'Could not negotiate a connection with the Coding Plan service.',
  ],
  initialized_notification: [
    'Coding Plan 服务返回了无法识别的会话确认。',
    'The Coding Plan service returned an unrecognized session confirmation.',
  ],
  tools_list: [
    '无法识别 Coding Plan 服务提供的工具信息。',
    'Could not recognize the tool information from the Coding Plan service.',
  ],
  tools_call: [
    '已发送工具请求，但无法读取 Coding Plan 服务的应答。',
    'The tool request was sent, but the reply from the Coding Plan service could not be read.',
  ],
  result_decode: [
    '已收到 Coding Plan 工具的结果，但无法读取其内容。',
    'The Coding Plan tool returned a result, but its content could not be read.',
  ],
  result_validate: [
    '已收到 Coding Plan 工具的结果，但结果格式不受支持。',
    'The Coding Plan tool returned a result, but its format is not supported.',
  ],
};

export function mcpReadMessage(details: unknown): Message | undefined {
  if (!details || typeof details !== 'object' || !('mcp_read' in details)) return;
  const data = details.mcp_read as { stage?: unknown; reason?: unknown } | null;
  if (!(
    data &&
    typeof data.stage === 'string' &&
    typeof data.reason === 'string' &&
    Object.hasOwn(reasons, data.stage)
  ))
    return;
  if (!reasons[data.stage]?.includes(data.reason)) return;
  if (data.stage === 'tools_list' && data.reason === 'tool_not_found') {
    return [
      '没有在 Coding Plan 服务中找到此功能需要的工具。',
      'The required tool was not found on the Coding Plan service.',
    ];
  }
  return labels[data.stage];
}
