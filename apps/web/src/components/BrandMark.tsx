
/**
 * The mark: a ring left open where a bar crosses it.
 *
 * Painted in `currentColor`, so it is white on the dark app pages and black on
 * the white landing page without a variant prop — and without a gradient id
 * that two marks on one page would both claim.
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
      {/* The loop. */}
      <path
        d="M37.84 19.77A16 16 0 1 1 36.73 28.25"
        fill="none"
        stroke="currentColor"
        strokeWidth="6.5"
        strokeLinecap="round"
      />

      {/* The bar, sitting in the open segment. */}
      <rect x="17.5" y="20.75" width="23" height="6.5" rx="3.25" fill="currentColor" />
    </svg>
  );
}
