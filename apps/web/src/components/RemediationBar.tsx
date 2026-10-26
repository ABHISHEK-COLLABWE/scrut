import { remediationHeadline, type RemediationSummary } from "@/lib/remediation";

/**
 * Did the fixes work?
 *
 * Every other card on the dashboard describes one scan. This one describes the
 * change between two, which is the only thing a re-scan is for: a report that
 * says "12 findings" twice is indistinguishable from a report that says "12
 * findings" after you fixed nine of them and introduced two.
 *
 * A stacked bar rather than a pie: three categories is a comparison, not a
 * part-to-whole worth a circle, and a single 1px-tall segment still reads in a
 * bar (a 3.9° pie slice does not). Fixed leads because it's the answer to the
 * question the reader came with, and every segment is labelled with its count
 * below, so the colour is never the only thing carrying the meaning.
 *
 * Server-rendered on purpose — there is nothing to hover or animate, so this
 * adds no client JavaScript to the dashboard.
 */
export default function RemediationBar({
  summary,
  previousName,
}: {
  summary: RemediationSummary;
  /** The earlier scan's name, so the comparison is visibly against a real run. */
  previousName?: string;
}) {
  const headline = remediationHeadline(summary);
  // Nothing honest to say: one empty scan replaced by another.
  if (!headline) return null;

  const { fixed, recurring, new: added, previousTotal, latestTotal } = summary;
  const total = fixed.length + recurring.length + added.length;

  const segments = [
    { key: "fixed", label: "No longer found", count: fixed.length, color: "var(--color-ok)" },
    { key: "recurring", label: "Still present", count: recurring.length, color: "var(--color-med)" },
    { key: "new", label: "New", count: added.length, color: "var(--color-crit)" },
  ].filter((s) => s.count > 0);

  const spoken = segments.map((s) => `${s.count} ${s.label.toLowerCase()}`).join(", ");

  return (
    <section className="ref-card shrink-0 px-5 py-4" aria-label="What changed since the previous scan">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Since your last scan</h2>
        <span className="font-mono text-[10.5px] text-[#6E6E6E]">
          {previousName ? `compared with ${truncate(previousName, 32)}` : "compared with the previous run"}
        </span>
      </div>

      <p className="mt-1 max-w-3xl text-[13.5px] leading-relaxed text-[#a1a1a1]">{headline}</p>

      <div
        className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-[var(--color-raise)]"
        role="img"
        aria-label={spoken}
        title={spoken}
      >
        {segments.map((s) => (
          <span
            key={s.key}
            style={{
              background: s.color,
              flexGrow: s.count,
              flexBasis: 0,
              // A one-finding segment must still be visible next to a dozen.
              minWidth: 2,
            }}
          />
        ))}
      </div>

      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
        {segments.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5 text-[12.5px]">
            <span className="h-2 w-2 rounded-full" style={{ background: s.color }} aria-hidden="true" />
            <span className="text-[#c9c9c9]">{s.label}</span>
            <span className="num text-[#fcfcfc]">{s.count}</span>
          </li>
        ))}
        <li className="ml-auto font-mono text-[10.5px] text-[#6E6E6E]">
          {previousTotal} before · {latestTotal} after · {total} compared
        </li>
      </ul>

      {fixed.length > 0 && (
        // The counts are the headline; the names are what a reader checks to
        // believe them. Capped so a large cleanup cannot push the findings
        // table off the screen.
        //
        // "No longer detected", not "fixed": absence from a later scan is
        // evidence, not proof — the file may have been renamed, the rule
        // changes between releases, or the follow-up scan may be of a different
        // upload. The card never claims more than it measured.
        <details className="mt-2.5 border-t border-white/10 pt-2.5">
          <summary className="cursor-pointer list-none font-mono text-[10.5px] text-[#6E6E6E] hover:text-[#a1a1a1]">
            show what is no longer detected ({fixed.length})
          </summary>
          <ul className="mt-1.5 space-y-1">
            {fixed.slice(0, 8).map((f) => (
              <li key={f.dedupeKey} className="flex items-baseline gap-2 text-[12.5px] text-[#c9c9c9]">
                <span className="font-mono text-[10px] uppercase tracking-wide text-[#6E6E6E]">
                  {f.severity}
                </span>
                <span className="min-w-0 truncate">{f.title}</span>
                {f.path && (
                  <span className="ml-auto shrink-0 font-mono text-[10px] text-[#6E6E6E]">
                    {truncate(f.path, 34)}
                  </span>
                )}
              </li>
            ))}
            {fixed.length > 8 && (
              <li className="font-mono text-[10.5px] text-[#6E6E6E]">
                and {fixed.length - 8} more
              </li>
            )}
          </ul>
        </details>
      )}
    </section>
  );
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  // Keep the extension: "…src/api/admin.ts" says more than "…src/api/adm".
  return `…${value.slice(value.length - (max - 1))}`;
}
