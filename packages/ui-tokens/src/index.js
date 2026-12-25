/**
 * The design system's single source of truth — every color, radius, shadow, motion and layering
 * value the apps use. Consumed three ways:
 *
 *  1. `tailwind.config.ts` spreads `colors`/`boxShadow`/... into `theme.extend`, and injects
 *     `cssVariables` (light) at `:root` via a tiny plugin.
 *  2. Colors are emitted as `rgb(var(--color-…) / <alpha-value>)`, so every existing utility
 *     (`bg-ink-900`, `text-cream-50/75`, `border-brass-400`) keeps working, opacity modifiers
 *     included — but the actual values live in CSS variables. A brand (future multi-brand OS) can
 *     re-theme the whole UI at runtime by overriding those variables under a selector such as
 *     `[data-brand="x"]`, with no rebuild and no class-name changes.
 *  3. `motion` is read by `apps/web/lib/motion.ts` (Framer Motion presets) so CSS transitions and
 *     JS animations share one timing language.
 *
 * Palette direction: premium, minimal, neutral — white surfaces, true-neutral grays, one red
 * accent reserved for promotional labels (`sale`), muted semantic status colors.
 */

/* ───────────────────────────── raw palette (hex) ───────────────────────────── */

const palette = {
  // True neutral gray scale. 900 = primary text, 500 = secondary text, 400 = tertiary text (meta, hints, struck
  // prices), 200 = border. 400 clears WCAG AA for body-size text on every light surface: 4.95:1 on white, 4.66:1 on the
  // canvas, 4.54:1 on ink-100 (it was #b3b3b3, 2.1:1). The dark sections keep the light grey (default `darkBandPalette`).
  ink: {
    50: "#fafafa",
    100: "#f5f5f5",
    200: "#ececec",
    300: "#d9d9d9",
    400: "#707070",
    500: "#666666",
    600: "#4d4d4d",
    700: "#333333",
    800: "#1a1a1a",
    900: "#111111",
    950: "#080808",
  },
  // Background family — pure / soft white.
  cream: {
    50: "#ffffff",
    100: "#f8f8f8",
    200: "#f0f0f0",
    300: "#e0e0e0",
  },
  // The one and only accent color: promotional labels (Sale / % OFF / New / Limited) and
  // genuinely promotional CTAs. Never errors/destructive actions — that's `danger`.
  // 500 clears WCAG AA (4.5:1) under white badge text — 4% deeper than the original #e53935, same hue.
  sale: { 50: "#fdecea", 500: "#dc3733", 600: "#c62828" },
  // Semantic status colors. The 500/600 anchors were validated as a set (chroma floor, CVD
  // separation, contrast) — don't tweak one in isolation without re-validating the others.
  success: { 50: "#e9f9f4", 100: "#cdf0e4", 200: "#a8e4d0", 500: "#12b491", 600: "#0aa382", 700: "#077259" }, // 700: 4.8:1 on success-100 (pills)
  warning: { 50: "#fdf6ec", 100: "#faead0", 200: "#f3d4a6", 500: "#c8862c", 600: "#a66c1f", 700: "#855517" },
  danger: { 50: "#fbeeee", 100: "#f6d9d8", 200: "#edb9b6", 400: "#d6716b", 500: "#c1443c", 600: "#a0332c", 700: "#7c2721" },
  info: { 50: "#eef4f9", 100: "#d7e6f0", 200: "#b6d1e4", 500: "#2b6aad", 600: "#1f5f9e", 700: "#1a4c80" },
};

/** `brass` was an old gold accent still referenced by ~80 call sites; the brand allows no second
 * accent, so it is aliased step-for-step to the neutral `ink` scale (same lightness per step, so
 * dark-text-on-brass-400 pairings stay legible). New code should use `ink-*` directly. */
const BRASS_ALIAS = { DEFAULT: 400, 50: 50, 100: 100, 200: 200, 300: 300, 400: 400, 500: 500, 600: 600, 700: 700, 800: 800 };

/** Semantic roles — what a color is FOR, independent of the palette. Each maps to a palette
 * variable, so a brand theme normally overrides only the palette and the roles follow; it may also
 * override a role directly (e.g. a colored `accent`). */
const semantic = {
  canvas: "cream-100", // app/page background
  surface: "cream-50", // cards, panels, inputs
  "surface-muted": "ink-50", // table headers, wells, subtle fills
  "surface-inverse": "ink-900", // dark chrome (admin sidebar)
  "surface-hover": "ink-100", // a row or control under the pointer, a pressed or selected well
  line: "ink-200", // default hairline borders
  "line-subtle": "ink-100",
  "line-strong": "ink-300",
  fg: "ink-900", // primary text
  "fg-muted": "ink-500", // secondary text
  "fg-subtle": "ink-400", // tertiary text / placeholders
  accent: "ink-900", // primary actions, active states, focus ring
  "accent-fg": "cream-50", // text on accent
  "accent-hover": "ink-800", // a filled primary action under the pointer
};

/* ───────────────────────────── derived color tokens ───────────────────────────── */

