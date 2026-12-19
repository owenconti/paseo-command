import { execFile } from "node:child_process";
import { accessSync, constants } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { UsageReport } from "../src/types";

const AGY_TIMEOUT_MS = 15_000;
const AGY_MAX_BUFFER = 1024 * 1024;

type AgyBucket = {
  id?: unknown;
  name?: unknown;
  window?: unknown;
  remaining_fraction?: unknown;
  reset_time?: unknown;
};

type AgyGroup = {
  name?: unknown;
  buckets?: unknown;
};

const GROUP_SHORT_NAME: Record<string, string> = {
  "gemini models": "Gemini",
  "claude and gpt models": "Claude & GPT",
};

function shortGroupName(raw: string): string {
  const trimmed = raw.trim();
  const known = GROUP_SHORT_NAME[trimmed.toLowerCase()];
  if (known) return known;
  return trimmed.replace(/\s+models$/i, "") || trimmed;
}

function windowMeta(bucket: AgyBucket): { label: string; durationSeconds?: number } {
  const win = typeof bucket.window === "string" ? bucket.window.trim().toLowerCase() : "";
  if (win === "weekly") return { label: "Weekly", durationSeconds: 604800 };
  if (win === "5h") return { label: "5-hour", durationSeconds: 18000 };
  if (typeof bucket.name === "string" && bucket.name.trim()) {
    return { label: bucket.name.trim().replace(/\s*limit remaining$/i, "") };
  }
  return { label: win || "Quota" };
}

/** Parses `agy usage --json` stdout into Paseo Command's `UsageReport` shape, or returns null when absent/invalid. */
export function parseAgyUsage(raw: string): UsageReport | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const root = parsed as { status?: unknown; command?: { data?: { groups?: unknown } } };
  if (root.status !== "SUCCESS") return null;
  const groups = root.command?.data?.groups;
  if (!Array.isArray(groups) || !groups.length) return null;

  const validGroups = groups.filter(
    (g): g is AgyGroup => !!g && typeof g === "object" && Array.isArray((g as AgyGroup).buckets),
  );
  const multiGroup = validGroups.length > 1;
  const windows: NonNullable<NonNullable<UsageReport["report"]>["windows"]> = [];

  for (const group of validGroups) {
    const groupName = typeof group.name === "string" ? shortGroupName(group.name) : "";
    for (const rawBucket of group.buckets as unknown[]) {
      if (!rawBucket || typeof rawBucket !== "object") continue;
      const b = rawBucket as AgyBucket;
      const frac = typeof b.remaining_fraction === "number" ? b.remaining_fraction : Number.NaN;
      if (!Number.isFinite(frac)) continue;
      const clamped = Math.max(0, Math.min(1, frac));
      const usedPct = Math.round((1 - clamped) * 1000) / 10;
      const { label: winLabel, durationSeconds } = windowMeta(b);
      const label = multiGroup && groupName ? `${groupName} · ${winLabel}` : winLabel;
      const id =
        typeof b.id === "string" && b.id.trim()
          ? b.id.trim()
          : `${groupName || "agy"}-${winLabel}`.toLowerCase().replace(/\s+/g, "-");
      const resetsAt =
        typeof b.reset_time === "string" && Number.isFinite(Date.parse(b.reset_time))
          ? b.reset_time
          : undefined;
      const tone = usedPct > 85 ? "danger" : usedPct > 60 ? "warn" : "ok";
      windows.push({
        id,
        label,
        usedPct,
        ...(resetsAt ? { resetsAt } : {}),
        ...(durationSeconds ? { durationSeconds } : {}),
        tone,
      });
    }
  }

  if (!windows.length) return null;
  // Mark the primary weekly window (or first window) as summary so it gets priority in the top bar's 4 meters.
  const primary =
    windows.find((w) => w.id === "gemini-weekly") ??
    windows.find((w) => w.durationSeconds === 604800) ??
    windows[0];
  primary.summary = true;

  return {
    id: "antigravity:local",
    sourceId: "antigravity",
    sourceLabel: "Antigravity",
    account: { label: "agy" },
    report: {
      status: "available",
      windows,
      balances: [],
    },
  };
}

function agyCandidates(): string[] {
  const custom = process.env.PASEO_COMMAND_AGY_BIN?.trim();
  if (custom) return [custom];
  const home = homedir();
  return [
    "agy",
    join(home, ".local", "bin", "agy"),
    "/opt/homebrew/bin/agy",
    "/usr/local/bin/agy",
  ];
}

function isExecutable(file: string): boolean {
  try {
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function runAgy(bin: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      bin,
      ["usage", "--json"],
      {
        timeout: AGY_TIMEOUT_MS,
        maxBuffer: AGY_MAX_BUFFER,
        env: process.env,
      },
      (err, stdout) => {
        if (err) reject(err);
        else resolve(stdout);
      },
    );
  });
}

/** Reads local Antigravity (`agy`) quota usage via `agy usage --json`. Never throws. */
export async function readAgyUsage(
  runner: (bin: string) => Promise<string> = runAgy,
): Promise<UsageReport | null> {
  if (process.env.PASEO_COMMAND_AGY_USAGE === "off") return null;
  const candidates = agyCandidates();
  for (let i = 0; i < candidates.length; i++) {
    const bin = candidates[i];
    // For absolute fallback paths, skip stat-missing candidates before spawning.
    if (i > 0 && bin.startsWith("/") && !isExecutable(bin)) continue;
    try {
      const stdout = await runner(bin);
      return parseAgyUsage(stdout);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOENT") continue;
      return null;
    }
  }
  return null;
}
