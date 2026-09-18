import { scoreToSeverity, riskLabel } from "./chart-theme";

/**
 * Risk score chip. Shows the number *and* the band word, so it works in a
 * table cell, a screenshot, or a greyscale print without relying on colour.
 */
export default function SeverityChip({ score }: { score: number }) {
  const sev = scoreToSeverity(score);
  return (
    <span className={`chip chip-${sev}`}>
      <span className="font-bold">{score}</span>
      <span className="opacity-60">/100</span>
      <span className="ml-0.5">{riskLabel(score)}</span>
    </span>
  );
}