function hexToRgbChannels(hex) {
  const n = parseInt(hex.replace("#", ""), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

const ref = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;

/** `:root` custom properties (space-separated RGB channels, the form `<alpha-value>` needs). */
const cssVariables = {};
for (const [scale, steps] of Object.entries(palette)) {
  for (const [step, hex] of Object.entries(steps)) cssVariables[`--color-${scale}-${step}`] = hexToRgbChannels(hex);
}
for (const [step, target] of Object.entries(BRASS_ALIAS)) {
  if (step !== "DEFAULT") cssVariables[`--color-brass-${step}`] = `var(--color-ink-${target})`;
}
for (const [role, target] of Object.entries(semantic)) cssVariables[`--color-${role}`] = `var(--color-${target})`;

const colors = {};
for (const [scale, steps] of Object.entries(palette)) {
  colors[scale] = {};
  for (const step of Object.keys(steps)) colors[scale][step] = ref(`${scale}-${step}`);
}
colors.ink.DEFAULT = ref("ink-900");
colors.cream.DEFAULT = ref("cream-100");
colors.sale.DEFAULT = ref("sale-500");
colors.brass = { DEFAULT: ref("brass-400") };
for (const step of Object.keys(BRASS_ALIAS)) if (step !== "DEFAULT") colors.brass[step] = ref(`brass-${step}`);
for (const role of Object.keys(semantic)) colors[role] = ref(role);

/** Status roles — one name per job, so a "problem" reads the same red on every page instead of each page picking a step
 * (600 here, 700 there; 800 does not even exist). `text-danger-fg` text and icons on a light surface · `bg-danger-soft`
 * a tinted well or pill · `border-danger-line` its hairline · `bg-danger-solid` a dot, bar or filled mark. Same for
 * warning, success and info. They are references, so a surface or theme that re-values the palette carries them along. */
const statusTones = ["danger", "warning", "success", "info"];
const statusRoles = { fg: 700, soft: 50, line: 200, solid: 500 };
for (const tone of statusTones) {
  for (const [role, step] of Object.entries(statusRoles)) {
    cssVariables[`--color-${tone}-${role}`] = `var(--color-${tone}-${step})`;
    colors[tone][role] = ref(`${tone}-${role}`);
  }
}

/* ───────────────────────────── typography ───────────────────────────── */

const fontFamily = {
  // --font-taka (just ৳) and --font-bn (Bengali text) follow the Latin font, so the browser falls back per glyph.
  sans: ["var(--font-body-family)", "var(--font-taka)", "var(--font-bn)", "ui-sans-serif", "system-ui", "sans-serif"],
  // `--font-display-family` (set below) is the title face; a theme can swap it, e.g. to the sans face.
  display: ["var(--font-display-family)", "var(--font-taka)", "var(--font-bn)", "ui-serif", "Georgia", "serif"],
};

/** Typography variables at :root. "Ampersand Fix" (globals.css) swaps only U+0026 — Playfair's "&" swash reads as broken. */
const fontVariables = {
  "--font-body-family": "var(--font-sans)",
  "--font-display-family": '"Ampersand Fix", var(--font-display)',
};

/** Named type roles beyond Tailwind's size scale — titles use the display face with tight tracking. */
const fontSize = {
  // The two small steps read a variable, so a surface sets its reading size in one place instead of rewriting the
  // classes behind their back. Unset (the storefront) they are Tailwind's own 12/16 and 14/20; the Store Console sets
  // 13/18 and 15/22 (globals.css) and its tables keep the compact pair.
  xs: ["var(--text-xs, 0.75rem)", { lineHeight: "var(--text-xs-lh, 1rem)" }],
  sm: ["var(--text-sm, 0.875rem)", { lineHeight: "var(--text-sm-lh, 1.25rem)" }],
  "display-sm": ["1.5rem", { lineHeight: "2rem", letterSpacing: "-0.01em" }],
  "display-md": ["1.875rem", { lineHeight: "2.25rem", letterSpacing: "-0.015em" }],
  "display-lg": ["2.25rem", { lineHeight: "2.5rem", letterSpacing: "-0.02em" }],
  "display-xl": ["3rem", { lineHeight: "1.1", letterSpacing: "-0.025em" }],
  caption: ["0.6875rem", { lineHeight: "1rem", letterSpacing: "0.04em" }],
  // Admin chrome sizes, fixed in px on purpose: the console's root size changes with the screen, these must not.
  "2xs": ["10px", { lineHeight: "12px" }], // count badges, the phone tab bar's labels
  "ios-body": ["17px", { lineHeight: "22px", letterSpacing: "-0.02em" }], // phone navigation bar and More sheet rows (iOS body)
  "ios-footnote": ["13px", { lineHeight: "18px" }], // phone sheet group headings (iOS footnote)
  // The admin's big money figures (a month's profit, revenue on a hero card): two steps, so every headline number matches.
  "figure-md": ["2.25rem", { lineHeight: "1.1", letterSpacing: "-0.02em" }],
  "figure-lg": ["2.75rem", { lineHeight: "1.05", letterSpacing: "-0.025em" }],
};

/* ───────────────────────────── shape & depth ───────────────────────────── */

// Soft-editorial radius scale. Each step is a CSS variable (`--radius-lg`), so a theme can reshape the UI.
const radii = {
  sm: "4px",
  DEFAULT: "8px",
  md: "10px",
  lg: "14px",
  xl: "20px",
  "2xl": "24px",
  "3xl": "32px",
};
const radiusVariable = (step) => `--radius-${step === "DEFAULT" ? "default" : step}`;
const borderRadius = { none: "0px", full: "9999px" };
for (const [step, value] of Object.entries(radii)) {
  borderRadius[step] = `var(${radiusVariable(step)})`;
  cssVariables[radiusVariable(step)] = value;
}
Object.assign(cssVariables, fontVariables);

/**
 * Corner styles a store may pick on top of its theme (Storefront Studio → Site design → Corners). Each is the whole radius
 * scale plus the control radii, so a choice never mixes with another style's corners. "soft" and "round" share the base
 * scale and differ in controls (soft rectangles / pills); "sharp" is a tight scale.
 */
const baseRadiusVariables = Object.fromEntries(Object.entries(radii).map(([step, value]) => [radiusVariable(step), value]));
const cornerPresets = {
  sharp: {
    ...Object.fromEntries(Object.keys(radii).map((step, i) => [radiusVariable(step), `${[2, 3, 4, 6, 8, 10, 12][i]}px`])),
    "--control-radius": "3px",
    "--chip-radius": "3px",
    "--swatch-radius": "3px",
    "--fab-radius": "6px",
  },
  soft: { ...baseRadiusVariables, "--control-radius": radii.md, "--chip-radius": radii.md, "--swatch-radius": radii.DEFAULT, "--fab-radius": radii.lg },
  round: { ...baseRadiusVariables, "--control-radius": "9999px", "--chip-radius": "9999px", "--swatch-radius": "9999px", "--fab-radius": "9999px" },
};

// Neutral, two-layer elevation: a soft far shadow plus a crisp near one is what makes a surface
// read as "lifted" rather than just blurrier.
const boxShadow = {
  sm: "0 1px 2px 0 rgba(20,20,20,0.06)",
  DEFAULT: "0 4px 12px -2px rgba(20,20,20,0.08), 0 2px 4px -2px rgba(20,20,20,0.04)",
  lg: "0 12px 32px -4px rgba(20,20,20,0.14), 0 4px 8px -4px rgba(20,20,20,0.06)",
  float: "0 2px 6px -1px rgba(20,20,20,0.07), 0 8px 20px -4px rgba(20,20,20,0.10)",
  floatLg: "0 8px 16px -4px rgba(20,20,20,0.10), 0 20px 48px -8px rgba(20,20,20,0.18)",
  // Glass panels: an inner top highlight (the "lit edge") over a soft drop shadow.
  glass: "inset 0 1px 0 0 rgba(255,255,255,0.65), 0 1px 2px 0 rgba(20,20,20,0.05), 0 12px 32px -12px rgba(20,20,20,0.16)",
  "glass-lg": "inset 0 1px 0 0 rgba(255,255,255,0.7), 0 2px 6px -2px rgba(20,20,20,0.08), 0 28px 64px -16px rgba(20,20,20,0.28)",
  // Recessed fields (inputs) — a hairline inner shade.
  inset: "inset 0 1px 2px 0 rgba(20,20,20,0.05)",
  glow: "0 0 0 4px rgba(17,17,17,0.10)",
};
// Each elevation is a CSS variable (`--shadow-lg`), like radii, so a surface can retune depth without new classes.
const shadowVariable = (key) => `--shadow-${key === "DEFAULT" ? "default" : key}`;
const boxShadowRefs = {};
for (const [key, value] of Object.entries(boxShadow)) {
  cssVariables[shadowVariable(key)] = value;
  boxShadowRefs[key] = `var(${shadowVariable(key)})`;
}

/** Layering scale — named so overlapping fixed elements never fight with ad-hoc numbers. */
const zIndex = {
  base: "0",
  raised: "10",
  sticky: "20", // a page's own pinned bars (the Orders filters, column titles)
  // The admin's top bar (owner, 2026-12-18): above every page bar, so what opens from it — the notifications, the period
  // menu — is never painted under a page's sticky filters; still below bottom bars, drawers, the call and toasts.
  chrome: "30",
  dock: "40", // fixed bottom bars
  overlay: "50", // modal / drawer / popover
  call: "60", // the phone call in progress (admin softphone): above drawers so a call is never hidden, below toasts
  toast: "200",
};

/* ───────────────────────────── admin density ───────────────────────────── */

/**
 * The admin's ERP density baseline (P1.12): one set of sizes for the shell, tables, controls and drawers, so modules
 * rebuilt in P2+ share a rhythm instead of each picking its own. Declared as `--density-*` variables at :root (a theme
 * may retune them) and exposed to Tailwind as spacing keys: `w-sidebar`, `w-sidebar-collapsed`, `h-header`, `h-row`,
 * `h-row-dense`, `h-control`, `px-page`, `max-w-drawer-md`, …
 */
const density = {
  sidebar: "232px", // expanded admin sidebar
  "sidebar-collapsed": "56px", // icon rail
  header: "48px", // admin top bar
  "section-bar": "44px", // the module's pages under the top bar (components/admin/section-bar.tsx)
  chrome: "48px", // everything pinned at the top of the page column — `top-chrome` for a page's own sticky bars; the shell retunes it
  page: "24px", // page padding (desktop)
  "page-compact": "20px", // page padding (dense / tablet)
  row: "40px", // table row
  "row-dense": "32px", // dense table row (long operational lists)
  control: "32px", // inputs, buttons, selects in toolbars
  "kpi-strip": "64px", // compact KPI strip
  "filter-bar": "40px", // filter / view bar
  "drawer-sm": "400px",
  "drawer-md": "560px",
  "drawer-lg": "720px",
  tap: "44px", // the smallest touch target (phones) — `min-h-tap`, `min-w-tap`
  "control-lg": "40px", // the title row's buttons and other prominent controls — `min-h-control-lg`
  scan: "48px", // a scan or big entry field — `min-h-scan`
  form: "720px", // a settings / form page's column (DESIGN_SYSTEM §6: forms at most 720 px) — `max-w-form`
};
const densitySpacing = {};
for (const [name, value] of Object.entries(density)) {
  cssVariables[`--density-${name}`] = value;
  densitySpacing[name] = `var(--density-${name})`;
}

/* ───────────────────────────── motion ───────────────────────────── */

/** One timing language for CSS (Tailwind utilities) and JS (Framer Motion via lib/motion.ts). */
const motion = {
  duration: { instant: 100, fast: 150, base: 220, slow: 320, slower: 480 },
  easing: {
    // ease-out-expo: starts fast, settles gently — the default for entering/hover.
    smooth: [0.16, 1, 0.3, 1],
    // standard in/out for elements that move within the page.
    standard: [0.2, 0, 0, 1],
    // accelerate away — for exits.
    exit: [0.4, 0, 1, 1],
    // iOS sheets and navigation pushes: quick off the mark, then a long, soft settle.
    sheet: [0.32, 0.72, 0, 1],
  },
  spring: { stiffness: 420, damping: 32, mass: 0.9 },
};

const toCubic = (e) => `cubic-bezier(${e.join(", ")})`;

const transitionTimingFunction = {
  smooth: toCubic(motion.easing.smooth),
  standard: toCubic(motion.easing.standard),
  exit: toCubic(motion.easing.exit),
  sheet: toCubic(motion.easing.sheet),
};

const transitionDuration = Object.fromEntries(Object.entries(motion.duration).map(([k, v]) => [k, `${v}ms`]));

/* ───────────────────────────── component tokens ───────────────────────────── */

/**
 * Presentation decisions that differ between brands, as CSS variables read by the recipes in
 * apps/web/app/globals.css and by a few arbitrary utilities (`tracking-[var(--card-title-tracking)]`).
 * These defaults reproduce the base design exactly; a theme overrides only what it changes.
 *
 * Deliberately NOT declared here (so they stay undefined and the property inherits, as it did before
 * they existed): `--font-display-weight`, `--font-display-tracking`, `--eyebrow-weight`. A theme may set them.
 */
const componentTokens = {
  // Small labels (`.ui-caps`) and eyebrows (`.ui-eyebrow`): case, and a multiplier on their letter-spacing.
  "--caps-transform": "uppercase",
  "--caps-spread": "1",
  // Strength of the `.glossy` sheen on filled controls (0 = flat), and the fill of `.glass` chrome.
  "--gloss": "1",
  "--glass-alpha": "0.75",
  "--header-shadow": "0 4px 20px -8px rgba(17,17,17,0.08)",
  // Artwork made for a dark or a light background (logos inside `.ui-band-inverse`): which one shows. `contents` keeps
  // the wrapper box-less, so the visible variant lays out exactly as if it were unwrapped. A light band swaps them.
  "--band-dark-art": "contents",
  "--band-light-art": "none",
  // Non-promotional product badges ("New Arrival", "Limited Item").
  "--badge-note-bg": "rgb(var(--color-sale-500))",
  "--badge-note-fg": "#ffffff",
  // The darkening behind light text set on a photograph (promo banners).
  "--media-scrim": "rgb(var(--color-ink-950) / 0.35)",
  // Primary call to action on the hero band: its fill and text (transparent = the outline style).
  "--hero-cta-fill": "transparent",
  // Cart line items: the product thumbnail on the cart page and the quantity stepper — rounded like the bag drawer's, so
  // the same item looks the same in the drawer and on the bag page.
  "--line-item-radius": "var(--radius-lg)",
  "--stepper-radius": "9999px",
  // Product card.
  // The product photo's shape on a card (square in the base design).
  "--card-media-aspect": "1 / 1",
  // Product page and landing page photographs (gallery, colour and family tiles): the frame's shape and how the photo
  // sits in it. The studio photos are 1600×1920 (5:6), so a 5:6 frame with `contain` shows the whole photo, never cropped
  // (owner, 2026-11-04); a photo of another shape sits centred on the frame's ground.
  "--product-photo-aspect": "5 / 6",
  "--product-photo-fit": "contain",
  // The thread a preset's hang-tag hangs from (Tahafi's hero).
  "--tag-thread": "rgb(var(--color-ink-300))",
  // The lit edge of a floating glass panel (globals.css .glass-panel); a dark colour mode dims it.
  "--glass-edge": "rgb(255 255 255 / 0.7)",
  // …and of a glass button (components/ui/button.tsx `glass`), a touch fainter.
  "--glass-edge-soft": "rgb(255 255 255 / 0.6)",
  // Artwork made for the light page or for the dark one (.ui-mode-light-art / .ui-mode-dark-art, e.g. the header logo):
  // which one shows. A theme's dark colour mode swaps them.
  "--mode-light-art": "contents",
  "--mode-dark-art": "none",
  // A helping row that offers a hand, such as the size finder: its fill and its words. Never the sale red — that reads as a warning.
  "--help-tint": "rgb(var(--color-surface-muted))",
  "--help-ink": "rgb(var(--color-fg))",
  // The honey preset's one coloured ground, behind the top offer and the product photo; other themes never render it.
  "--offer-tint": "rgb(var(--color-surface))",
  // The dark bag bar's action word (honey preset, sticky-cart-bar.tsx); other themes never render it.
  "--bag-bar-action": "rgb(var(--color-cream-50))",
  // The header's height from 1024px, where things pinned under it sit (--sticky-top, globals.css).
  "--header-height": "4.5rem",
  // The desktop category row: centred (auto), or from the left edge (0).
  "--nav-start": "auto",
  "--card-lift": "-0.25rem",
  "--card-frame-border": "rgb(var(--color-ink-100))",
  "--card-frame-shadow": "0 1px 2px 0 rgba(20,20,20,0.06)",
  "--card-frame-shadow-hover": "0 2px 6px -1px rgba(20,20,20,0.07), 0 8px 20px -4px rgba(20,20,20,0.10)",
  "--card-image-zoom": "1.05",
  // Off on cards: every product carries a tier ("Premium"), so on a card it is a line that says nothing; the product page
  // still shows it beside the brand (--product-tier-display).
  "--card-tier-display": "none",
  "--product-tier-display": "inline",
  "--card-title-tracking": "0.025em",
  // Content tiles (values grid, info panels): their hairline frame.
  "--panel-border": "rgb(var(--color-ink-100))",
  "--panel-shadow": "0 1px 2px 0 rgba(20,20,20,0.06)",
  // Product page title.
  // Phones get a smaller title so the price and sizes reach the first screen; from ~900px it is the full 1.875rem.
  "--product-title-size": "clamp(1.5rem, 1.2rem + 1.2vw, 1.875rem)",
  "--product-title-leading": "1.2",
  "--product-title-weight": "500",
  "--product-title-tracking": "0.025em",
  // Section titles (carousels and other homepage/product-page rails): mobile, then ≥640px.
  "--section-title-size": "1.25rem",
  "--section-title-leading": "1.75rem",
  "--section-title-size-sm": "1.5rem",
  "--section-title-leading-sm": "2rem",
  // Vertical rhythm: a multiplier on the block padding of homepage and product-page sections.
  "--section-rhythm": "1",
  // Page titles: the one <h1> size of every storefront and account page (StorefrontPageHeader): mobile, then ≥640px.
  "--page-title-size": "1.875rem",
  "--page-title-leading": "1.2",
  "--page-title-size-sm": "2.5rem",
  "--page-title-leading-sm": "1.1",
  // Homepage section headings ("Shop by Category", "What We Stand For", reviews): mobile, then ≥640px.
  "--section-heading-size": "1.5rem",
  "--section-heading-leading": "2rem",
  "--section-heading-size-sm": "1.5rem",
  "--section-heading-leading-sm": "2rem",
  // Eyebrows may differ from small labels: their own case and letter-spacing multiplier (default: the same as `.ui-caps`).
  "--eyebrow-transform": "var(--caps-transform)",
  "--eyebrow-spread": "var(--caps-spread)",
  // Corner radius of buttons and call-to-action links (a pill in the base design).
  "--control-radius": "9999px",
  // Hover fill of primary actions.
  "--accent-hover": "rgb(var(--color-ink-800))",
  // Primary navigation link: hover color and the hover underline.
  "--nav-hover": "rgb(var(--color-brass-500))",
  "--nav-underline": "rgb(var(--color-brass-500))",
  // Icon stroke (lucide icons drawn at the default width only — icons given another width keep it).
  "--icon-stroke": "2",
  // Hero: alignment, and from 1024px either the stacked composition (`block`) or copy beside the image (`grid`).
  "--hero-align": "center",
  "--hero-layout-lg": "block",
  "--hero-media-aspect-lg": "21 / 9",
  // From 1024px: the composition's maximum width, the copy's side padding, and the image's offset below the copy.
  "--hero-content-max-w-lg": "none",
  "--hero-copy-pad-lg": "1rem",
  "--hero-media-offset-lg": "3.5rem",
  // The secondary hero action: an outline ring around it (transparent = a plain text link), and the space between the
  // two actions (on the secondary's left by default; a left-aligned theme puts it after the primary, so a wrapped
  // secondary action lines up under the first).
  "--hero-secondary-ring": "transparent",
  "--hero-primary-mr": "0px",
  "--hero-secondary-ml": "0.5rem",
  // Category tiles: the caption sits over the image (`absolute`) or below it (`static`), and its padding.
  "--tile-caption-position": "absolute",
  "--tile-caption-padding": "1rem",
  // The photograph's own corner radius (0: the tile's rounded clip shapes it, as in the base design).
  "--tile-media-radius": "0px",
  // Product page title face (the title face by default; a theme may set product data in the UI face).
  "--product-title-family": "var(--font-display-family), var(--font-taka), var(--font-bn), ui-serif, Georgia, serif",
  // Brand story image: its maximum width, and its height from 640px.
  "--story-media-max-w": "28rem",
  "--story-media-h-sm": "18rem",
  // Option chips (sizes), colour swatches, and floating round buttons (wishlist, contact): circles in the base design.
  "--chip-radius": "9999px",
  "--swatch-radius": "9999px",
  "--fab-radius": "9999px",
  // Height of the mobile bottom tab bar's row (iOS: 49pt), which the bottom-docked bars sit above; the bar adds the
  // home-indicator inset below it. 0rem in a preset without one; keep the unit.
  "--dock-tab-bar": "3.25rem",
  // Phone sheets (globals.css .ui-sheet): top corner radius, and the rise — iOS's sheet curve, quick then a long settle.
  "--sheet-radius": "1.375rem",
  "--sheet-duration": "0.44s",
  "--sheet-ease": toCubic(motion.easing.sheet),
};
Object.assign(cssVariables, componentTokens);

/* ───────────────────────────── brand themes ───────────────────────────── */

/**
 * Brand themes — the multi-brand layer. An installation picks one at runtime (STORE_THEME, see
 * packages/shared/src/runtime-config.ts); the root layout puts it on <html data-brand="…">, and the
 * Tailwind plugin emits each theme's overrides under `:root[data-brand="<id>"]`. A theme overrides
 * only raw values — palette steps, radii, the title face — and every semantic role follows. `default`
 * is the base tokens above, unchanged.
 */
const themeDefinitions = {
  default: { label: "Default (neutral editorial)" },
  // Nasihamart — a tidy, app-like food shop (docs/brand/nasihamart/THEME_BLUEPRINT.md). A soft off-white page, white cards,
  // ink #1F1D1B for type, the logo's orange #F5871F on buying actions only (with ink type: 7.6:1), a honey tint on the top
  // offer, green for savings. Manrope throughout with Hind Siliguri for Bangla, never heavier than 700. Compact radii, square
  // photos on the cards, the whole 5:6 photo on the product page. Light only. Its own layout preset (`honey`).
  nasihamart: {
    label: "Nasihamart (tidy shop: white · orange)",
    layout: "honey",
    palette: {
      ink: {
        50: "#f3f1ec", // subtle fills
        100: "#ece8e1", // hairlines
        200: "#e3ded5", // borders (inputs, dividers)
        300: "#cfc8bc", // strong line
        400: "#6b6660", // tertiary text (hints, struck prices) — 5.2:1 on the page, 5.6:1 on white
        500: "#5f5a54", // secondary text — 6.3:1 on the page
        600: "#45413c",
        700: "#2e2b28", // body text
        800: "#2a2725",
        900: "#1f1d1b", // headings, the bag bar — 15.6:1 on the page
        950: "#1f1d1b",
      },
      // 50 = white cards; 100 = the page; 200 = secondary grounds.
      cream: { 50: "#ffffff", 100: "#f7f6f3", 200: "#f1efe9", 300: "#e8e4dc" },
      // A saving is green, never red: green type on its tint 4.9:1, white on the fill 5.4:1.
      sale: { 50: "#e6f4ec", 500: "#17794a", 600: "#14683f" },
    },
    radii: { sm: "8px", DEFAULT: "10px", md: "12px", lg: "14px", xl: "16px", "2xl": "16px", "3xl": "20px" },
    fontVariables: {
      "--font-body-family": "var(--font-manrope), var(--font-hind)",
      "--font-display-family": "var(--font-manrope), var(--font-hind)",
      "--font-display-weight": "600",
      "--font-display-tracking": "-0.015em",
      "--eyebrow-weight": "600",
    },
    components: {
      "--color-accent": "245 135 31",
      "--color-accent-hover": "234 122 18",
      "--color-accent-fg": "31 29 27",
      "--accent-hover": "rgb(234 122 18)",
      "--nav-hover": "rgb(168 82 0)",
      "--nav-underline": "rgb(245 135 31)",
      "--caps-transform": "none",
      "--caps-spread": "0",
      "--eyebrow-transform": "none",
      "--eyebrow-spread": "0",
      "--gloss": "0",
      "--glass-alpha": "0.94",
      "--control-radius": "12px",
      "--chip-radius": "10px",
      "--swatch-radius": "9999px",
      "--fab-radius": "9999px",
      "--icon-stroke": "1.9",
      "--badge-note-bg": "rgb(var(--color-surface) / 0.94)",
      "--badge-note-fg": "rgb(var(--color-ink-900))",
      "--media-scrim": "rgb(31 29 27 / 0.4)",
      "--tile-media-radius": "var(--radius-lg)",
      "--line-item-radius": "var(--radius-md)",
      "--stepper-radius": "12px",
      "--card-lift": "0",
      "--card-frame-border": "transparent",
      "--card-frame-shadow": "none",
      "--card-frame-shadow-hover": "none",
      "--card-image-zoom": "1.03",
      "--card-tier-display": "none",
      "--product-tier-display": "none",
      "--card-media-aspect": "1 / 1",
      "--product-photo-aspect": "5 / 6",
      "--product-photo-fit": "contain",
      "--card-title-tracking": "0",
      "--panel-border": "rgb(var(--color-ink-100))",
      "--panel-shadow": "none",
      "--product-title-family": "var(--font-display-family), var(--font-taka), var(--font-bn), ui-sans-serif, system-ui, sans-serif",
      "--product-title-size": "clamp(1.625rem, 1.45rem + 0.7vw, 2rem)",
      "--product-title-leading": "1.2",
      "--product-title-weight": "600",
      "--product-title-tracking": "-0.015em",
      "--section-title-size": "1.1875rem",
      "--section-title-leading": "1.25",
      "--section-title-size-sm": "1.375rem",
      "--section-title-leading-sm": "1.25",
      "--section-rhythm": "0.8",
      "--page-title-size": "1.75rem",
      "--page-title-leading": "1.2",
      "--page-title-size-sm": "2.25rem",
      "--page-title-leading-sm": "1.15",
      "--section-heading-size": "1.1875rem",
      "--section-heading-leading": "1.25",
      "--section-heading-size-sm": "1.375rem",
      "--section-heading-leading-sm": "1.25",
      "--sheet-radius": "1.25rem",
      "--dock-tab-bar": "3.75rem",
      // The honey tint: the one coloured ground, behind the top offer and the product photo.
      "--offer-tint": "rgb(255 244 225)",
      "--bag-bar-action": "rgb(255 201 143)",
      // Two rows from 1024px: the shop bar and the categories.
      "--header-height": "7.3125rem",
      "--nav-start": "0",
      "--hero-cta-fill": "rgb(245 135 31)",
      "--hero-cta-text": "rgb(31 29 27)",
    },
    band: "light",
    bandSurface: "cream-200",
    bandComponents: {
      "--hero-cta-fill": "rgb(245 135 31)",
      "--hero-cta-text": "rgb(31 29 27)",
      "--band-accent": "rgb(168 82 0)",
    },
  },
  // Tahafi — modern modest menswear (docs/brand/tahafi/THEME_BLUEPRINT.md). The owner's direction (2026-10-31): the feel of
  // a new iPhone — light, clear and glossy. A soft grey page (#F4F4F2), white cards for the photographs, ink #1C1C1A for
  // type and for the glossy primary actions, olive #3E4A2F, Forest Olive (the logo's colour) as the one accent: the logo, links, the bag
  // count, a sale. Glass (blurred, translucent white) for the header, the dock and controls floating on photographs.
  // Geist throughout, set firm; large continuous radii. Its own layout preset (`tahafi`).
  tahafi: {
    label: "Tahafi (light glass · ink · olive)",
    layout: "tahafi",
    palette: {
      ink: {
        50: "#efefec", // subtle fills
        100: "#e7e7e3", // hairlines
        200: "#dcdcd7", // borders (inputs, dividers)
        300: "#c6c6c0", // strong line
        400: "#686863", // tertiary text (hints, struck prices) — 5.0:1 on the page, 5.6:1 on white
        500: "#585853", // secondary text — 6.4:1 on the page
        600: "#42423e",
        700: "#2c2c29", // body text
        800: "#3a3a36", // hover of ink actions
        900: "#1c1c1a", // headings, primary actions — 15.6:1 on the page
        950: "#1c1c1a",
      },
      // 50 = white cards and the photo stage; 100 = the page; 200 = secondary grounds (the footer, wells).
      cream: { 50: "#ffffff", 100: "#f4f4f2", 200: "#ebebe8", 300: "#e0e0dc" },
      // A sale is olive with white type (9.4:1) — the logo's colour, never red.
      sale: { 50: "#edf0e6", 500: "#3e4a2f", 600: "#323c25" },
    },
    radii: { sm: "8px", DEFAULT: "12px", md: "14px", lg: "18px", xl: "22px", "2xl": "26px", "3xl": "32px" },
    fontVariables: {
      "--font-body-family": "var(--font-geist)",
      "--font-display-family": "var(--font-geist)",
      "--font-display-weight": "650",
      "--font-display-tracking": "-0.022em",
      "--eyebrow-weight": "600",
    },
    components: {
      // Olive helper rows: this theme's sale tone is the brand olive, not a warning red.
      "--help-tint": "rgb(var(--color-sale-50))",
      "--help-ink": "rgb(var(--color-sale-600))",
      "--color-accent": "28 28 26",
      "--color-accent-hover": "58 58 54",
      "--accent-hover": "rgb(58 58 54)",
      "--caps-transform": "none",
      "--caps-spread": "0",
      "--eyebrow-transform": "none",
      "--eyebrow-spread": "0",
      // Filled controls carry the sheen; chrome is glass.
      "--gloss": "1",
      "--glass-alpha": "0.72",
      "--header-shadow": "0 1px 0 0 rgb(28 28 26 / 0.06)",
      "--control-radius": "9999px",
      "--chip-radius": "var(--radius-default)",
      "--swatch-radius": "9999px",
      "--fab-radius": "9999px",
      "--line-item-radius": "var(--radius-lg)",
      "--stepper-radius": "9999px",
      "--nav-hover": "rgb(62 74 47)",
      "--nav-underline": "rgb(62 74 47)",
      "--tag-thread": "rgb(198 198 192)",
      "--icon-stroke": "1.75",
      "--band-accent": "rgb(62 74 47)",
      "--badge-note-bg": "rgb(255 255 255 / 0.92)",
      "--badge-note-fg": "rgb(28 28 26)",
      "--media-scrim": "rgb(0 0 0 / 0.35)",
      "--hero-cta-fill": "rgb(28 28 26)",
      "--hero-cta-text": "rgb(255 255 255)",
      // Product cards: the photograph on white, square, inside a soft white card.
      "--card-media-aspect": "1 / 1",
      // Square model photos (1254×1254), filling a square frame — until 4:5 photos arrive.
      "--product-photo-aspect": "1 / 1",
      "--product-photo-fit": "cover",
      "--card-lift": "0",
      "--card-frame-border": "transparent",
      "--card-frame-shadow": "0 1px 2px rgb(28 28 26 / 0.05), 0 10px 24px -16px rgb(28 28 26 / 0.22)",
      "--card-frame-shadow-hover": "0 2px 4px rgb(28 28 26 / 0.06), 0 16px 32px -16px rgb(28 28 26 / 0.28)",
      "--card-image-zoom": "1.03",
      "--card-title-tracking": "-0.005em",
      "--card-tier-display": "none",
      "--product-tier-display": "none",
      "--panel-border": "transparent",
      "--panel-shadow": "0 1px 2px rgb(28 28 26 / 0.05), 0 10px 24px -18px rgb(28 28 26 / 0.2)",
      "--tile-media-radius": "var(--radius-2xl)",
      "--product-title-family": "var(--font-geist), var(--font-taka), var(--font-bn), ui-sans-serif, system-ui, sans-serif",
      "--product-title-size": "clamp(1.625rem, 1.4rem + 0.8vw, 2.125rem)",
      "--product-title-leading": "1.1",
      "--product-title-weight": "650",
      "--product-title-tracking": "-0.022em",
      "--section-title-size": "1.5rem",
      "--section-title-leading": "1.15",
      "--section-title-size-sm": "1.875rem",
      "--section-title-leading-sm": "1.1",
      "--section-rhythm": "1",
      "--page-title-size": "2rem",
      "--page-title-leading": "1.08",
      "--page-title-size-sm": "2.75rem",
      "--page-title-leading-sm": "1.05",
      "--section-heading-size": "1.75rem",
      "--section-heading-leading": "1.1",
      "--section-heading-size-sm": "2.25rem",
      "--section-heading-leading-sm": "1.08",
      "--hero-align": "left",
      "--hero-layout-lg": "grid",
      "--hero-media-aspect-lg": "4 / 5",
      "--hero-content-max-w-lg": "80rem",
      "--hero-copy-pad-lg": "2rem",
      "--hero-media-offset-lg": "0",
      "--hero-secondary-ring": "transparent",
      "--hero-primary-mr": "0.75rem",
      "--hero-secondary-ml": "0px",
      "--story-media-max-w": "64rem",
      "--story-media-h-sm": "26rem",
      "--sheet-radius": "1.75rem",
      // The floating glass dock (presets/tahafi/dock.tsx): its 3.875rem row plus the gap below it.
      "--dock-tab-bar": "4.75rem",
      // Small controls (size chips, swatches, steppers, round icon buttons) at the 44px touch minimum (globals.css .ui-tap).
      "--tap": "2.75rem",
      "--tap-sm": "2.75rem",
      // Regular buttons and form fields on shop pages at least 44px tall (globals.css .ui-tap-min, .ui-control).
      "--tap-min": "2.75rem",
      // The smallest type (globals.css .ui-fine-print) at 12px, never below.
      "--fine-print-size": "0.75rem",
      // Small floating controls (globals.css .ui-chip-glass) are solid, not blurred: a live blur under every gallery
      // chip and chat button made scrolling stutter on mid-range Android phones. Glass stays on the header and dock.
      "--chip-backdrop": "none",
      "--chip-alpha": "0.94",
      // The colour a photograph's frame shows until the photograph arrives: the warm beige of the studio wall the
      // product photos are shot against, so a slow connection shows a calm tile instead of a blank one.
      "--media-placeholder": "rgb(214 196 178)",
    },
    // Every section designed on the dark palette renders light, on white: one calm, bright page from top to bottom, the
    // grey page and the white sections clearly two grounds (not three near-identical greys).
    band: "light",
    bandSurface: "cream-50",
    bandComponents: {
      "--hero-cta-fill": "rgb(28 28 26)",
      "--hero-cta-text": "rgb(255 255 255)",
      "--band-accent": "rgb(62 74 47)",
    },
    // The dark colour mode (option B of the mockup): the shopper's phone or computer setting, or their own choice
    // (presets/tahafi/mode-toggle.tsx). Near-black page, charcoal cards, light text, light glossy actions; the olive stays
    // for tags and turns light (#C3CBA8) where it is text. Storefront only — the admin is always light.
    dark: {
      palette: {
        ink: {
          50: "#262624", // subtle fills
          100: "#2c2c29", // hairlines
          200: "#3a3a36", // borders
          300: "#4c4c47", // strong line
          400: "#9d9d97", // tertiary text — 6.9:1 on the page, 6.1:1 on a card
          500: "#b4b4ae", // secondary text — 8.9:1 on the page
          600: "#cfcfc9",
          700: "#e4e4df", // body text
          800: "#ececE8",
          900: "#f4f4f2", // headings — 17.6:1 on the page
          950: "#ffffff",
        },
        // 50 = the cards, 100 = the page, 200 = secondary grounds.
        cream: { 50: "#1c1c1a", 100: "#0f0f0e", 200: "#232321", 300: "#2c2c29" },
        // The olive tag stays (white on it 9.4:1); olive as text or icon is the light olive (9.6:1 on the page).
        sale: { 50: "#262a1e", 500: "#3e4a2f", 600: "#c3cba8" },
        // Status colours for a dark page: deep tints behind light text (the "In stock" pill, a form error), so nothing
        // glows. Danger 600 is the error text (4.9:1 on a card).
        success: { 50: "#132620", 100: "#173328", 200: "#1f4a3a", 500: "#2fc9a3", 600: "#4fd6b3", 700: "#8ee6cf" },
        warning: { 50: "#2a2112", 100: "#3a2c15", 200: "#57411c", 500: "#e0a447", 600: "#ebb565", 700: "#f2c98a" },
        danger: { 50: "#2c1615", 100: "#3d1c1a", 200: "#5c2724", 400: "#e0827c", 500: "#e4675f", 600: "#ec7f77", 700: "#f4aaa4" },
        info: { 50: "#122030", 100: "#172a3f", 200: "#22405f", 500: "#5c9ae0", 600: "#7aaee6", 700: "#a3c8f0" },
      },
      components: {
        "color-scheme": "dark",
        "--color-accent": "244 244 242",
        "--color-accent-hover": "214 214 208",
        "--accent-hover": "rgb(214 214 208)",
        "--nav-hover": "rgb(195 203 168)",
        "--nav-underline": "rgb(195 203 168)",
        "--band-accent": "rgb(195 203 168)",
        "--glass-alpha": "0.62",
        "--glass-edge": "rgb(255 255 255 / 0.12)",
        "--glass-edge-soft": "rgb(255 255 255 / 0.1)",
        "--media-placeholder": "rgb(58 52 46)",
        // Fills behind white type (components/ui/button.tsx): danger/sale 600–700 are light text colours here, so the
        // red button and the olive hover get their own deep fills (white on them 5.3, 6.4 and 6.9:1).
        "--danger-fill": "rgb(190 64 56)",
        "--danger-fill-hover": "rgb(170 54 47)",
        "--sale-fill-hover": "rgb(80 95 61)",
        "--header-shadow": "0 1px 0 0 rgb(255 255 255 / 0.06)",
        "--panel-shadow": "inset 0 0 0 1px rgb(255 255 255 / 0.06)",
        "--card-frame-shadow": "inset 0 0 0 1px rgb(255 255 255 / 0.06)",
        "--card-frame-shadow-hover": "inset 0 0 0 1px rgb(255 255 255 / 0.12)",
        "--badge-note-bg": "rgb(28 28 26 / 0.9)",
        "--badge-note-fg": "rgb(244 244 242)",
        "--hero-cta-fill": "rgb(244 244 242)",
        "--hero-cta-text": "rgb(28 28 26)",
        "--mode-light-art": "none",
        "--mode-dark-art": "contents",
      },
      // The sections designed dark (footer, flash sale …) render dark here: the light theme's own values, with the grey
      // text steps lifted for a dark ground (8.0 and 5.5:1 on #1C1C1A).
      bandPalette: { ink: { 400: "#b0b0aa", 500: "#8f8f89" } },
      // …and their accent the light olive, as on the page (the light mode's olive is too dark on charcoal).
      bandComponents: { "--band-accent": "rgb(195 203 168)" },
    },
  },
};

/**
 * `.ui-band-inverse` marks a section designed on the dark palette (light text on ink-950); its `data-band` attribute names
 * the section (hero, story, footer, flash, promo). A theme renders some or all of them light by mirroring the palette
 * inside them: each ink step takes its opposite (ink-950 ↔ the light surface, ink-300 ↔ ink-700 …) and the cream (light)
 * steps take dark inks, so every pairing keeps its contrast relationship. `band: "light"` mirrors every band;
 * `lightBands: [names]` only those sections. The variables that are references (brass alias, semantic roles) are
 * re-declared in the scope so they follow.
 */
function lightBand(definition) {
  const ink = { ...palette.ink, ...(definition.palette?.ink ?? {}) };
  const cream = { ...palette.cream, ...(definition.palette?.cream ?? {}) };
  const mirror = { 50: 950, 100: 900, 200: 800, 300: 700, 400: 600, 500: 500, 600: 400, 700: 300, 800: 200, 900: 100 };
  const variables = {};
  for (const [step, opposite] of Object.entries(mirror)) variables[`--color-ink-${step}`] = hexToRgbChannels(ink[opposite]);
  // The band's own surface: the theme's choice (`bandSurface`), else its soft secondary background rather than pure white.
  const [surfaceScale, surfaceStep] = (definition.bandSurface ?? "cream-200").split("-");
  variables["--color-ink-950"] = hexToRgbChannels({ ink, cream }[surfaceScale][surfaceStep]);
  Object.assign(variables, {
    "--color-cream-50": hexToRgbChannels(ink[900]),
    "--color-cream-100": hexToRgbChannels(ink[800]),
    "--color-cream-200": hexToRgbChannels(ink[700]),
    "--color-cream-300": hexToRgbChannels(ink[600]),
  });
  Object.assign(variables, referenceVariables());
  variables["--band-dark-art"] = "none";
  variables["--band-light-art"] = "contents";
  return variables;
}

/** The variables that are references to palette steps — re-declared in a scope that re-values those steps. */
function referenceVariables() {
  const variables = {};
  for (const [name, value] of Object.entries(cssVariables)) {
    if (value.startsWith("var(--color-")) variables[name] = value;
  }
  return variables;
}

/** A theme's dark colour mode on :root: its dark palette and component values. */
function darkModeVariables(dark) {
  const variables = {};
  for (const [scale, steps] of Object.entries(dark.palette ?? {})) {
    for (const [step, hex] of Object.entries(steps)) variables[`--color-${scale}-${step}`] = hexToRgbChannels(hex);
  }
  return { ...variables, ...dark.components };
}

/** Inside the sections designed on the dark palette, in a theme's dark colour mode: they render dark — the theme's light
 * palette as the base design intended it, with `dark.bandPalette` re-valued for the dark ground. */
function darkModeBandVariables(definition) {
  const variables = {};
  const scales = { ...definition.palette };
  for (const [scale, steps] of Object.entries(definition.dark.bandPalette ?? {})) scales[scale] = { ...scales[scale], ...steps };
  for (const [scale, steps] of Object.entries(scales)) {
    for (const [step, hex] of Object.entries(steps)) variables[`--color-${scale}-${step}`] = hexToRgbChannels(hex);
  }
  return { ...variables, ...referenceVariables(), "--band-dark-art": "contents", "--band-light-art": "none", ...definition.dark.bandComponents };
}

/** Palette steps a theme re-values inside the sections that stay dark (`darkBandPalette`). */
function darkBand(definition) {
  if (!definition.darkBandPalette) return {};
  const variables = {};
  for (const [scale, steps] of Object.entries(definition.darkBandPalette)) {
    for (const [step, hex] of Object.entries(steps)) variables[`--color-${scale}-${step}`] = hexToRgbChannels(hex);
  }
  return { ...variables, ...referenceVariables() };
}

/**
 * The base design's dark sections (`.ui-band-inverse`): palette steps that read differently on the dark palette. The grey
 * text steps are mid greys on light surfaces but must stay light on ink-950: ink-400 #b3b3b3 (9.6:1; the light-surface
 * #707070 would be 4.0:1) and ink-500 #8a8a8a (5.8:1, the fine print; #666666 was 3.5:1). Emitted for every store under
 * `.ui-band-inverse`; a theme's own band variables (`:root[data-brand] .ui-band-inverse…`) are more specific and win.
 */
const inverseBandVariables = {
  "--color-ink-400": hexToRgbChannels("#b3b3b3"),
  "--color-ink-500": hexToRgbChannels("#8a8a8a"),
  ...referenceVariables(),
};

/**
 * A band forced dark in a theme that may render it light: the theme's own (unmirrored) palette, the base dark-band steps,
 * the theme's dark-band steps, and its light-band component values put back to what they are outside the bands.
 */
function darkTone(definition) {
  const variables = {};
  for (const scale of ["ink", "cream"]) {
    const steps = { ...palette[scale], ...(definition.palette?.[scale] ?? {}) };
    for (const [step, hex] of Object.entries(steps)) variables[`--color-${scale}-${step}`] = hexToRgbChannels(hex);
  }
  Object.assign(variables, inverseBandVariables, darkBand(definition), referenceVariables());
  for (const name of Object.keys(definition.bandComponents ?? {})) {
    // `initial` makes the property guaranteed-invalid, so `var(--x, fallback)` uses the call site's own default.
    variables[name] = definition.components?.[name] ?? cssVariables[name] ?? "initial";
  }
  variables["--band-dark-art"] = "contents";
  variables["--band-light-art"] = "none";
  return variables;
}

const themes = {};
for (const [id, definition] of Object.entries(themeDefinitions)) {
  const variables = {};
  for (const [scale, steps] of Object.entries(definition.palette ?? {})) {
    for (const [step, hex] of Object.entries(steps)) variables[`--color-${scale}-${step}`] = hexToRgbChannels(hex);
  }
  for (const [step, value] of Object.entries(definition.radii ?? {})) variables[radiusVariable(step)] = value;
  Object.assign(variables, definition.fontVariables, definition.components);
  const hasLightBands = definition.band === "light" || (definition.lightBands?.length ?? 0) > 0;
  themes[id] = {
    label: definition.label,
    // The structural preset the storefront renders its chrome with (apps/web/lib/theme-layout.ts); `classic` = the base design.
    layout: definition.layout ?? "classic",
    cssVariables: variables,
    // Inside the light sections: every band (`lightBandRoles: null`) or the named ones.
    bandVariables: { ...(hasLightBands ? lightBand(definition) : {}), ...definition.bandComponents },
    lightBandRoles: definition.band === "light" ? null : (definition.lightBands ?? []),
    // Inside the bands that stay dark.
    darkBandVariables: darkBand(definition),
    // A band whose tone the store chose per section (Storefront Studio → Style → Tone, `data-tone` on the band).
    toneVariables: { light: { ...lightBand(definition), ...definition.bandComponents }, dark: darkTone(definition) },
    // The theme's dark colour mode, if it has one (storefront only; tailwind.config.ts emits it).
    darkModeVariables: definition.dark ? darkModeVariables(definition.dark) : {},
    // The dark mode is the store's only look: every page but the admin, whatever the device or a cookie says.
    darkAlways: Boolean(definition.dark?.always),
    darkModeBandVariables: definition.dark ? darkModeBandVariables(definition) : {},
  };
}
const DEFAULT_THEME = "default";

/* ───────────────────────────── surfaces ───────────────────────────── */

/**
 * Surfaces — a region of the app with its own visual identity, independent of the store's brand theme. The Tailwind
 * plugin emits each one under `[data-surface="<id>"]` with the COMPLETE variable set (base tokens, then the surface's
 * overrides), so nothing a brand theme set on :root leaks in: the admin looks the same in every installation. Semantic
 * roles are re-declared inside the scope, so they resolve against the surface's palette.
 *
 * `admin` — the Store Console (Blueprint V2 §H): Apple-style, light only, system type, one blue primary action.
 * `storefront` — resets a region inside the admin to the store's own look (the homepage builder's inline preview); the
 *  plugin layers the active brand theme on top of it.
 */
const surfaceDefinitions = {
  admin: {
    palette: {
      // Owner, 2026-10-31 ("clear, easy to read, beautiful"): warm neutrals, a grey with a faint warm bias instead of the
      // cool blue-grey, so white cards sit on a soft paper canvas. The text steps keep their measured contrast.
      ink: {
        50: "#fafaf8",
        100: "#f3f2ef",
        200: "#e6e4df",
        300: "#d1cec7",
        // P9 a11y (WCAG AA 4.5:1 for small text on white, the canvas #f5f5f7 AND the sidebar #efeff2): Apple's #86868b /
        // #6e6e73 measured 3.2–4.4:1 there, so the two text greys are a step darker.
        400: "#6a6a6f", // tertiary text — 5.4 / 4.9 / 4.7:1 (placeholders, hints, captions)
        500: "#5e5e63", // secondary text — 6.5 / 5.9 / 5.6:1
        600: "#4c4b4d",
        700: "#363537",
        800: "#29292a",
        900: "#1c1c1e",
        950: "#111112",
      },
      cream: { 50: "#ffffff", 100: "#f6f5f2", 200: "#efede8", 300: "#e2dfd8" },
      // One deep emerald for "good" (paid, delivered, profit) instead of a bright teal beside the primary colour.
      success: { 50: "#ecf6f1", 100: "#d4ecdf", 500: "#16805f", 600: "#0e6b50", 700: "#0a5640" },
      // Small warning text ("Unpaid", hints): #a66c1f was 4.0:1 on the canvas.
      warning: { 600: "#96611b" },
    },
    // Roles given a color of their own instead of a palette step. Blueprint V2 DR-3: Apple blue. P9 a11y: Apple's link blue
    // #0066cc (5.6:1 under white text, 5.1:1 as text on the canvas) — #0071e3 was 4.3:1 as link text on the canvas.
    // Owner, 2026-10-31: graphite primary actions replace the system blue. Colour is kept for meaning (good, warning,
    // problem), so the one dark button on a screen is always the next step.
    roles: { accent: "#1c1c1e", "accent-hover": "#3a3a3c", "accent-fg": "#ffffff" },
    fontVariables: {
      // San Francisco on Apple devices, the app's sans face everywhere else. No serif titles in the admin.
      "--font-body-family": "-apple-system, BlinkMacSystemFont, var(--font-sans), var(--font-hind)",
      "--font-display-family": "-apple-system, BlinkMacSystemFont, var(--font-sans), var(--font-hind)",
      "--font-display-weight": "600",
      "--font-display-tracking": "-0.022em",
    },
    components: {
      // Owner, 2026-12-18 ("ager black ei shundor, Apple er glossy vibe"): every filled button in the console is a lit
      // capsule (graphite with a soft top highlight), not only the Money area's.
      "--gloss": "0.6",
      "--glass-alpha": "0.72",
      "--caps-transform": "none",
      "--caps-spread": "0",
      // ERP UI plan (tab 21 §1) data meaning: one look for a figure that is an estimate (Estimated, Provisional) and one
      // for a missing value (Cost missing), everywhere. Default to the existing neutral / warning badge pairs.
      "--data-estimate-bg": "rgb(var(--color-ink-100))",
      "--data-estimate-fg": "rgb(var(--color-ink-700))",
      // Money (finance) "Liquid Glass" — owner, 2026-10-31: the finance area alone gets an iPhone-style glossy feel; the
      // rest of the admin stays flat. Recipes .liquid, .liquid-pass, .liquid-key and .liquid-chip (globals.css) read these
      // inside [data-area="finance"], which also turns the shared button gloss on.
      "--finance-gloss": "0.75",
      // Apple glossy (owner, 2026-12-18): a white card lit from above — a bright top edge, a faint shade at the foot and a
      // soft floating shadow, so cards read as polished glass panes on the warm canvas. Text sits on near-opaque white.
      "--liquid-fill": "linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(255,255,255,0.86) 100%)",
      "--liquid-shadow": "inset 0 1px 0 rgba(255,255,255,1), inset 0 -1px 0 rgba(0,0,0,0.025), 0 0 0 0.5px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04), 0 16px 36px -20px rgba(20,24,40,0.30)",
      "--liquid-shadow-hover": "inset 0 1px 0 rgba(255,255,255,1), inset 0 -1px 0 rgba(0,0,0,0.03), 0 0 0 0.5px rgba(0,0,0,0.09), 0 2px 4px rgba(0,0,0,0.05), 0 22px 42px -20px rgba(20,24,40,0.36)",
      // The Money palette: neutrals almost everywhere, colour only where it means something. Graphite actions (no
      // system blue) and one deep money green for "up" — RGB channels, so the role variables can take them.
      "--finance-canvas": "246 245 242",
      "--finance-accent": "28 28 30",
      "--finance-accent-hover": "58 58 60",
      "--finance-money-500": "22 128 95",
      "--finance-money-600": "14 107 80",
      "--finance-money-700": "10 86 64",
      // The money card (owner, 2026-11-12: one look for every module): the same white card as the rest of the console.
      // The big figure carries the weight, not a dark fill.
      "--pass-fill": "linear-gradient(180deg, rgba(255,255,255,0.98) 0%, rgba(255,255,255,0.86) 100%)",
      // One still diagonal light streak across the money card, like light on an iPhone's glass back.
      "--pass-sheen": "linear-gradient(115deg, rgba(255,255,255,0) 35%, rgba(255,255,255,0.7) 50%, rgba(255,255,255,0) 65%), linear-gradient(180deg, rgba(240,241,245,0) 40%, rgba(232,234,240,0.55) 100%)",
      "--pass-shadow": "inset 0 1px 0 rgba(255,255,255,1), inset 0 -1px 0 rgba(0,0,0,0.025), 0 0 0 0.5px rgba(0,0,0,0.07), 0 1px 2px rgba(0,0,0,0.04), 0 16px 36px -20px rgba(20,24,40,0.30)",
      // Text on the money card (RGB channels): the console's own ink and secondary grey.
      "--pass-fg": "28 28 30",
      "--pass-fg-muted": "94 94 99",
      // Wallet cards: one white material — the kind shows in a small mark, not a pastel tint.
      "--pass-cash": "#ffffff",
      "--pass-bank": "#ffffff",
      "--pass-wallet": "#ffffff",
      // The small round mark on each wallet card: money green, graphite, and bKash's own pink for mobile wallets.
      "--mark-cash": "#16805f",
      "--mark-bank": "#1c1c1e",
      "--mark-wallet": "#e2136e",
      // An action key's icon well (round, glossy).
      "--key-fill": "linear-gradient(180deg, #ffffff 0%, #eef0f4 100%)",
      "--key-shadow": "inset 0 1px 0 rgba(255,255,255,1), inset 0 -1px 0 rgba(0,0,0,0.05), 0 0 0 0.5px rgba(0,0,0,0.08), 0 8px 18px -8px rgba(20,24,40,0.30)",
      "--data-missing-bg": "rgb(var(--color-warning-100))",
      "--data-missing-fg": "rgb(var(--color-warning-700))",
    },
    // Calmer corners: cards 16px, controls 10px.
    radii: { sm: "6px", DEFAULT: "8px", md: "10px", lg: "12px", xl: "16px", "2xl": "20px", "3xl": "28px" },
    // Near-flat content (a hairline border does the separating); real depth only on floating layers.
    shadows: {
      sm: "0 1px 1px 0 rgba(0,0,0,0.03)",
      DEFAULT: "0 1px 2px 0 rgba(0,0,0,0.04), 0 0 1px 0 rgba(0,0,0,0.03)",
      lg: "0 12px 32px -12px rgba(0,0,0,0.16), 0 2px 6px -2px rgba(0,0,0,0.05)",
      float: "0 4px 14px -4px rgba(0,0,0,0.10), 0 1px 3px 0 rgba(0,0,0,0.04)",
      floatLg: "0 24px 56px -16px rgba(0,0,0,0.24), 0 4px 12px -4px rgba(0,0,0,0.08)",
      glass: "0 0 0 0.5px rgba(0,0,0,0.08), 0 12px 32px -12px rgba(0,0,0,0.18)",
      "glass-lg": "0 0 0 0.5px rgba(0,0,0,0.10), 0 28px 64px -18px rgba(0,0,0,0.30)",
      inset: "0 0 #0000", // flat fields (a literal "none" would break Tailwind's composed box-shadow list)
      glow: "0 0 0 4px rgba(28,28,30,0.16)",
    },
    // Owner, 2026-11-12 ("size efficiency, clear view"): a working tool, not a showroom. The airy 64/48/36 rhythm showed
    // six orders on a laptop screen; these are the compact steps of a desktop app, and a list shows fifteen.
    density: { sidebar: "224px", "sidebar-collapsed": "76px", header: "52px", "section-bar": "40px", page: "24px", "page-compact": "20px", row: "40px", "row-dense": "34px", control: "34px", "filter-bar": "40px" },
  },
  storefront: {},
};

const surfaces = {};
for (const [id, definition] of Object.entries(surfaceDefinitions)) {
  const variables = { ...cssVariables };
  for (const [scale, steps] of Object.entries(definition.palette ?? {})) {
    for (const [step, hex] of Object.entries(steps)) variables[`--color-${scale}-${step}`] = hexToRgbChannels(hex);
  }
  for (const [role, hex] of Object.entries(definition.roles ?? {})) variables[`--color-${role}`] = hexToRgbChannels(hex);
  for (const [step, value] of Object.entries(definition.radii ?? {})) variables[radiusVariable(step)] = value;
  for (const [key, value] of Object.entries(definition.shadows ?? {})) variables[shadowVariable(key)] = value;
  for (const [name, value] of Object.entries(definition.density ?? {})) variables[`--density-${name}`] = value;
  Object.assign(variables, definition.fontVariables, definition.components);
  surfaces[id] = { cssVariables: variables };
}

module.exports = {
  themes,
  cornerPresets,
  inverseBandVariables,
  surfaces,
  DEFAULT_THEME,
  palette,
  semantic,
  cssVariables,
  colors,
  fontFamily,
  fontSize,
  borderRadius,
  boxShadow: boxShadowRefs,
  zIndex,
  density,
  densitySpacing,
  motion,
  transitionTimingFunction,
  transitionDuration,
};
