import type { ComponentProps } from "react";
import type ReactMarkdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";

interface MdNode {
  type: string;
  children?: MdNode[];
  data?: { hProperties?: { className?: string[] } };
  position?: { start: { offset?: number } };
}

/** Centres a `$$ … $$` that has a paragraph to itself; remark-math treats it as inline. */
function remarkDisplayMath() {
  return (tree: MdNode, file: { value: unknown }) => {
    const source = String(file.value);
    const visit = (node: MdNode) => {
      const only = node.type === "paragraph" && node.children?.length === 1 ? node.children[0] : null;
      if (only?.type === "inlineMath" && source.startsWith("$$", only.position?.start.offset ?? source.length)) {
        only.data = { ...only.data, hProperties: { className: ["language-math", "math-display"] } };
      }
      node.children?.forEach(visit);
    };
    visit(tree);
  };
}

type Plugins = Pick<ComponentProps<typeof ReactMarkdown>, "remarkPlugins" | "rehypePlugins">;

/** Plugins for every rendered markdown view. Pass the text through `normalizeMath` first. */
export const markdownPlugins: Plugins = {
  remarkPlugins: [remarkGfm, remarkMath, remarkDisplayMath],
  rehypePlugins: [rehypeKatex],
};
