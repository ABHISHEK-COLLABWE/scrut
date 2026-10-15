/**
 * One source of truth for chart styling.
 *
 * recharts needs literal colour values, so these mirror the CSS custom
 * properties in globals.css. Keeping them here means a palette change is one
 * edit instead of a hunt through every chart.
 *
 * Palette rule for this build: red, green, black — shades and hues only, no
 * pure primaries. Severity reads as traffic lights on black: severe bugs are
 * red (bright → deep), the middle is neutral grey (a shade of black), and
 * anything safe to ignore is green.
 */

export const SEV_ORDER = ["critical", "high", "medium", "low", "info"] as const;
export type Severity = (typeof SEV_ORDER)[number];

/* Severity reads the CSS custom properties instead of repeating the hexes:
   the reference pages re-skin those properties (see .ref-scope), and a second
   copy of the ramp in TypeScript is what left the findings table showing the
   old salmon bars next to the new crimson chips. `var()` resolves in SVG
   presentation attributes too, so the charts follow the same tokens. */
export const SEV_COLOR: Record<string, string> = {
  critical: "var(--color-crit)",
  high: "var(--color-high)",
  medium: "var(--color-med)",
  low: "var(--color-low)",
  info: "var(--color-mist)",
};

export const SEV_LABEL: Record<string, string> = {
  critical: "Critical",
  high: "High",
  medium: "Medium",
  low: "Low",
  info: "Info",
};

/**
 * The text form of the same ramp: one rung, one colour, both forms.
 *
 * `SEV_COLOR` paints data (a bar, a dot, a progress fill) and holds `var()`
 * references; these are the Tailwind utilities for colouring *words*. They sit
 * beside each other so a rung has one colour in both forms — the findings
 * table used to colour a severity word from the CSS `.chip-*` classes while the
 * verdict tally took it from the ramp, which is how two rungs drifted onto one
 * colour (medium and the body copy were both #a1a1a1).
 */
export const SEV_TEXT: Record<string, string> = {
  critical: "text-crit",
  high: "text-high",
  medium: "text-med",
  low: "text-low",
  info: "text-mist",
};

/** Red↔green family for categorical series (attack mix). */
export const ATTACK_COLOR = [
  "#FF6B6B",
  "#E05555",
  "#9A9A9A",
  "#3FD68F",
  "#2FBF7C",
  "#5F7A6C",
  "#C96A6A",
  "#476B58",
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
  fill: "#5F7A6C",
  fontSize: 10.5,
  fontFamily: "var(--font-mono)",
} as const;

export const GRID_STROKE = "#16241C";

/** The primary data stroke — brand green on black. */
export const DATA_INK = "#2BE382";

/** Recharts' hover band over a bar/point. */
export const HOVER_FILL = "rgba(66,255,158,0.08)";

export const TOOLTIP_STYLE = {
  background: "#0B130E",
  border: "1px solid #1C3527",
  borderRadius: 4,
  fontFamily: "var(--font-mono)",
  fontSize: 11.5,
  padding: "6px 9px",
  color: "#D6F5E4",
} as const;

export const TOOLTIP_LABEL_STYLE = { color: "#5F7A6C", marginBottom: 2 } as const;

/** Series colour inside the tooltip box, which is legible on the dark panel. */
export const TOOLTIP_ITEM_STYLE = { color: "#D6F5E4" } as const;

/** Score bands: shared by the gauge, the chip, and the report rail. */
export function riskColor(score: number): string {
  if (score >= 70) return "var(--color-crit)";
  if (score >= 40) return "var(--color-high)";
  if (score >= 20) return "var(--color-med)";
  return "var(--color-low)";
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
