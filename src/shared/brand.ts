/**
 * The Hexle brand: name, colours and the hexagon mark, shared by the web
 * studio, the desktop app's own pages and the CLI.
 * Source: Hexle brand guidelines (docs/brand/).
 */

export const PRODUCT_NAME = "Hexle";
/** The CLI command, npm bin and the prefix of the agent skills (`/hexle-attach`). */
export const CLI_NAME = "hexle";

export const BRAND_COLORS = {
  /** Primary purple */
  purple: "#9546F9",
  /** Light purple */
  lilac: "#9C6DFF",
  /** Blue */
  periwinkle: "#8490FF",
  /** Navy */
  navy: "#363D7C",
  black: "#000000",
  white: "#FFFFFF",
} as const;

/** The brand gradient runs top to bottom: blue, light purple, purple. */
export const BRAND_GRADIENT_STOPS: ReadonlyArray<readonly [offset: number, color: string]> = [
  [0, BRAND_COLORS.periwinkle],
  [0.475, BRAND_COLORS.lilac],
  [1, BRAND_COLORS.purple],
];

/** The mark's tight bounds, in its own units. */
export const HEXLE_MARK_VIEWBOX = "24.3 15 222 195";

/** The hexagon mark with its "H" and "X", as filled paths. */
export const HEXLE_MARK_PATHS: ReadonlyArray<{ d: string; evenOdd: boolean }> = [
  { d: "M97.29 187.988L134.907 124.428H121.779L97.29 165.806V187.988Z", evenOdd: false },
  { d: "M122.061 101.428H135.189L97.29 37.3919L97.29 59.5736L122.061 101.428Z", evenOdd: false },
  { d: "M135.391 101.428H148.519L173.29 59.5737V37.392L135.391 101.428Z", evenOdd: false },
  { d: "M173.29 165.806V187.987L135.673 124.428H148.801L173.29 165.806Z", evenOdd: false },
  { d: "M84.79 22.2791C87.9098 22.2791 90.4388 24.8081 90.4388 27.9279L90.4388 202.928C90.4388 206.048 87.9097 208.577 84.79 208.577C81.6702 208.577 79.1412 206.048 79.1412 202.928L79.1412 27.9279C79.1412 24.8081 81.6703 22.2791 84.79 22.2791Z", evenOdd: true },
  { d: "M185.79 22.2791C188.91 22.2791 191.439 24.8081 191.439 27.9279V202.928C191.439 206.048 188.91 208.577 185.79 208.577C182.67 208.577 180.141 206.048 180.141 202.928V27.9279C180.141 24.8081 182.67 22.2791 185.79 22.2791Z", evenOdd: true },
  { d: "M188.736 112.69C188.736 115.81 186.207 118.339 183.088 118.339L87.4924 118.339C84.3726 118.339 81.8436 115.81 81.8436 112.69C81.8436 109.57 84.3726 107.041 87.4924 107.041L183.088 107.041C186.207 107.041 188.736 109.57 188.736 112.69Z", evenOdd: true },
  { d: "M84.9681 27.9464L36.966 111.089C36.4875 111.917 36.4875 112.938 36.966 113.767L84.9681 196.909C85.4466 197.738 86.3309 198.249 87.2879 198.249H183.292C184.249 198.249 185.133 197.738 185.612 196.909L233.614 113.767C234.092 112.938 234.092 111.917 233.614 111.089L185.612 27.9464C185.133 27.1177 184.249 26.6071 183.292 26.6071H87.2879C86.3309 26.6071 85.4466 27.1177 84.9681 27.9464ZM26.9139 105.285C24.362 109.705 24.362 115.151 26.9139 119.571L74.9161 202.713C77.468 207.133 82.1841 209.856 87.2879 209.856H183.292C188.396 209.856 193.112 207.133 195.664 202.713L243.666 119.571C246.218 115.151 246.218 109.705 243.666 105.285L195.664 22.1429C193.112 17.7228 188.396 15 183.292 15H87.2879C82.1841 15 77.468 17.7228 74.9161 22.1429L26.9139 105.285Z", evenOdd: true }
];

/** The mark as an SVG string, filled with a colour or, by default, the brand gradient. */
export function hexleMarkSvg(opts: { size?: number; fill?: string; id?: string } = {}): string {
  const id = opts.id ?? "hexle-mark-gradient";
  const fill = opts.fill ?? `url(#${id})`;
  const size = opts.size ?? 24;
  const defs = opts.fill
    ? ""
    : `<defs><linearGradient id="${id}" x1="0" y1="15" x2="0" y2="210" gradientUnits="userSpaceOnUse">${BRAND_GRADIENT_STOPS.map(
        ([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`
      ).join("")}</linearGradient></defs>`;
  const paths = HEXLE_MARK_PATHS.map(
    (p) => `<path d="${p.d}"${p.evenOdd ? ' fill-rule="evenodd" clip-rule="evenodd"' : ""}/>`
  ).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${HEXLE_MARK_VIEWBOX}" width="${Math.round((size * 222) / 195)}" height="${size}" aria-hidden="true">${defs}<g fill="${fill}">${paths}</g></svg>`;
}
