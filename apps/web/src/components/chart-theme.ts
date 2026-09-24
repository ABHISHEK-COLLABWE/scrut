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
  critical: "#FF5C5C",
  high: "#FF9F45",
  medium: "#E4C25C",
  low: "#5FA8E8",
  info: "#878E96",
};

export const SEV_LABEL: Record<string, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
  info: "Info",
};

/** Distinct enough at small sizes, in print, and against the dark panel. */
export const ATTACK_COLOR = [
  "#FF5C5C",
  "#FF9F45",
  "#E4C25C",
  "#5FA8E8",
  "#4ADEA0",
  "#A78BFA",
  "#F472B6",
  "#38BDF8",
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
  "suspicious-code": "Suspicious Code",
};

export function attackLabel(key: string): string {
  return ATTACK_LABEL[key] ?? key.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export const AXIS_TICK = {
  fill: "#878E96",
  fontSize: 10.5,
  fontFamily: "var(--font-mono)",
} as const;

export const GRID_STROKE = "#202429";

/** The primary data stroke on a dark ground — chrome, not a hue. */
export const DATA_INK = "#E9ECEF";

/** Recharts' hover band over a bar/point. */
export const HOVER_FILL = "rgba(255,255,255,0.06)";

export const TOOLTIP_STYLE = {
  background: "#15181C",
  border: "1px solid #2B3037",
  borderRadius: 4,
  fontFamily: "var(--font-mono)",
  fontSize: 11.5,
  padding: "6px 9px",
  color: "#E9ECEF",
} as const;

export const TOOLTIP_LABEL_STYLE = { color: "#878E96", marginBottom: 2 } as const;

/** Series colour inside the tooltip box, which is legible on the dark panel. */
export const TOOLTIP_ITEM_STYLE = { color: "#E9ECEF" } as const;

/** Score bands: shared by the gauge, the chip, and the report rail. */
export function riskColor(score: number): string {
  if (score >= 70) return "#FF5C5C";
  if (score >= 40) return "#FF9F45";
  if (score >= 20) return "#E4C25C";
  return "#4ADEA0";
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
