// Server wire options shared by application defaults and session configuration.

export interface ShellSettings {
  program: string;
  args: string[] | null;
  env?: Record<string, string>;
  use_network_proxy?: boolean;
}

export type ToolDelivery = 'tool' | 'command';
export interface ScriptPermissions {
  /** Independent script grants. Absent on servers without this bridge. */
  mcp?: boolean;
  skills?: boolean;
  blobs: number;
  shell: number;
  workspace: number;
  directories: { path: string; permissions: number }[];
}
export interface ToolSwitches {
  context?: boolean;
  script_permissions?: ScriptPermissions;
  blob?: boolean;
  blob_delivery?: ToolDelivery;
  history_search?: boolean;
  history_search_delivery?: ToolDelivery;
  task_delivery?: ToolDelivery;
  web_fetch_delivery?: ToolDelivery;
  web_search_delivery?: ToolDelivery;
  browser?: boolean;
  browser_delivery?: ToolDelivery;
  ask_user_delivery?: ToolDelivery;
  shell: boolean;
  ask_user: boolean;
  elicit?: boolean;
  elicit_delivery?: ToolDelivery;
  mcp: boolean;
  web_search: boolean;
  web_fetch?: boolean;
  image_generate?: boolean;
  image_generate_delivery?: ToolDelivery;
  skills: boolean;
  sessions: boolean;
  sessions_delivery?: ToolDelivery;
}
