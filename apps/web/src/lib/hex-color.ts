/**
 * Parse a CSS colour token into the 0–1 RGB triplet a WebGL uniform wants.
 *
 * The shader palettes live in CSS custom properties so the effect and its CSS
 * fallback cannot drift. That works only if the parser accepts what
 * `getComputedStyle` actually returns: Chrome serializes `#FFFFFF` as `#fff`,
 * so a 6-digit-only parser rejects the white track, silently uses the dark
 * fallback, and paints the empty half of the progress bar black.
 */
export function hexToRgb(
  value: string,
  fallback: [number, number, number],
): [number, number, number] {
  let hex = value.trim().replace(/^#/, "");
  // Expand shorthand (#fff, #ffff) and drop an alpha pair (#rrggbbaa).
  if (hex.length === 3 || hex.length === 4) {
    hex = hex
      .slice(0, 3)
      .split("")
      .map((c) => c + c)
      .join("");
  } else if (hex.length === 8) {
    hex = hex.slice(0, 6);
  }
  if (!/^[0-9a-f]{6}$/i.test(hex)) return fallback;
  const n = Number.parseInt(hex, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
