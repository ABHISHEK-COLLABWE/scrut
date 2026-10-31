import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Live-graph responsiveness contracts.
 *
 * Born of a real complaint: mid-scan the map froze on a transient stream
 * drop (the eager `es.onerror → es.close()` defeated EventSource's own
 * auto-reconnect), and at completion the page sat on a "finished-looking"
 * graph for seconds while the paced backlog drained before the findings
 * swap. And underneath both, the stream's pump paid two cross-region round
 * trips per tick, so events arrived ~2s late. These read the three moving
 * parts' source so none of those failure modes quietly returns.
 */
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");

const pacer = read("../apps/web/src/lib/use-paced-events.ts");
const dashboard = read("../apps/web/src/components/LiveScanGraph.tsx");
const report = read("../apps/web/src/components/ReportView.tsx");
const stream = read("../apps/web/src/app/api/scans/[id]/events/route.ts");

describe("paced events fast-forward", () => {
  it("flush() exists on the hook and caps the beat at the brisk end", () => {
    expect(pacer).toContain("flush: () => void;");
    expect(pacer).toContain("const delay = fast.current ? 40 :");
    expect(pacer).toContain("return { events, push, draining, flush };");
  });

  it("flush pulls the pending slow beat forward instead of waiting it out", () => {
    const iClear = pacer.indexOf("clearTimeout(timer.current);");
    const iSchedule = pacer.indexOf("timer.current = setTimeout(drain, 40);");
    expect(iClear).toBeGreaterThan(-1);
    expect(iSchedule).toBeGreaterThan(iClear);
  });
});

describe("transient stream drops reconnect instead of freezing", () => {
  // Between the `es.onerror` assignment and the cleanup return there must be
  // the readyState guard and no close: EventSource retries on its own, and
  // the eager close flipped the map to its finished state mid-scan.
  const onerrorBody = (src: string) =>
    src.slice(src.indexOf("es.onerror"), src.indexOf("return () => es.close();"));

  it("the dashboard's live card survives a blip", () => {
    expect(onerrorBody(dashboard)).toContain("es.readyState === EventSource.CLOSED");
    expect(onerrorBody(dashboard)).not.toContain("es.close()");
  });

  it("the report board does the same", () => {
    expect(onerrorBody(report)).toContain("es.readyState === EventSource.CLOSED");
    expect(onerrorBody(report)).not.toContain("es.close()");
  });
});

describe("the completion hand-off responds immediately", () => {
  it("terminal status flushes, closes the stream, then settles — in that order", () => {
    for (const src of [dashboard, report]) {
      const iFlush = src.indexOf("flush();");
      const iClose = src.indexOf("es.close();", iFlush);
      const iSettle = src.indexOf("const settle = async () => {", iFlush);
      expect(iFlush).toBeGreaterThan(-1);
      // Close BEFORE settle: after the terminal status the endpoint ends
      // the connection, and an open EventSource would auto-reconnect and
      // replay the whole transcript into the pacer a second time.
      expect(iClose).toBeGreaterThan(iFlush);
      expect(iSettle).toBeGreaterThan(iClose);
    }
  });

  it("the report's hand-off runs exactly once", () => {
    // The status event arrives twice (replay + terminal poll); without the
    // guard a second invocation re-ran the settle and the summary fetch.
    expect(report).toContain("if (handled.current) return;");
  });
});

describe("the stream pump keeps up", () => {
  it("events and status share one tick's wall clock, not two round trips", () => {
    expect(stream).toContain("Promise.all([");
  });

  it("a tick that outlasts the interval cannot interleave sends", () => {
    expect(stream).toContain("pumping = false;");
  });
});

describe("the stream pump loses nothing", () => {
  it("re-reads the boundary millisecond instead of skipping same-ms steps", () => {
    // Two pipeline steps can share a timestamp. A `ts > lastTs` tail would
    // drop the second one forever; the tail re-reads the boundary and drops
    // only ids this stream already sent at it.
    expect(stream).toContain("data.events.listAfter(id, new Date(lastTs.getTime() - 1))");
    expect(stream).toContain("boundaryIds.has(e.id)");
    expect(stream).toContain("boundaryIds = new Set([e.id])");
  });

  it("one owner cannot stack unlimited long-lived streams", () => {
    // Each open pins an invocation for five minutes and polls the two hottest
    // reads — an unthrottled loop here is the app's most expensive traffic.
    expect(stream).toContain("rateLimit(`events:${ownerId}`");
    expect(stream).toContain("tooMany(rl.retryAfterSec");
  });
});

describe("the drawn confirm stream stays drawing-paced", () => {
  const pipeline = read("../apps/web/src/lib/pipeline/index.ts");

  // The drawing loop emits, then sleeps to the next beat. A per-item
  // `await flushEvents()` once turned every connector into sleep + full
  // insert — 19 findings paid ~58 s of tail on 2026-10-30 (scan cmvv5bcm1)
  // while the stagger's whole budget is ~12 s. Order is preserved by the
  // emit chain itself; the connection pool is still protected by the single
  // flush before the findings transaction.
  const loop = /for \(const f of graphFindings\.findings\) \{[\s\S]{0,420}?if \(staggerMs > 0\) await sleep\(staggerMs\);/.exec(pipeline)?.[0] ?? "";

  it("arrival pacing only — no insert await inside the drawn loop", () => {
    expect(loop).toContain(`emit("SYSTEM", "success",`);
    expect(loop).toContain(`if (staggerMs > 0) await sleep(staggerMs);`);
    expect(loop).not.toContain("flushEvents");
  });

  it("each insert reports its own wall cost into the transcript", () => {
    expect(pipeline).toContain("const writeTimings: Array<{ ms: number; kind: string }> = [];");
    expect(pipeline).toContain("writeTimings.push({ ms: Date.now() - t0, kind });");
    expect(pipeline).toContain("writeMs,");
  });

  it("the meta type contract carries the timing summary", () => {
    expect(read("../apps/web/src/lib/scan-graph.ts")).toContain(
      "writeMs?: Record<string, { n: number; mean: number; max: number }>;"
    );
  });
});
