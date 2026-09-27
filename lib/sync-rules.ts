export type SyncAction = "create" | "update" | "delete" | "restore";

export function evaluateWrite(
  current: { version: number; deletedAt: string | null } | null,
  action: SyncAction,
  baseVersion: number,
): "apply" | "conflict" | "missing" {
  if (action === "create") return current ? "conflict" : "apply";
  if (!current && action === "delete" && baseVersion === 0) return "apply";
  if (!current) return "missing";
  if (current.version !== baseVersion) return "conflict";
  if (current.deletedAt && action === "update") return "conflict";
  return "apply";
}
