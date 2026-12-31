import { cpus, freemem, totalmem } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { defineRpc } from "@getpaseo/plugin";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";

const owner = ["daemon.manage"] as const;
const percent = z.number().min(0).max(100);
function ticks() {
  let total = 0;
  let idle = 0;
  for (const { times } of cpus()) {
    total += times.idle + times.user + times.nice + times.sys + times.irq;
    idle += times.idle;
  }
  return { total, idle };
}

function used(total: number, free: number) {
  if (total <= 0) throw new Error("No sample available.");
  return Math.round(100 * Math.max(0, Math.min(1, 1 - free / total)));
}

export default function contribute(server: PluginServerContext) {
  server.handle(defineRpc({
    name: "stats.cpu", permissions: owner,
    input: z.object({ sampleMs: z.number().int().min(50).max(1000).default(200) }),
    output: z.object({ usagePercent: percent }),
  }), async ({ sampleMs }) => {
    const before = ticks();
    await wait(sampleMs);
    const after = ticks();
    return { usagePercent: used(after.total - before.total, after.idle - before.idle) };
  });
  server.handle(defineRpc({
    name: "stats.memory", permissions: owner, input: z.object({}), output: z.object({ usedPercent: percent }),
  }), async () => ({ usedPercent: used(totalmem(), freemem()) }));
}
