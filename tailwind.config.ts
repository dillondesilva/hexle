import type { Config } from "tailwindcss";
import typography from "@tailwindcss/typography";

/**
 * Hexle brand palette (docs/brand/). `hexle` is the purple scale built around
 * the primary #9546F9 and light purple #9C6DFF, `ink` the neutrals, tinted
 * towards the brand navy #363D7C, and `night` the dark terminal surfaces.
 */
const hexle = {
  50: "#f6f1ff",
  100: "#ede4ff",
  200: "#dccbff",
  300: "#c3a6ff",
  400: "#9c6dff",
  500: "#9546f9",
  600: "#7f30e6",
  700: "#6b23c4",
  800: "#571e9c",
  900: "#47197d",
  950: "#2c0b54",
};

const ink = {
  50: "#f8f8fc",
  100: "#f1f2f8",
  200: "#e4e5f0",
  300: "#cfd1e2",
  400: "#a0a4c0",
  500: "#737899",
  600: "#535985",
  700: "#363d7c",
  800: "#262a55",
  900: "#181b3a",
  950: "#0d0f24",
};

const night = {
  50: "#f7f7fc",
  100: "#eeeff8",
  200: "#e1e2f0",
  300: "#c9cbe3",
  400: "#9a9ec4",
  500: "#6d7199",
  600: "#4d5179",
  700: "#383c63",
  800: "#262949",
  900: "#191b34",
  950: "#0b0c1d",
};

const display = ['"Space Grotesk Variable"', '"Space Grotesk"', "-apple-system", "BlinkMacSystemFont", "Segoe UI", "sans-serif"];

export default {
  content: ["./index.html", "./src/ui/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        hexle,
        ink,
        night,
        periwinkle: "#8490ff",
        navy: "#363d7c",
      },
      backgroundImage: {
        "hexle-gradient": "linear-gradient(180deg, #8490ff 0%, #9c6dff 47.5%, #9546f9 100%)",
      },
      fontFamily: {
        sans: ['"Source Sans 3 Variable"', '"Source Sans 3"', "-apple-system", "BlinkMacSystemFont", "Segoe UI", "Roboto", "sans-serif"],
        display,
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "Monaco", "Consolas", "monospace"],
      },
      typography: {
        ink: {
          css: {
            "--tw-prose-body": ink[800],
            "--tw-prose-headings": ink[950],
            "--tw-prose-lead": ink[600],
            "--tw-prose-links": hexle[700],
            "--tw-prose-bold": ink[950],
            "--tw-prose-counters": ink[500],
            "--tw-prose-bullets": ink[300],
            "--tw-prose-hr": ink[200],
            "--tw-prose-quotes": ink[900],
            "--tw-prose-quote-borders": hexle[300],
            "--tw-prose-captions": ink[500],
            "--tw-prose-kbd": ink[900],
            "--tw-prose-kbd-shadows": "24 27 58",
            "--tw-prose-code": ink[900],
            "--tw-prose-pre-code": ink[200],
            "--tw-prose-pre-bg": ink[900],
            "--tw-prose-th-borders": ink[300],
            "--tw-prose-td-borders": ink[200],
            "h1, h2, h3, h4": { fontFamily: display.join(", ") },
          },
        },
      },
    },
  },
  plugins: [typography],
} satisfies Config;
