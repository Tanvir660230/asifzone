import { integrationSetting } from "../../config/integration-overrides";

/** "33353=Tanvir, 33354=Taslim" (Settings › Integrations › IP Call BD › Extension names). */
export function agentNames(raw = integrationSetting("IPCALL_AGENT_NAMES")): Map<string, string> {
  const names = new Map<string, string>();
  for (const part of raw.split(/[,;\n]/)) {
    const m = /^\s*(\d{2,10})\s*[=:]\s*(.+?)\s*$/.exec(part);
    if (m) names.set(m[1]!, m[2]!.slice(0, 40));
  }
  return names;
}

/** Who made or took a call: the admin, else the extension's name, else the extension. */
export function callerByLabel(adminName: string | null | undefined, agentExtension: string | null | undefined, names: Map<string, string>): string | null {
  if (adminName) return adminName;
  if (!agentExtension) return null;
  return names.get(agentExtension) ?? `Ext ${agentExtension}`;
}
