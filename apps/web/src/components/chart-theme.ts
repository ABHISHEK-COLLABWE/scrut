/**
 * One source of truth for chart styling.
 *
 * recharts needs literal colour values, so these mirror the CSS custom
 * properties in globals.css. Keeping them here means a palette change is one
 * edit instead of a hunt through every chart.
 */

export const SEV_ORDER = ["critical", "high", "medium", "low", "info"] as const;
export type Severity = (typeof SEV_ORDER)[number];

export const SEV_COLOR: Record<string, string> = {
  critical: "#B23A3A",
  high: "#C07A2E",
  medium: "#A8873B",
  low: "#38767A",
  info: "#47626F",
};

export const SEV_LABEL: Record<string, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
  info: "Info",
};

/** Distinct enough at small sizes and in print. */
export const ATTACK_COLOR = [
  "#B23A3A",
  "#C07A2E",
  "#A8873B",
  "#38767A",
  "#4C8C4A",
  "#47626F",
  "#2E5A6B",
  "#0F2D38",
];

export const ATTACK_LABEL: Record<string, string> = {
  "auth-bypass": "Auth Bypass",
  "secret-leak": "Secret Leak",
  "sql-injection": "SQL Injection",
  "cross-site-scripting": "Cross-Site Scripting",
  "denial-of-service": "Denial of Service",
  "information-disclosure": "Information Disclosure",
  "credential-exposure": "Exposed Credentials",
  "security-misconfiguration": "Misconfiguration",
};

export function attackLabel(key: string): string {
  return ATTACK_LABEL[key] ?? key.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export const AXIS_TICK = {
  fill: "#7C8C93",
  fontSize: 10.5,
  fontFamily: "var(--font-mono)",
} as const;

export const GRID_STROKE = "#C9B697";

export const TOOLTIP_STYLE = {
  background: "#EAE1CE",
  border: "1px solid #BFAE8F",
  borderRadius: 4,
  fontFamily: "var(--font-mono)",
  fontSize: 11.5,
  padding: "6px 9px",
  color: "#0F2D38",
} as const;

export const TOOLTIP_LABEL_STYLE = { color: "#47626F", marginBottom: 2 } as const;

/** Score bands: shared by the gauge, the chip, and the report rail. */
export function riskColor(score: number): string {
  if (score >= 70) return "#B23A3A";
  if (score >= 40) return "#C07A2E";
  if (score >= 20) return "#A8873B";
  return "#4C8C4A";
}

export function riskLabel(score: number): string {
  if (score >= 80) return "Critical";
  if (score >= 60) return "High";
  if (score >= 40) return "Medium";
  if (score >= 20) return "Low";
  return "Contained";
}

/** Bucket a 0-100 risk score into a severity name. */
export function scoreToSeverity(score: number): string {
  if (score >= 70) return "critical";
  if (score >= 40) return "high";
  if (score >= 20) return "medium";
  return "low";
}

export function countBySeverity(findings: Array<{ severity: string }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of findings) out[f.severity] = (out[f.severity] ?? 0) + 1;
  return out;
}

export function countByAttack(findings: Array<{ attackType: string }>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of findings) out[f.attackType] = (out[f.attackType] ?? 0) + 1;
  return out;
}
