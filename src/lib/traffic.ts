export const modes = ["agent", "monthly", "fixed_days", "manual"] as const;
export type Mode = typeof modes[number];

export interface Ledger {
  uuid: string;
  mode: Mode;
  reset_day: number;
  interval_days: number;
  anchor_date?: string;
  timezone: string;
  cycle_end_at?: string;
  effective_up: number;
  effective_down: number;
}

export interface CycleForm {
  mode: Mode;
  day: string;
  interval: string;
  anchor: string;
  zone: string;
  preserve: boolean;
}

export function cyclePayload(form: CycleForm) {
  const day = form.mode === "monthly" ? Number(form.day) : 1;
  const interval = form.mode === "fixed_days" ? Number(form.interval) : 30;
  const timezone = form.zone.trim();
  if (!Number.isInteger(day) || day < 1 || day > 31) return null;
  if (!Number.isInteger(interval) || interval < 1 || interval > 36500) return null;
  if (form.mode === "fixed_days" && !/^\d{4}-\d{2}-\d{2}$/.test(form.anchor)) return null;
  if (timezone) {
    try {
      new Intl.DateTimeFormat("en", { timeZone: timezone });
    } catch {
      return null;
    }
  }
  return {
    mode: form.mode, reset_day: day, interval_days: interval, timezone,
    ...(form.mode === "fixed_days" ? { anchor_date: form.anchor } : {}),
    ...(form.mode !== "agent" && form.preserve ? { preserve_current_usage: true } : {}),
  };
}

export async function trafficRequest(
  uuid: string, operation: "" | "config" | "calibrate" | "reset", body?: object, signal?: AbortSignal,
): Promise<Ledger | undefined> {
  const path = "/api/admin/client/" + encodeURIComponent(uuid) + "/traffic";
  const response = await fetch(operation ? path + "/" + operation : path, {
    cache: "no-store", signal,
    ...(operation ? {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    } : {}),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result?.status !== "success") {
    throw new Error(result?.message || `HTTP ${response.status} · ${path}`);
  }
  if (operation) return;
  const data = result.data;
  if (data?.uuid !== uuid || !modes.includes(data.mode) ||
      !Number.isInteger(data.reset_day) || !Number.isInteger(data.interval_days) ||
      typeof data.timezone !== "string" || !Number.isFinite(data.effective_up) ||
      !Number.isFinite(data.effective_down)) {
    throw new Error("Invalid traffic response");
  }
  return data;
}
