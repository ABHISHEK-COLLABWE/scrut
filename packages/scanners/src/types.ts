export interface Scanner {
  name: string;
  /** Returns false when the binary is unavailable; the runner then skips it. */
  available(): Promise<boolean>;
  run(repoPath: string, signal?: AbortSignal): Promise<{ raw: unknown[]; warnings: string[] }>;
}

export function resolveBin(envVar: string, fallback: string): string {
  return process.env[envVar]?.trim() || fallback;
}
