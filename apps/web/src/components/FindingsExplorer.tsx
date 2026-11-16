"use client";

import { Fragment, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Icon, { ATTACK_ICON } from "./Icon";
import { SEV_COLOR, SEV_LABEL, SEV_ORDER, SEV_TEXT, attackLabel } from "./chart-theme";
import { buildFixAllPrompt, buildFixPrompt, type FixPromptFinding } from "@/lib/fix-prompt";

/**
 * The findings table.
 *
 * This is the component that replaces the wall of prose. Instead of stacking
 * three paragraphs per issue, every finding is one scannable row: severity,
 * what it is, which vector, where in the code, and how sure we are. The
 * narrative only appears when a row is opened, so the default view answers
 * "how bad is it and what do I fix first?" at a glance.
 */

export interface ExplorerFinding {
  id: string;
  severity: string;
  title: string;
  whatIsWrong: string;
  whyItMatters: string;
  howToFix: string;
  cwe: string | null;
  path: string | null;
  lines: string | null;
  source: string;
  confidence: number | null;
  attackType: string;
  exploitPath: string | null;
  remediation: string | null;
  disputed: boolean;
  /**
   * Models that independently reported this. Null when the analyst ran offline
   * or solo, which is different from an empty list: "no panel ran" is not the
   * same claim as "the panel disagreed" and the UI says so.
   */
  models?: string[] | null;
  corroboration?: number | null;
}

type SortKey = "severity" | "confidence" | "vector" | "agreement";

/** A single model's claim. Below this, agreement is not worth a badge. */
const AGREED = 2;

export default function FindingsExplorer({
  findings,
  lockSeverity = null,
  panelSize = 0,
  projectName,
  hideHead = false,
  deletable = false,
  deleteAll = false,
}: {
  findings: ExplorerFinding[];
  lockSeverity?: string | null;
  /** How many models reviewed the scan, for the "3 of 4" denominator. */
  panelSize?: number;
  /** Shown in the fix-all prompt so the fixing AI knows what it is working on. */
  projectName?: string;
  /** When a wrapping dropdown already titles the section. */
  hideHead?: boolean;
  /**
   * Offer a per-finding delete. Off for read-only surfaces (the preview
   * fixture) — the API enforces ownership either way.
   */
  deletable?: boolean;
  /**
   * Offer "delete all". Only the dashboard opts in: its table merges every
   * scan on the account, so this is the surface where "all" is meaningful.
   * On a single report the button would claim a scope the reader cannot see.
   */
  deleteAll?: boolean;
}) {
  const router = useRouter();
  const [sev, setSev] = useState<string | null>(lockSeverity);
  const [sort, setSort] = useState<SortKey>("severity");
  const [agreedOnly, setAgreedOnly] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  // Rows deleted this session. `router.refresh()` replaces `findings` with the
  // server's new list; this set only bridges the instant until that lands.
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  // Same bridge for the bulk delete, which removes rows the `removed` set has
  // not seen yet (rows off-screen under the current filter included).
  const [cleared, setCleared] = useState(false);

  const items = useMemo(
    () => (cleared ? [] : findings.filter((f) => !removed.has(f.id))),
    [findings, removed, cleared]
  );

  const agreedCount = useMemo(
    () => items.filter((f) => (f.corroboration ?? 0) >= AGREED).length,
    [items]
  );
  /** Whether any finding carries panel data at all — hides the control when none do. */
  const hasPanel = useMemo(() => items.some((f) => f.corroboration != null), [items]);

  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const f of items) c[f.severity] = (c[f.severity] ?? 0) + 1;
    return c;
  }, [items]);

  const rows = useMemo(() => {
    const bySev = sev ? items.filter((f) => f.severity === sev) : items.slice();
    const filtered = agreedOnly
      ? bySev.filter((f) => (f.corroboration ?? 0) >= AGREED)
      : bySev;
    return filtered.sort((a, b) => {
      if (sort === "severity") {
        const d = SEV_ORDER.indexOf(a.severity as never) - SEV_ORDER.indexOf(b.severity as never);
        if (d !== 0) return d;
        // Within a severity, corroboration outranks confidence: agreement
        // between independent models is evidence that no single model's
        // self-reported confidence can provide.
        return (b.corroboration ?? 0) - (a.corroboration ?? 0) || (b.confidence ?? 0) - (a.confidence ?? 0);
      }
      if (sort === "confidence") return (b.confidence ?? 0) - (a.confidence ?? 0);
      if (sort === "agreement") {
        return (b.corroboration ?? 0) - (a.corroboration ?? 0) || (b.confidence ?? 0) - (a.confidence ?? 0);
      }
      return attackLabel(a.attackType).localeCompare(attackLabel(b.attackType));
    });
  }, [items, sev, sort, agreedOnly]);

  function toggle(id: string) {
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // ---- Fix-prompt machinery ---------------------------------------------
  // The engine is pure and instant, so "copy" does not need a network round
  // trip: build the text on click, hand it to the clipboard, flash the button.
  const [copied, setCopied] = useState<string | null>(null);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  function flash(key: string) {
    setCopied(key);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopied(null), 1600);
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      flash(key);
    } catch {
      // Clipboard permission denied (usually a non-secure context): open the
      // prompt in a window the user can select and copy manually.
      const w = window.open("", "_blank", "width=720,height=840");
      if (w) {
        w.document.body.style.cssText =
          "font:13px/1.6 ui-monospace,monospace;padding:24px;white-space:pre-wrap";
        w.document.title = "RepoRadar fix prompt";
        w.document.body.textContent = text;
      }
    }
  }

  const toPromptFinding = (f: ExplorerFinding): FixPromptFinding => ({
    severity: f.severity,
    title: f.title,
    whatIsWrong: f.whatIsWrong,
    whyItMatters: f.whyItMatters,
    howToFix: f.howToFix,
    attackType: f.attackType,
    cwe: f.cwe,
    path: f.path,
    lines: f.lines,
    exploitPath: f.exploitPath,
    remediation: f.remediation,
  });

  async function copyOne(f: ExplorerFinding) {
    await copyText(f.id, buildFixPrompt(toPromptFinding(f)));
  }

  async function copyAll() {
    const name = projectName ?? "this project";
    await copyText("__all__", buildFixAllPrompt(items.map(toPromptFinding), name));
  }
  // -----------------------------------------------------------------------

  // ---- Bulk delete ------------------------------------------------------
  // Deliberately not a second step of the per-row flow: "all" crosses filters
  // and scans, so it is confirmed in a strip that states the count and what
  // survives, never as a button that fires on a second click in the toolbar.
  const [confirmingAll, setConfirmingAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [deleteAllError, setDeleteAllError] = useState<string | null>(null);

  async function removeAll() {
    setDeletingAll(true);
    setDeleteAllError(null);
    const res = await fetch("/api/findings", { method: "DELETE" }).catch(() => null);
    setDeletingAll(false);
    if (!res?.ok) {
      setDeleteAllError(
        res?.status === 401
          ? "Sign in again to delete."
          : res?.status === 429
            ? "Too many deletions. Try again later."
            : "Could not delete. Try again."
      );
      return;
    }
    setCleared(true);
    setConfirmingAll(false);
    setOpen(new Set());
    router.refresh();
  }
  // -----------------------------------------------------------------------

  const filt = (key: string) => counts[key] ?? 0;

  return (
    <section className="panel" id="findings">
      {!hideHead && (
        <header className="panel-head">
          <h2 className="panel-label">Findings</h2>
          <span className="panel-meta">
            {rows.length}
            {rows.length !== items.length && ` of ${items.length}`} shown
          </span>
        </header>
      )}

      {/* Filters: severity is the axis people triage on, so it gets the
          controls. Counts live on the chip, not in the label text. Every
          control here reads or narrows a list, so an empty list hides the row
          rather than offering "Fix all 0" and a filter for nothing. */}
      <div
        className={
          items.length === 0
            ? "hidden"
            : "flex flex-wrap items-center gap-2 border-b border-line px-3 py-2"
        }
      >
        <button
          type="button"
          className="btn btn-ghost h-7 px-2.5 py-0 font-mono text-[11px]"
          onClick={copyAll}
          title="Copy one prompt that fixes every finding below, most severe first"
        >
          <Icon name="copy" size={12} aria-hidden="true" />
          {copied === "__all__" ? "copied — paste into your AI" : `Fix all ${items.length} with AI`}
        </button>
        <span className="hidden font-mono text-[10.5px] text-mist sm:inline">
          paste into Cursor / Lovable / v0 / Claude
        </span>
        <span className="ml-auto" />
        <button
          type="button"
          className="filt"
          aria-pressed={sev === null}
          onClick={() => setSev(null)}
        >
          All
          <span className="opacity-70">{items.length}</span>
        </button>
        {SEV_ORDER.filter((s) => filt(s) > 0).map((s) => (
          <button
            key={s}
            type="button"
            className="filt"
            aria-pressed={sev === s}
            onClick={() => setSev(sev === s ? null : s)}
          >
            <span
              className="inline-block h-2 w-2 rounded-[2px]"
              style={{ background: SEV_COLOR[s] }}
              aria-hidden="true"
            />
            <span className={SEV_TEXT[s] ?? "text-mist"}>{SEV_LABEL[s]}</span>
            <span className="opacity-70">{filt(s)}</span>
          </button>
        ))}

        {/* Only offered when a panel actually ran. An "agreed" filter over a
            scan no model reviewed would be a control that cannot do anything. */}
        {hasPanel && (
          <button
            type="button"
            className="filt"
            aria-pressed={agreedOnly}
            onClick={() => setAgreedOnly((v) => !v)}
            title={`Findings reported independently by ${AGREED} or more models`}
          >
            agreed by 2+
            <span className="opacity-70">{agreedCount}</span>
          </button>
        )}

        <label className="ml-auto flex items-center gap-2">
          <span className="kicker">sort</span>
          <select
            className="input w-auto py-1 font-mono text-[11px]"
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
          >
            <option value="severity">Severity</option>
            <option value="confidence">Confidence</option>
            <option value="vector">Vector</option>
            {hasPanel && <option value="agreement">Model agreement</option>}
          </select>
        </label>

        {/* Destructive, account-wide, and the last control in the row: it sits
            where the hand does not travel while triaging. Colour is inline
            because `.btn-ghost` sets its own, and an unlayered class beats a
            utility — `text-crit` here would silently render fog. */}
        {deleteAll && items.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost h-7 px-2.5 py-0 font-mono text-[11px]"
            style={{ color: "var(--color-crit)" }}
            onClick={() => {
              setConfirmingAll(true);
              setDeleteAllError(null);
            }}
            title="Delete every finding on this dashboard"
          >
            <Icon name="trash" size={12} />
            Delete all
          </button>
        )}
      </div>

      {confirmingAll && (
        <div className="border-b border-line bg-crit/5 px-3 py-2.5">
          <p className="font-mono text-[11.5px] leading-relaxed text-fog">
            Delete all {items.length} {items.length === 1 ? "finding" : "findings"}? This
            clears every finding on this dashboard, from every scan, including the ones the
            current filter is hiding. The scans themselves stay. <strong>This cannot be undone.</strong>
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-ghost h-7 px-2.5 py-0 font-mono text-[11px]"
              style={{ color: "var(--color-crit)" }}
              onClick={removeAll}
              disabled={deletingAll}
            >
              <Icon name="trash" size={12} />
              {deletingAll ? "Deleting…" : `Delete all ${items.length}`}
            </button>
            <button
              type="button"
              className="btn btn-ghost h-7 px-2.5 py-0 font-mono text-[11px]"
              onClick={() => {
                setConfirmingAll(false);
                setDeleteAllError(null);
              }}
              disabled={deletingAll}
            >
              Cancel
            </button>
          </div>
          {deleteAllError && (
            <p className="mt-2 font-mono text-[11px] text-crit" role="alert">
              {deleteAllError}
            </p>
          )}
        </div>
      )}

      {rows.length === 0 ? (
        <p className="p-6 text-center font-mono text-[11.5px] text-mist">
          {items.length === 0
            ? "No findings — this report is empty."
            : "No findings match this filter."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">Sev</th>
                <th scope="col">Finding</th>
                {/* Vector and Location collapse below md: both are also shown in
                    the expanded row, so nothing becomes unreachable on a
                    phone — the table just stops needing a horizontal scroll. */}
                <th scope="col" className="hidden md:table-cell">
                  Vector
                </th>
                <th scope="col" className="hidden md:table-cell">
                  Location
                </th>
                <th scope="col" className="col-num">
                  Conf
                </th>
                <th scope="col" style={{ width: 40 }}>
                  <span className="sr-only">Details</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => {
                const isOpen = open.has(f.id);
                return (
                  <Fragment key={f.id}>
                    <tr className="data-row">
                      {/* Severity as a coloured mark, not a truncated word.
                          `crit` / `high` / `medi` were the severity cut to four
                          characters, which is not a word in any language. The
                          colour carries it now; the label stays for screen
                          readers and for a hover, so the column never depends on
                          hue alone. */}
                      <td>
                        <span
                          className={`inline-flex items-center ${SEV_TEXT[f.severity] ?? "text-mist"}`}
                          title={SEV_LABEL[f.severity] ?? f.severity}
                        >
                          <Icon name="alert" size={13} aria-hidden="true" />
                          <span className="sr-only">{SEV_LABEL[f.severity] ?? f.severity}</span>
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => toggle(f.id)}
                          className="flex items-start gap-2 text-left"
                          aria-expanded={isOpen}
                        >
                          <Icon
                            name={ATTACK_ICON[f.attackType] ?? "alert"}
                            size={14}
                            className="mt-0.5 shrink-0 text-mist"
                          />
                          <span className="font-medium text-fog hover:underline">
                            {f.title}
                          </span>
                          {/* Agreement at a glance. Short, non-wrapping and
                              bordered so it reads as metadata attached to the
                              finding rather than part of its title; the full
                              list of models is in the expanded row. */}
                          {(f.corroboration ?? 0) >= AGREED && (
                            <span
                              className="mt-px shrink-0 rounded-[3px] border border-line px-1 font-mono text-[10px] leading-[15px] text-mist"
                              title={`Independently reported by ${f.models?.length ?? f.corroboration}${
                                panelSize ? ` of ${panelSize}` : ""
                              } reviewers`}
                            >
                              {f.corroboration}
                              {panelSize ? `/${panelSize}` : ""}
                            </span>
                          )}
                        </button>
                      </td>
                      <td className="hidden font-mono text-[11.5px] text-mist md:table-cell">
                        <span className="block max-w-[150px] truncate">{attackLabel(f.attackType)}</span>
                      </td>
                      <td className="hidden font-mono text-[11.5px] text-mist md:table-cell">
                        <span className="block max-w-[220px] truncate">
                          {f.path}
                          {f.lines ? `:${f.lines}` : ""}
                        </span>
                      </td>
                      <td className="col-num">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="cov-track inline-block w-8 align-middle">
                            <span
                              className="cov-fill block"
                              style={{
                                width: `${f.confidence ?? 0}%`,
                                background: SEV_COLOR[f.severity] ?? "#878E96",
                              }}
                            />
                          </span>
                          {f.confidence != null ? `${f.confidence}%` : "—"}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          onClick={() => toggle(f.id)}
                          aria-expanded={isOpen}
                          aria-label={isOpen ? `Hide details for ${f.title}` : `Show details for ${f.title}`}
                          className="grid h-6 w-6 place-items-center rounded-[3px] border border-line text-mist transition-colors hover:border-fog hover:text-fog"
                        >
                          <Icon
                            name="chevron-down"
                            size={13}
                            style={{ transform: isOpen ? "rotate(180deg)" : "none", transition: "transform 160ms ease" }}
                          />
                        </button>
                      </td>
                    </tr>

                    {isOpen && (                          <tr>
                            <td colSpan={6} className="bg-ink/70 px-4 py-4">
                          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
                            {/* Plain English — the app's niche, kept in one
                                column and labelled so it reads as a brief. */}
                            <div className="space-y-3">
                              <div>
                                <p className="kicker" style={{ color: "var(--color-crit)" }}>
                                  What&apos;s wrong
                                </p>
                                <p className="mt-1 text-[13.5px] font-medium leading-relaxed text-fog">
                                  {f.whatIsWrong}
                                </p>
                              </div>
                              <div>
                                <p className="kicker">Why it matters</p>
                                <p className="mt-1 text-[13.5px] leading-relaxed text-mist">
                                  {f.whyItMatters}
                                </p>
                              </div>
                              <div className="rounded-[4px] border border-ok/35 bg-ok/6 p-3">
                                <div className="flex items-center justify-between gap-2">
                                  <p className="kicker" style={{ color: "var(--color-ok)" }}>
                                    How to fix it
                                  </p>
                                  <button
                                    type="button"
                                    className="btn btn-ghost h-6 shrink-0 px-2 py-0 font-mono text-[10.5px]"
                                    onClick={() => copyOne(f)}
                                    title="Copy a ready-to-paste prompt that makes your AI fix this finding"
                                  >
                                    <Icon name="copy" size={11} aria-hidden="true" />
                                    {copied === f.id ? "copied ✓" : "copy fix prompt"}
                                  </button>
                                </div>
                                <p className="mt-1 text-[13.5px] font-medium leading-relaxed text-fog">
                                  {f.howToFix}
                                </p>
                                {f.remediation && (
                                  <pre className="mt-2 overflow-x-auto rounded-[3px] border border-line bg-ink/70 p-2 font-mono text-[11.5px] text-fog">
                                    {f.remediation}
                                  </pre>
                                )}
                              </div>
                            </div>

                            {/* Machine facts, in a definition list so each value
                                is labelled — no guessing which mono string is what. */}
                            <dl className="h-fit rounded-[6px] border border-line bg-ink/60 p-3 text-[11.5px]">
                              <Meta label="CWE" value={f.cwe} />
                              <Meta label="Vector" value={attackLabel(f.attackType)} />
                              <Meta label="Source" value={f.source} />
                              <Meta
                                label="File"
                                value={f.path ? `${f.path}${f.lines ? `:${f.lines}` : ""}` : null}
                              />
                              <Meta
                                label="Confidence"
                                value={f.confidence != null ? `${f.confidence}%` : null}
                              />
                              <Meta
                                label="Agreement"
                                value={
                                  f.corroboration == null
                                    ? null
                                    : f.corroboration >= AGREED
                                      ? `${f.corroboration}${
                                          panelSize ? ` of ${panelSize}` : ""
                                        } models independently reported this`
                                      : `1${panelSize ? ` of ${panelSize}` : ""} model reported this — not corroborated`
                                }
                              />
                              {/* Which models agreed, named. The count is the
                                  signal; the names are what make it checkable. */}
                              {f.models && f.models.length > 0 && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  {Array.from({ length: f.models.length }, (_, i) => (
                                    <span
                                      key={i}
                                      className="rounded-[3px] border border-line px-1 font-mono text-[10.5px] text-mist"
                                    >
                                      reviewer {i + 1}
                                    </span>
                                  ))}
                                </div>
                              )}
                              <Meta label="Attack path" value={f.exploitPath} tone="crit" />
                              <div className="mt-2 border-t border-line pt-2">
                                <Dispute findingId={f.id} disputed={f.disputed} />
                              </div>
                              {deletable && (
                                <div className="mt-2 border-t border-line pt-2">
                                  <DeleteFinding
                                    findingId={f.id}
                                    title={f.title}
                                    onDeleted={() => {
                                      setRemoved((prev) => new Set(prev).add(f.id));
                                      router.refresh();
                                    }}
                                  />
                                </div>
                              )}
                            </dl>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Meta({
  label,
  value,
  tone,
}: {
  label: string;
  value: string | null;
  tone?: "crit";
}) {
  if (!value) return null;
  return (
    <div className="flex gap-2 py-0.5">
      <dt className="w-[86px] shrink-0 font-mono text-[10.5px] tracking-[0.08em] text-mist uppercase">
        {label}
      </dt>
      <dd className={`min-w-0 flex-1 break-words font-mono ${tone === "crit" ? "text-crit" : "text-fog"}`}>
        {value}
      </dd>
    </div>
  );
}

function Dispute({ findingId, disputed }: { findingId: string; disputed: boolean }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(disputed);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  if (done) {
    return <p className="font-mono text-[11px] text-mist">disputed — this trains the analyst</p>;
  }

  if (!open) {
    return (
      <button
        type="button"
        className="font-mono text-[11px] text-mist underline underline-offset-2 hover:text-fog"
        onClick={() => setOpen(true)}
      >
        this finding is wrong
      </button>
    );
  }

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const res = await fetch(`/api/findings/${findingId}/dispute`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason }),
        }).catch(() => null);
        setBusy(false);
        if (res?.ok) setDone(true);
      }}
    >
      <textarea
        className="input min-h-16 font-mono text-[11.5px]"
        placeholder="Why is this wrong?"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        required
        minLength={3}
        aria-label="Reason this finding is wrong"
      />
      <div className="flex gap-2">
        <button type="submit" className="btn btn-ghost px-2.5 py-1 text-[11px]" disabled={busy || reason.length < 3}>
          {busy ? "Sending…" : "Submit"}
        </button>
        <button
          type="button"
          className="btn btn-ghost px-2.5 py-1 text-[11px]"
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * Remove one finding from the report.
 *
 * Two steps on purpose: this is destructive and lives one click away from
 * "copy fix prompt". The delete only removes this check — the scan and its
 * other findings stay.
 */
function DeleteFinding({
  findingId,
  title,
  onDeleted,
}: {
  findingId: string;
  title: string;
  onDeleted: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/findings/${findingId}`, { method: "DELETE" }).catch(
      () => null
    );
    setBusy(false);
    if (!res?.ok) {
      setError(
        res?.status === 404
          ? "Already gone."
          : res?.status === 401
            ? "Sign in again to delete."
            : "Could not delete. Try again."
      );
      return;
    }
    onDeleted();
  }

  if (!open) {
    return (
      <button
        type="button"
        className="font-mono text-[11px] text-crit underline underline-offset-2 hover:opacity-80"
        onClick={() => setOpen(true)}
      >
        delete this finding
      </button>
    );
  }

  return (
    <div className="space-y-2">
      <p className="font-mono text-[11px] text-mist">
        Delete “{title}” from this report? The scan and its other findings stay.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-ghost px-2.5 py-1 text-[11px] text-crit"
          onClick={remove}
          disabled={busy}
        >
          {busy ? "Deleting…" : "Delete finding"}
        </button>
        <button
          type="button"
          className="btn btn-ghost px-2.5 py-1 text-[11px]"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          disabled={busy}
        >
          Cancel
        </button>
      </div>
      {error && (
        <p className="font-mono text-[11px] text-crit" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
