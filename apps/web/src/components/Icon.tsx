import type { SVGProps } from "react";

/**
 * Inline SVG icons, 24x24, stroke-based, inheriting currentColor.
 *
 * Deliberately a local set rather than emoji: emoji render differently on every
 * OS, can't inherit colour, and read as decoration instead of a control or a
 * data label. This is a data product — glyphs have to be consistent.
 */

const PATHS = {
  shield: ["M12 3l7 3v5.5c0 4.6-3 7.7-7 9.5-4-1.8-7-4.9-7-9.5V6z"],
  "shield-check": [
    "M12 3l7 3v5.5c0 4.6-3 7.7-7 9.5-4-1.8-7-4.9-7-9.5V6z",
    "M9 12l2 2 4-4.2",
  ],
  "lock-open": [
    "M5 11h14v10H5z",
    "M8.2 11V7.2A3.8 3.8 0 0116 6.4",
  ],
  key: [
    "M16.2 4.8a3.6 3.6 0 11-3.2 5.3L4 19.1V21h2.4v-2.1h2.1v-2.1L11 14a3.6 3.6 0 015.2-9.2z",
  ],
  database: [
    "M4 6.2c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3z",
    "M4 6.2v11.6c0 1.7 3.6 3 8 3s8-1.3 8-3V6.2",
    "M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  ],
  code: ["M9.5 18L4 12l5.5-6", "M14.5 6l5.5 6-5.5 6"],
  bolt: ["M13.5 2.5L4.5 14H11l-.8 7.5L19.5 10H13z"],
  eye: [
    "M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z",
    "M12 9.4a2.6 2.6 0 100 5.2 2.6 2.6 0 000-5.2z",
  ],
  sliders: [
    "M4 7.5h9M17 7.5h3M4 16.5h4M12 16.5h8",
    "M13 7.5a2 2 0 104 0 2 2 0 00-4 0zM8 16.5a2 2 0 104 0 2 2 0 00-4 0z",
  ],
  alert: ["M12 3.2L21.6 20H2.4z", "M12 9.5v4.6", "M12 17.2v.1"],
  "arrow-left": ["M19.5 12h-14", "M11.5 5.5L5 12l6.5 6.5"],
  "arrow-right": ["M4.5 12h14", "M12.5 5.5l6.5 6.5-6.5 6.5"],
  "arrow-up-right": ["M7 17L17 7", "M8.4 7H17v8.6"],
  "arrow-down": ["M12 5v14", "M5.4 12.6L12 19.2l6.6-6.6"],
  check: ["M5 12.6l4.8 4.8L19.4 6.8"],
  "chevron-down": ["M6.5 9.5l5.5 5.5 5.5-5.5"],
  filter: ["M3.5 5.5h17l-6.8 7.8V20l-3.4 1.6v-8.3z"],
  search: ["M10.5 17.5a7 7 0 100-14 7 7 0 000 14z", "M15.6 15.6L21 21"],
  activity: ["M2.5 12.5h4l2.8-7.5 4.4 14 2.6-6.5h5.2"],
  clock: ["M12 21a9 9 0 100-18 9 9 0 000 18z", "M12 7.2V12l3.2 2"],
  target: [
    "M12 21a9 9 0 100-18 9 9 0 000 18z",
    "M12 16.4a4.4 4.4 0 100-8.8 4.4 4.4 0 000 8.8z",
    "M12 13.6a1.6 1.6 0 100-3.2 1.6 1.6 0 000 3.2z",
  ],
  download: ["M12 3.5v11.4", "M7.4 10.6L12 15.2l4.6-4.6", "M4.5 19.5h15"],
  file: ["M14 3.5H7.4a1 1 0 00-1 1v15a1 1 0 001 1h9.2a1 1 0 001-1V7z", "M14 3.5V7h3.6"],
  folder: ["M3.5 6.5h5.2l1.8 2.2h10v10.8h-17z", "M3.5 6.5v13"],
  home: ["M4 11l8-7 8 7", "M6.4 9.4v10.1h11.2V9.4", "M10.2 19.5v-5.2h3.6v5.2"],
  users: [
    "M8.4 11.2a3.2 3.2 0 100-6.4 3.2 3.2 0 000 6.4z",
    "M2.8 19.6c0-3.1 2.5-5.2 5.6-5.2s5.6 2.1 5.6 5.2",
    "M15.8 8.6a2.7 2.7 0 11-1.3 5.1",
    "M15.9 14.9c2.7.4 4.9 2.3 4.9 4.7",
  ],
  user: [
    "M12 11.6a3.9 3.9 0 100-7.8 3.9 3.9 0 000 7.8z",
    "M4.4 20.8c0-3.4 3.4-5.7 7.6-5.7s7.6 2.3 7.6 5.7",
  ],
  "file-text": [
    "M14 3.5H7.4a1 1 0 00-1 1v15a1 1 0 001 1h9.2a1 1 0 001-1V7z",
    "M14 3.5V7h3.6",
    "M9.6 12.2h4.8",
    "M9.6 15.6h4.8",
  ],
  ellipsis: ["M4.8 12h.02", "M12 12h.02", "M19.2 12h.02"],
  "trend-up": ["M3.5 16.5l5.4-5.4 3.4 3.4 8.2-8", "M15.5 6.5h5v5"],
  "trend-down": ["M3.5 7.5l5.4 5.4 3.4-3.4 8.2 8", "M15.5 17.5h5v-5"],
  "trend-flat": ["M3.5 12h17"],
  server: [
    "M3.8 4.5h16.4v5.6H3.8z",
    "M3.8 13.9h16.4v5.6H3.8z",
    "M7 7.3v.1M7 16.7v.1",
  ],
  gauge: ["M12 20a8 8 0 100-16 8 8 0 000 16z", "M12 12l4-3.2"],
  layers: ["M12 3.5l8.5 4.6L12 12.7 3.5 8.1z", "M3.5 12.4L12 17l8.5-4.6", "M3.5 16.4l8.5 4.6 8.5-4.6"],
  list: ["M8 6.5h12M8 12h12M8 17.5h12", "M3.6 6.5h.1M3.6 12h.1M3.6 17.5h.1"],
  copy: ["M9.5 9.5h10v10h-10z", "M14.5 5.5h-9v9"],
  trash: [
    "M4.5 7h15",
    "M9.6 7V4.9h4.8V7",
    "M6.7 7l.8 12.2a1 1 0 001 .9h7a1 1 0 001-.9L17.3 7",
    "M10.3 10.7v6.1M13.7 10.7v6.1",
  ],
} as const;

export type IconName = keyof typeof PATHS;

interface IconProps extends Omit<SVGProps<SVGSVGElement>, "name"> {
  name: IconName;
  size?: number;
}

export default function Icon({ name, size = 16, className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {PATHS[name].map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

/**
 * Findings carry an attack-type string from the scanner. This maps each to a
 * glyph so a row is identifiable at a glance without reading the title.
 */
export const ATTACK_ICON: Record<string, IconName> = {
  "auth-bypass": "lock-open",
  "secret-leak": "key",
  "sql-injection": "database",
  "cross-site-scripting": "code",
  "denial-of-service": "bolt",
  "information-disclosure": "eye",
  "credential-exposure": "key",
  "security-misconfiguration": "sliders",
};
