export type McpPermissionMode = "read" | "write";

export type McpTokenItem = {
  id: number;
  username: string;
  name: string;
  token_prefix: string;
  raw_token: string | null;
  permission_mode: McpPermissionMode;
  is_active: boolean;
  last_used_at: string | null;
  last_tool: string | null;
  created_at: string;
  updated_at: string;
};

export type McpTokensResponse = {
  username: string;
  role: "ADMIN" | "USER";
  oidcModules: string[];
  can_write_mode: boolean;
  tokens: McpTokenItem[];
  availableToolCount: number;
};

export type McpToolSummary = {
  name: string;
  description: string;
  mode: "read" | "write";
};

export type McpAuditLogItem = {
  id: number;
  username: string;
  token_name: string | null;
  client_app: string | null;
  client_ip: string | null;
  tool_name: string;
  permission_mode: string;
  arguments_summary: string | null;
  status: "SUCCESS" | "DENIED" | "ERROR";
  result_summary: string | null;
  duration_ms: number | null;
  created_at: string;
};

export type McpAuditLogsResponse = {
  is_admin: boolean;
  available_users: string[];
  logs: McpAuditLogItem[];
};

async function mcpFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init?.headers || {}) },
    ...init
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(data?.message || data?.detail || `Request failed (${resp.status})`);
  }
  return data as T;
}

export function listMcpTokens(): Promise<McpTokensResponse> {
  return mcpFetch<McpTokensResponse>("/api/mcp/tokens");
}

export function createMcpToken(payload: { name: string; permission_mode: McpPermissionMode }): Promise<McpTokenItem> {
  return mcpFetch<McpTokenItem>("/api/mcp/tokens", {
    method: "POST",
    body: JSON.stringify(payload)
  });
}

export function updateMcpToken(
  tokenId: number,
  payload: { name?: string; permission_mode?: McpPermissionMode; is_active?: boolean }
): Promise<McpTokenItem> {
  return mcpFetch<McpTokenItem>(`/api/mcp/tokens/${tokenId}`, {
    method: "PATCH",
    body: JSON.stringify(payload)
  });
}

export function deleteMcpToken(tokenId: number): Promise<{ status: string; id: number }> {
  return mcpFetch<{ status: string; id: number }>(`/api/mcp/tokens/${tokenId}`, {
    method: "DELETE"
  });
}

export function listMcpTools(): Promise<{ mode: McpPermissionMode; tools: McpToolSummary[] }> {
  return mcpFetch<{ mode: McpPermissionMode; tools: McpToolSummary[] }>("/api/mcp/tools");
}

export function listMcpLogs(params: { scope?: "mine" | "all"; filterUser?: string; limit?: number } = {}): Promise<McpAuditLogsResponse> {
  const qs = new URLSearchParams();
  if (params.scope) qs.set("scope", params.scope);
  if (params.filterUser) qs.set("filter_user", params.filterUser);
  if (params.limit) qs.set("limit", String(params.limit));
  return mcpFetch<McpAuditLogsResponse>(`/api/mcp/logs?${qs.toString()}`);
}
