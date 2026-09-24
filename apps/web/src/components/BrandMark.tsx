/**
 * Secura mark.
 *
 * Vector: an open loop bridged by a bar, drawn as geometry so it is crisp at
 * 18px in the nav and at any size in the hero, on any surface.
 *
 * The moss ramp is the brand's material: it is reused by the wordmark
 * (`.chrome-text`) and the primary button so the three read as one system.
 * Widths are in the 44-unit viewBox, so a caller only picks the height.
 */
export default function BrandMark({
  size = 22,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 44 44"
      width={size}
      height={size}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="lg-chrome" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4A6B54" />
          <stop offset="0.52" stopColor="#35503E" />
          <stop offset="1" stopColor="#28402F" />
        </linearGradient>
      </defs>

      {/* The loop: a ring left open where the bar crosses it. */}
      <path
        d="M37.84 19.77A16 16 0 1 1 36.73 28.25"
        fill="none"
        stroke="url(#lg-chrome)"
        strokeWidth="6.5"
        strokeLinecap="round"
      />

      {/* The bar, sitting in the open segment. */}
      <rect x="17.5" y="20.75" width="23" height="6.5" rx="3.25" fill="url(#lg-chrome)" />
    </svg>
  );
}
