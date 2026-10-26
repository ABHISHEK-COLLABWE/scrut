import { prisma } from "@vibesec/db";
import { getOwnerId, ownsResource } from "@/lib/auth";

export const runtime = "nodejs";
// Matches the scan route: the scan itself is bounded by its own maxDuration, so
// a stream never needs to outlive that by much. Kept at 60 because it is within
// every hosting plan's limit — a value above the plan's cap fails the deploy.
export const maxDuration = 60;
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
  const scan = await prisma.scan.findUnique({
    where: { id },
    select: { ownerId: true, status: true, riskScore: true, verdictSummary: true, error: true },
  });
  if (!scan || !ownsResource(scan.ownerId, ownerId)) {
    return new Response("not found", { status: 404 });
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
      const past = await prisma.scanEvent.findMany({
        where: { scanId: id },
        orderBy: { ts: "asc" },
        select: { ts: true, agent: true, level: true, message: true, meta: true },
      });
      for (const e of past) {
        send("event", toEvent(e));
        lastTs = e.ts;
      }

      send("status", {
        status: scan.status,
        riskScore: scan.riskScore,
        verdictSummary: scan.verdictSummary,
      });

      if (scan.status === "done" || scan.status === "failed") {
        finish(scan.status);
        return;
      }

      pump = setInterval(() => {
        if (closed) return;
        void (async () => {
          try {
            // `gt` on the last seen timestamp is enough because ts defaults to
            // now() and the pipeline writes one row at a time; ties are
            // resolved by the status check below finishing the stream.
            const fresh = await prisma.scanEvent.findMany({
              where: { scanId: id, ts: { gt: lastTs } },
              orderBy: { ts: "asc" },
              select: { ts: true, agent: true, level: true, message: true, meta: true },
            });
            for (const e of fresh) {
              send("event", toEvent(e));
              lastTs = e.ts;
            }

            const status = await prisma.scan.findUnique({
              where: { id },
              select: { status: true, riskScore: true, verdictSummary: true, error: true },
            });
            if (!status) return;
            scan.status = status.status;
            scan.riskScore = status.riskScore;
            scan.verdictSummary = status.verdictSummary;
            scan.error = status.error;
            if (status.status === "done" || status.status === "failed") finish(status.status);
          } catch {
            // Transient database error: keep the stream open for the next tick
            // rather than dropping the user's live view.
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
