/** "Export my data": a JSON file with everything DailyPlate keeps for this user. */
import type { AppState } from "@/store/useAppStore";
import { SYNCED_FIELDS } from "./syncDoc";

const DEVICE_FIELDS = ["scanNoticeSeen", "scanCorrections", "pendingBarcodes", "usageEvents", "questionQueue"] as const;

export type ExportFile = {
  app: "DailyPlate";
  kind: "this-device" | "account";
  exportedAt: string;
  account: Record<string, unknown>;
  device?: Record<string, unknown>;
  note: string;
};

export function buildExport(
  state: Partial<AppState>,
  kind: ExportFile["kind"],
  now: Date = new Date(),
): ExportFile {
  const account: Record<string, unknown> = {};
  for (const f of SYNCED_FIELDS) account[f] = state[f] ?? null;
  const out: ExportFile = {
    app: "DailyPlate",
    kind,
    exportedAt: now.toISOString(),
    account,
    note: "Scan photos kept for 'Help improve scanning' are not included; they stay on the device.",
  };
  if (kind === "this-device") {
    const device: Record<string, unknown> = {};
    for (const f of DEVICE_FIELDS) device[f] = state[f] ?? null;
    out.device = device;
  }
  return out;
}

export function exportFileName(kind: ExportFile["kind"], now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return kind === "account" ? `dailyplate-account-export-${day}.json` : `dailyplate-export-${day}.json`;
}

/** Save a JSON file through the browser's download. */
export function downloadJson(fileName: string, data: unknown): void {
  if (typeof document === "undefined") return;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
