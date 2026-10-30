import { statfs, stat } from "node:fs/promises";
import { tmpdir } from "node:os";

export const dynamic = "force-dynamic";

/**
 * TEMPORARY ops probe — measures the function's filesystem once, then the
 * file comes off the deployment. Returns aggregate volume numbers only: no
 * secrets, no paths beyond the standard mount points, no write access.
 */
export async function GET() {
  const targets: Array<[string, string]> = [
    ["slash", "/"],
    ["task", process.cwd()],
    ["tmp", tmpdir()],
  ];
  const volumes: Record<string, unknown> = {};
  for (const [label, path] of targets) {
    try {
      const fs = await statfs(path);
      const st = await stat(path);
      const bsize = Number(fs.bsize);
      volumes[label] = {
        path,
        device: st.dev,
        blockSize: bsize,
        totalBytes: Number(fs.blocks) * bsize,
        freeBytes: Number(fs.bavail) * bsize,
      };
    } catch (err) {
      volumes[label] = { path, error: String(err).slice(0, 80) };
    }
  }
  return Response.json(
    { tmpdir: tmpdir(), volumes },
    { headers: { "Cache-Control": "no-store" } }
  );
}
