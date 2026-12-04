import { describe, it, expect } from "vitest";
import { hexToRgb } from "@/lib/hex-color";

/**
 * The scan progress shader reads its palette from CSS custom properties, and
 * `getComputedStyle` hands back `#fff` for `#FFFFFF`. The old 6-digit-only
 * parser rejected that, fell back to its dark default, and painted the empty
 * half of the bar black. These pin the serializations the browser can return.
 */
describe("hexToRgb", () => {
  const fallback: [number, number, number] = [0.02, 0.075, 0.055];

  it("reads the six-digit form the stylesheet writes", () => {
    expect(hexToRgb("#FFFFFF", fallback)).toEqual([1, 1, 1]);
    const [r, g, b] = hexToRgb("#0B3B2A", fallback);
    expect(r).toBeCloseTo(11 / 255);
    expect(g).toBeCloseTo(59 / 255);
    expect(b).toBeCloseTo(42 / 255);
  });

  it("expands the shorthand getComputedStyle actually returns", () => {
    expect(hexToRgb("#fff", fallback)).toEqual([1, 1, 1]);
    expect(hexToRgb("#0b3", fallback)).toEqual([0, 0xbb / 255, 0x33 / 255]);
  });

  it("ignores a trailing alpha pair", () => {
    expect(hexToRgb("#0B3B2A80", fallback)).toEqual(
      hexToRgb("#0B3B2A", fallback),
    );
  });

  it("falls back on anything unparseable instead of emitting NaN", () => {
    for (const bad of ["", "transparent", "rgb(1, 2, 3)", "#12", "#gggggg"]) {
      expect(hexToRgb(bad, fallback)).toEqual(fallback);
    }
  });
});
