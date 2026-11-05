import { data } from "@vibesec/db";
import { getOwnerId, ownsResource } from "@/lib/auth";
import { rateLimit, tooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";
// The stream must be able to live as long as the scan itself, else the viewer
// hangs just when the report is finishing. Fluid compute raises the ceiling
// (vercel.json) to the maxDuration the scan route pins, so both agree at 300s.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Live scan transcript.
 *
 * One source of truth: rows in `ScanEvent`. The pipeline writes every step there
 * as it happens, so this endpoint replays what already happened and then tails
 * the table for new rows. There is no pub/sub transport to keep in sync, which
 * matters on serverless where an in-memory subscriber would not survive between
 * invocations anyway.
 *
 * Status is polled too, and that is the part that makes this robust: if the
 * pipeline dies mid-scan nothing will ever write a final event, and without the
 * status check a client would sit on a dead stream forever.
 */
export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // A report exposes file paths, attack paths and where secrets live. Scan ids
  // are short, so an unscoped stream would leak someone else's report. 404
  // rather than 403 so we never confirm which ids exist.
  const ownerId = await getOwnerId();
  const scan = await data.scans.get(id);
  if (!scan || !ownsResource(scan.ownerId, ownerId)) {
    return new Response("not found", { status: 404 });
  }

  // Each open pins an invocation for up to five minutes and polls the two
  // hottest reads every 1.2s, so an owner looping this endpoint would multiply
  // the app's most expensive traffic. Process-local like every other limit
  // here: a real cap per instance, a best-effort one across them.
  const rl = rateLimit(`events:${ownerId}`, 20, 10 * 60 * 1000);
  if (!rl.ok) {
    return tooMany(rl.retryAfterSec, "Too many live streams opened. Reload in a moment.");
  }

  const encoder = new TextEncoder();
  let closed = false;
  let pump: ReturnType<typeof setInterval> | null = null;
  let heartbeat: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true; // client gone
        }
      };

      const stop = () => {
        closed = true;
        if (pump) clearInterval(pump);
        if (heartbeat) clearInterval(heartbeat);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      /** Meta is how the pipeline ships structured graph data (file ring,
          scanner candidates, confirmed findings) on the same rows the
          transcript reads — one transport, two consumers. */
      const toEvent = (e: {
        ts: Date;
        agent: string;
        level: string;
        message: string;
        meta?: unknown;
      }) => ({
        ts: e.ts.toISOString(),
        agent: e.agent,
        level: e.level,
        message: e.message,
        ...(e.meta ? { meta: e.meta } : {}),
      });

      const finish = (status: string) => {
        if (closed) return;
        send("status", {
          status,
          riskScore: scan.riskScore,
          verdictSummary: scan.verdictSummary,
          error: scan.error,
        });
        send("end", { status });
        stop();
      };

      // Replay everything recorded so far, so a reload mid-scan or a report
      // opened later still shows the full transcript.
      let lastTs = new Date(0);
      const past = await data.events.listByScan(id);
      for (const e of past) {
        send("event", toEvent(e));
        lastTs = e.ts;
      }
      // Several steps can land in the same millisecond. A `ts > lastTs` tail
      // would skip the second one forever, so the tail re-reads the boundary
      // millisecond and drops only the rows already sent at it.
      let boundaryIds = new Set(
        past.filter((e) => e.ts.getTime() === lastTs.getTime()).map((e) => e.id)
      );

      send("status", {
        status: scan.status,
        riskScore: scan.riskScore,
        verdictSummary: scan.verdictSummary,
      });

      if (scan.status === "done" || scan.status === "failed") {
        finish(scan.status);
        return;
      }

      // Both reads every tick: the fresh events and the row's status. They
      // used to run back-to-back, and on the cross-region database that is
      // two full round trips per tick — each "live" update lagged a solid
      // ~2s behind the run. Awaiting them together shares the wall clock.
      // The busy flag keeps a tick's work outlasting the interval from
      // interleaving two bodies' sends out of order.
      let pumping = false;
      pump = setInterval(() => {
        if (closed || pumping) return;
        pumping = true;
        void (async () => {
          try {
            const [fresh, status] = await Promise.all([
              // `lastTs - 1` re-reads the boundary millisecond; the id set
              // below removes what this stream already sent from it.
              data.events.listAfter(id, new Date(lastTs.getTime() - 1)),
              data.scans.get(id),
            ]);
            for (const e of fresh) {
              const ts = e.ts.getTime();
              if (ts === lastTs.getTime()) {
                if (boundaryIds.has(e.id)) continue;
                boundaryIds.add(e.id);
              } else if (ts > lastTs.getTime()) {
                lastTs = e.ts;
                boundaryIds = new Set([e.id]);
              }
              send("event", toEvent(e));
            }
            // A row that vanished means the owner deleted the scan mid-watch.
            // Skip the tick rather than acting on a status that no longer
            // exists: the browser's next reconnect 404s on the gone row and
            // ends the feed the normal way. A transient database error is a
            // throw, not a null, so it takes the catch below and never lands
            // here.
            if (!status) return;
            scan.status = status.status;
            scan.riskScore = status.riskScore;
            scan.verdictSummary = status.verdictSummary;
            scan.error = status.error;
            if (status.status === "done" || status.status === "failed") finish(status.status);
          } catch {
            // Transient database error: keep the stream open for the next tick
            // rather than dropping the user's live view.
          } finally {
            pumping = false;
          }
        })();
      }, 1200);

      heartbeat = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: hb\n\n`));
        } catch {
          closed = true;
          if (pump) clearInterval(pump);
        }
      }, 15_000);

      req.signal.addEventListener("abort", () => {
        closed = true;
        if (pump) clearInterval(pump);
        if (heartbeat) clearInterval(heartbeat);
      });
    },
    cancel() {
      closed = true;
      if (pump) clearInterval(pump);
      if (heartbeat) clearInterval(heartbeat);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
