/** Mirrors the shape exported by index.js — plain records, the same shapes Tailwind's
 * `theme.extend` accepts, plus the raw palette/motion values for JS consumers. */
type Scale = Record<string, string>;
type CubicBezier = [number, number, number, number];

interface UiTokens {
  /** Brand themes by id — each a set of `:root[data-brand="<id>"]` variable overrides (empty for `default`). */
  themes: Record<
    string,
    {
      label: string;
      /** The storefront's structural preset (`classic` = the base design). */
      layout: string;
      cssVariables: Record<string, string>;
      /** Inside the dark-palette sections the theme renders light. */
      bandVariables: Record<string, string>;
      /** Which sections (`data-band`) render light: `null` = every `.ui-band-inverse`. */
      lightBandRoles: string[] | null;
      /** Inside the dark-palette sections that stay dark. */
      darkBandVariables: Record<string, string>;
      /** A band given its own tone in the Storefront Studio (`.ui-band-inverse[data-tone="light"|"dark"]`). */
      toneVariables: { light: Record<string, string>; dark: Record<string, string> };
      /** The theme's dark colour mode on the storefront (empty when it has none), and inside its dark-designed bands. */
      darkModeVariables: Record<string, string>;
      darkModeBandVariables: Record<string, string>;
      darkAlways: boolean;
    }
  >;
  DEFAULT_THEME: string;
  /** Store-chosen corner styles: the complete radius variable set for each. */
  cornerPresets: Record<"sharp" | "soft" | "round", Record<string, string>>;
  /** The base design's dark sections (`.ui-band-inverse`): palette steps re-valued on the dark palette. */
  inverseBandVariables: Record<string, string>;
  /** Regions with their own identity, each the complete variable set for `[data-surface="<id>"]`: `admin` (the Store
   * Console, independent of the brand theme) and `storefront` (a store-look region inside the admin). */
  surfaces: Record<"admin" | "storefront", { cssVariables: Record<string, string> }>;
  /** Raw hex values per scale — for places that genuinely need a literal color (e.g. canvas/SVG export). */
  palette: Record<string, Scale>;
  /** Status tones with a role each (`text-danger-fg`, `bg-danger-soft`, `border-danger-line`, `bg-danger-solid`). */
  statusTones: string[];
  /** Status role -> the palette step it reads ("fg" -> 700). */
  statusRoles: Record<"fg" | "soft" | "line" | "solid", number>;
  /** Semantic role -> palette reference ("canvas" -> "cream-100"). */
  semantic: Record<string, string>;
  /** `:root` custom properties: `--color-<scale>-<step>` (RGB channels) and `--color-<role>`. */
  cssVariables: Record<string, string>;
  colors: Record<string, Scale>;
  fontFamily: { sans: string[]; display: string[] };
  fontSize: Record<string, [string, { lineHeight: string; letterSpacing?: string }]>;
  borderRadius: Scale;
  /** Elevation scale as `var(--shadow-<key>)` references (values declared at :root; a surface may retune them). */
  boxShadow: Scale;
  zIndex: Scale;
  /** Admin density baseline (raw px values) — also declared as `--density-<name>` variables. */
  density: Scale;
  /** The same sizes as Tailwind spacing values (`var(--density-<name>)`). */
  densitySpacing: Scale;
  motion: {
    duration: { instant: number; fast: number; base: number; slow: number; slower: number };
    easing: { smooth: CubicBezier; standard: CubicBezier; exit: CubicBezier; sheet: CubicBezier };
    spring: { stiffness: number; damping: number; mass: number };
  };
  transitionTimingFunction: Scale;
  transitionDuration: Scale;
}

declare const tokens: UiTokens;
export = tokens;
