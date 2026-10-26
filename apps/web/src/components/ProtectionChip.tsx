"use client";

import { useEffect, useState } from "react";
import Icon from "./Icon";

/**
 * The protection chip, in the dashboard header.
 *
 * Reads `/api/protection` once on mount and reports what the platform's own
 * edge rules are doing for this account. Silence is deliberate when Arcjet
 * is not configured: the chip renders nothing rather than advertising a
 * protection layer that is not there (the endpoint answers `enabled: false`
 * in that case, and the served page has one less claim to audit).
 */

interface ProtectionStatus {
  enabled: boolean;
  mode: string | null;
  rules: string[];
}

export default function ProtectionChip() {
  const [status, setStatus] = useState<ProtectionStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/protection")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: ProtectionStatus) => {
        if (!cancelled) setStatus(d);
      })
      .catch(() => {
        /* fetch or parse failed: chip stays as if disabled */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!status?.enabled) return null;

  return (
    <span
      className="hidden items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1 text-[11.5px] text-[#a1a1a1] sm:inline-flex"
      title={`Edge rules active${status.mode ? ` · ${status.mode} mode` : ""}: ${status.rules.join(", ")}`}
    >
      <Icon name="shield-check" size={12} className="text-ok" aria-hidden="true" />
      Protected
    </span>
  );
}
