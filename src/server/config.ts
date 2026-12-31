import "dotenv/config";

export type SapCrSystemConfig = {
  code: string;
  server: string;
  owner: string;
  days: number;
  enabled: boolean;
};

export type SapConnectorMode = "internal" | "disabled";

const systemCodes = (process.env.SAP_CR_SYSTEMS || "DEV")
  .split(",")
  .map((value) => value.trim().toUpperCase())
  .filter(Boolean);

const systems = Object.fromEntries(systemCodes.map((code) => [
  code,
  {
    code,
    server: process.env[`SAP_CR_${code}_SERVER`] || "",
    owner: process.env[`SAP_CR_${code}_OWNER`] || "*",
    days: Number(process.env[`SAP_CR_${code}_DAYS`] || 30),
    enabled: process.env[`SAP_CR_${code}_ENABLED`] !== "false"
  }
]));

const autoSyncSystemCodes = listEnv(process.env.SAP_CR_AUTO_SYNC_SYSTEMS, systemCodes);
const autoSyncDefaultIntervalMinutes = Math.max(Number(process.env.SAP_CR_AUTO_SYNC_INTERVAL_MINUTES || 60), 5);
const autoSyncIntervalMinutesBySystem = Object.fromEntries(
  autoSyncSystemCodes.map((code) => [
    code,
    Number(process.env[`SAP_CR_AUTO_SYNC_${code}_INTERVAL_MINUTES`] || autoSyncDefaultIntervalMinutes)
  ])
);

if (systems.DEV && !systems.DEV.server) systems.DEV.server = "SAP_DEV_AIX";
if (systems.DEV && !systems.DEV.owner) systems.DEV.owner = "*";

function boolEnv(value: string | undefined, fallback = false) {
  if (value === undefined) return fallback;
  return ["1", "true", "yes", "y"].includes(value.trim().toLowerCase());
}

function listEnv(value: string | undefined, fallback: string[]) {
  const rows = String(value || "")
    .split(",")
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);
  return rows.length ? rows : fallback;
}

function sapConnectorMode(value: string | undefined): SapConnectorMode {
  const normalized = String(value || "internal").trim().toLowerCase();
  if (normalized === "disabled") return normalized;
  return "internal";
}

export const config = {
  port: Number(process.env.APP_PORT || process.env.PORT || 3001),
  host: process.env.HOST || "0.0.0.0",
  clientOrigin: process.env.CLIENT_ORIGIN || "http://127.0.0.1:5173",
  auth: {
    sessionPersistent: boolEnv(process.env.AUTH_SESSION_PERSISTENT, true),
    sessionIdleHours: Math.max(Number(process.env.AUTH_SESSION_IDLE_HOURS || process.env.AUTH_SESSION_TTL_HOURS || 8), 1),
    sessionMaxLifetimeHours: Math.max(Number(process.env.AUTH_SESSION_MAX_LIFETIME_HOURS || 168), 1),
    cookieMaxAgeDays: Math.min(Math.max(Number(process.env.AUTH_COOKIE_MAX_AGE_DAYS || 400), 1), 400),
    cookieName: process.env.AUTH_COOKIE_NAME || "crms_session",
    cookieSecure: boolEnv(process.env.AUTH_COOKIE_SECURE, false)
  },
  oidc: {
    enabled:
      process.env.OIDC_ENABLED !== undefined && process.env.OIDC_ENABLED.trim() !== ""
        ? boolEnv(process.env.OIDC_ENABLED, false)
        : Boolean((process.env.DASHBOARD_OIDC_ISSUER || "").trim()),
    issuer: (process.env.DASHBOARD_OIDC_ISSUER || "").trim().replace(/\/+$/, ""),
    gatewayServerName: process.env.MCP_GATEWAY_SERVER_NAME?.trim() || "mcp-cr-management",
    clientId: (process.env.DASHBOARD_OIDC_CLIENT_ID || "").trim(),
    gatewayUrl: (process.env.DASHBOARD_MCP_GATEWAY_URL || "").trim().replace(/\/+$/, ""),
    dashboardDbUrl: (process.env.DASHBOARD_DB_URL || "").trim(),
    dashboardEncryptionKey: (process.env.DASHBOARD_ENCRYPTION_KEY || "").trim()
  },
  databaseUrl: process.env.DATABASE_URL || "",
  pg: {
    host: process.env.PGHOST || "localhost",
    port: Number(process.env.PGPORT || 5432),
    database: process.env.PGDATABASE || "sap_cr_management",
    user: process.env.PGUSER || "",
    password: process.env.PGPASSWORD || "",
    schema: process.env.PGSCHEMA || "cr_management"
  },
  sap: {
    connectorMode: sapConnectorMode(process.env.SAP_CONNECTOR_MODE),
    discoveryScript: process.env.SAP_DISCOVERY_SCRIPT || "scripts/sap-discovery.mjs",
    transportRequestTimeoutMs: Math.max(Number(process.env.SAP_CR_CREATE_TIMEOUT_MS || 60000), 5000),
    systems,
    defaultSystem: (process.env.SAP_CR_DEFAULT_SYSTEM || "DEV").toUpperCase()
  },
  autoSync: {
    enabled: boolEnv(process.env.SAP_CR_AUTO_SYNC_ENABLED, false),
    intervalMinutes: autoSyncDefaultIntervalMinutes,
    intervalMinutesBySystem: autoSyncIntervalMinutesBySystem,
    systemCodes: autoSyncSystemCodes,
    lookbackDays: Math.min(Math.max(Number(process.env.SAP_CR_AUTO_SYNC_LOOKBACK_DAYS || 3), 0), 30),
    rowCount: Number(process.env.SAP_CR_AUTO_SYNC_ROW_COUNT || 5000)
  },
  orphanRecovery: {
    enabled: boolEnv(process.env.SAP_CR_ORPHAN_RECOVERY_ENABLED, true),
    maxPerSync: Math.max(Number(process.env.SAP_CR_ORPHAN_RECOVERY_MAX_PER_SYNC || 200), 0)
  }
};

export function getSapCrSystem(code = config.sap.defaultSystem): SapCrSystemConfig {
  const normalized = String(code || "").trim().toUpperCase();
  const system = config.sap.systems[normalized];
  if (!system) throw new Error(`Unknown SAP CR system "${normalized}". Check SAP_CR_SYSTEMS in .env.`);
  if (!system.enabled) throw new Error(`SAP CR system "${normalized}" is disabled. Set SAP_CR_${normalized}_ENABLED=true in .env to use it.`);
  if (!system.server) throw new Error(`SAP CR system "${normalized}" has no server mapping. Fill SAP_CR_${normalized}_SERVER in .env.`);
  return { ...system, owner: system.owner || "*" };
}

export function listSapCrSystems() {
  return Object.values(config.sap.systems)
    .map((system) => ({
      code: system.code,
      server: system.server,
      owner: system.owner,
      days: system.days,
      enabled: system.enabled
    }));
}
