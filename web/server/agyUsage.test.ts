import test from "node:test";
import assert from "node:assert/strict";
import { parseAgyUsage, readAgyUsage } from "./agyUsage";
import { mergeUsageReports } from "./api/reads";
import { dedupeWindows } from "../src/UsageCard";

const SAMPLE_AGY_JSON = JSON.stringify({
  conversation_id: "",
  status: "SUCCESS",
  command: {
    name: "usage",
    data: {
      groups: [
        {
          name: "Gemini Models",
          buckets: [
            {
              id: "gemini-weekly",
              name: "Weekly Limit Remaining",
              window: "weekly",
              remaining_fraction: 0.1745,
              reset_time: "2026-12-20T21:17:59Z",
            },
            {
              id: "gemini-5h",
              name: "Five Hour Limit Remaining",
              window: "5h",
              remaining_fraction: 0.8981,
              reset_time: "2026-12-19T05:54:53Z",
            },
          ],
        },
        {
          name: "Claude and GPT models",
          buckets: [
            { id: "3p-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 1 },
            { id: "3p-5h", name: "Five Hour Limit Remaining", window: "5h", remaining_fraction: 1 },
          ],
        },
      ],
    },
  },
});

test("parseAgyUsage converts agy usage --json output into a UsageReport with used percentages", () => {
  const report = parseAgyUsage(SAMPLE_AGY_JSON);
  assert.ok(report);
  assert.equal(report.sourceId, "antigravity");
  assert.equal(report.sourceLabel, "Antigravity");
  assert.equal(report.account?.label, "agy");
  assert.equal(report.report?.status, "available");
  const windows = report.report?.windows ?? [];
  assert.equal(windows.length, 4);
  assert.deepEqual(
    windows.map((w) => ({ id: w.id, label: w.label, usedPct: w.usedPct, summary: !!w.summary })),
    [
      { id: "gemini-weekly", label: "Gemini · Weekly", usedPct: 82.6, summary: true },
      { id: "gemini-5h", label: "Gemini · 5-hour", usedPct: 10.2, summary: false },
      { id: "3p-weekly", label: "Claude & GPT · Weekly", usedPct: 0, summary: false },
      { id: "3p-5h", label: "Claude & GPT · 5-hour", usedPct: 0, summary: false },
    ],
  );
  assert.equal(windows[0].resetsAt, "2026-12-20T21:17:59Z");
  assert.equal(windows[0].tone, "warn");
  assert.equal(windows[2].resetsAt, undefined);
});

test("parseAgyUsage returns null for invalid or failed output", () => {
  assert.equal(parseAgyUsage("not json"), null);
  assert.equal(parseAgyUsage(JSON.stringify({ status: "ERROR" })), null);
  assert.equal(parseAgyUsage(JSON.stringify({ status: "SUCCESS", command: { data: { groups: [] } } })), null);
});

test("readAgyUsage returns null when opted out, falls back on ENOENT, and parses runner output", async () => {
  const prev = process.env.PASEO_COMMAND_AGY_USAGE;
  try {
    process.env.PASEO_COMMAND_AGY_USAGE = "off";
    assert.equal(await readAgyUsage(async () => SAMPLE_AGY_JSON), null);

    delete process.env.PASEO_COMMAND_AGY_USAGE;
    const seen: string[] = [];
    const parsed = await readAgyUsage(async (bin) => {
      seen.push(bin);
      return SAMPLE_AGY_JSON;
    });
    assert.ok(parsed);
    assert.equal(parsed.sourceId, "antigravity");
    assert.equal(seen[0], "agy");
  } finally {
    if (prev === undefined) delete process.env.PASEO_COMMAND_AGY_USAGE;
    else process.env.PASEO_COMMAND_AGY_USAGE = prev;
  }
});

test("mergeUsageReports drops defaultEnabled:false accounts and avoids duplicating Antigravity", () => {
  const agy = parseAgyUsage(SAMPLE_AGY_JSON)!;
  const merged = mergeUsageReports(
    [
      { id: "codex:valid", sourceId: "codex", sourceLabel: "Codex" },
      { id: "codex:old-opencode", sourceId: "codex", sourceLabel: "Codex", defaultEnabled: false },
      { id: "codex:old-pi", sourceId: "codex", sourceLabel: "Codex", defaultEnabled: false },
    ],
    agy,
  ) as { id: string }[];
  assert.deepEqual(
    merged.map((r) => r.id),
    ["codex:valid", "antigravity:local"],
  );

  // If Paseo itself already provides an antigravity source, don't append a duplicate.
  const nativeAgy = mergeUsageReports(
    [{ id: "antigravity:paseo", sourceId: "antigravity", sourceLabel: "Antigravity" }],
    agy,
  ) as { id: string }[];
  assert.deepEqual(
    nativeAgy.map((r) => r.id),
    ["antigravity:paseo"],
  );
});

test("dedupeWindows collapses identical Cursor summary/sub-window while keeping distinct windows", () => {
  const cursor = dedupeWindows([
    {
      id: "plan_usage",
      label: "Total",
      summary: true,
      usedPct: 1.7389,
      resetsAt: "2026-12-24T04:20:55.012Z",
    },
    {
      id: "cursor_usage",
      label: "Cursor",
      usedPct: 1.7389,
      resetsAt: "2026-12-24T04:20:55.012Z",
    },
  ]);
  assert.deepEqual(
    cursor.map((w) => w.id),
    ["plan_usage"],
  );

  // Separate unstarted 0% model pools (no resetsAt) stay distinct.
  const freshAgy = dedupeWindows([
    { id: "gemini-weekly", label: "Gemini · Weekly", summary: true, usedPct: 0, durationSeconds: 604800 },
    { id: "3p-weekly", label: "Claude & GPT · Weekly", usedPct: 0, durationSeconds: 604800 },
  ]);
  assert.deepEqual(
    freshAgy.map((w) => w.id),
    ["gemini-weekly", "3p-weekly"],
  );

  // Diverging Cursor usage vs Total keeps both bars.
  const splitCursor = dedupeWindows([
    { id: "plan_usage", label: "Total", summary: true, usedPct: 12, resetsAt: "2026-12-24T04:20:55.012Z" },
    { id: "cursor_usage", label: "Cursor", usedPct: 2, resetsAt: "2026-12-24T04:20:55.012Z" },
  ]);
  assert.deepEqual(
    splitCursor.map((w) => w.id),
    ["plan_usage", "cursor_usage"],
  );
});
