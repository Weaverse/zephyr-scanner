/** @type {import('tailwindcss').Config} */

// Shoreline (#13). Every color reads a custom property from
// src/styles/tokens.css, so the tokens live in one place. The palette
// replaces Tailwind's: only these names exist.
const v = (name) => `var(--${name})`;
const grade = (g) => ({ DEFAULT: v(`grade-${g}`), tint: v(`grade-${g}-tint`), ink: v(`grade-${g}-ink`) });

export default {
  content: ["./src/**/*.{astro,html,js,jsx,md,mdx,ts,tsx}"],
  theme: {
    colors: {
      transparent: "transparent",
      current: "currentColor",
      white: "#ffffff",
      page: v("bg"),
      surface: { DEFAULT: v("surface"), sunken: v("surface-sunken") },
      aqua: { DEFAULT: v("hero"), tint: v("hero-tint") },
      ink: { DEFAULT: v("text"), muted: v("text-muted") },
      line: { DEFAULT: v("border"), strong: v("border-strong") },
      primary: { DEFAULT: v("primary"), hover: v("primary-hover"), on: v("on-primary") },
      link: v("link"),
      focus: v("focus"),
      deep: { DEFAULT: v("deep"), on: v("on-deep"), muted: v("on-deep-muted"), focus: v("focus-on-deep") },
      code: { bg: v("code-bg"), text: v("code-text"), key: v("code-key"), string: v("code-string") },
      sand: v("accent-sand"),
      icon: {
        discoverability: v("icon-discoverability"),
        content: v("icon-content"),
        commerce: v("icon-commerce"),
        "product-data": v("icon-product-data"),
        checkout: v("icon-checkout"),
      },
      grade: { a: grade("a"), b: grade("b"), c: grade("c"), d: grade("d"), f: grade("f") },
      unknown: { DEFAULT: v("unknown"), tint: v("unknown-tint"), ink: v("unknown-ink") },
      track: v("track"),
      "badge-label": v("badge-label"),
    },
    fontFamily: {
      display: ["Newsreader", "Iowan Old Style", "Charter", "Georgia", "serif"],
      sans: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
      mono: ["ui-monospace", "SF Mono", "Menlo", "Consolas", "Liberation Mono", "monospace"],
    },
    extend: {
      // Type scale: ratio 1.25 on 16 px, plus the hero and the score numeral.
      fontSize: {
        "2xs": ["12px", "1.4"],
        xs: ["13px", "1.45"],
        sm: ["14px", "1.5"],
        md: ["15px", "1.55"],
        base: ["16px", "1.6"],
        lg: ["18px", "1.55"],
        xl: ["20px", "1.4"],
        "2xl": ["25px", "1.2"],
        "3xl": ["31px", "1.15"],
        "4xl": ["39px", "1.15"],
        "5xl": ["49px", "1.1"],
        "6xl": ["61px", "1.05"],
        hero: ["76px", "1.02"],
        score: ["132px", "0.9"],
      },
      borderRadius: {
        sm: v("radius-sm"),
        md: v("radius-md"),
        lg: v("radius-lg"),
        xl: v("radius-xl"),
      },
      boxShadow: {
        sm: v("shadow-sm"),
        md: v("shadow-md"),
        lg: v("shadow-lg"),
      },
      maxWidth: {
        wrap: "1120px",
      },
    },
  },
};
