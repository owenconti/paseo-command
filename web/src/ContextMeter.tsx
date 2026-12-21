/** The composer's context ring. When the provider only reports the last turn,
 * a chart icon keeps its details accessible without implying a fill level. */
import { ChartColumn } from "lucide-react";
import { contextOf, contextText, type Usage } from "./contextUsage";

export function ContextMeter({ usage }: { usage: Usage }) {
  const text = contextText(usage);
  if (!text) return null;
  const c = contextOf(usage);
  const r = 5.5, round = 2 * Math.PI * r;
  return (
    <span
      className="context-meter"
      role={c ? "meter" : "img"}
      aria-label={c ? "Context window" : "Last turn usage"}
      aria-valuenow={c ? Math.min(c.used, c.max) : undefined}
      aria-valuemax={c?.max}
      aria-valuetext={c ? text.label : undefined}
      tabIndex={0}
      data-level={c?.level}
      data-tip={text.tip}
      data-summary=""
    >
      {c ? (
        <svg className="context-ring" width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <circle cx="7" cy="7" r={r} className="context-ring-track" />
          <circle cx="7" cy="7" r={r} className="context-ring-fill" strokeDasharray={`${round * c.share} ${round}`} transform="rotate(-90 7 7)" />
        </svg>
      ) : (
        <ChartColumn size={14} aria-hidden="true" />
      )}
    </span>
  );
}
