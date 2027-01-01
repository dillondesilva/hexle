import { EditorState, StateField, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, showTooltip, type DecorationSet, type Tooltip } from "@codemirror/view";
import katex from "katex";
import { scanMath } from "@shared/math";

/**
 * Live equation previews in the editor, like Obsidian:
 * - `$$ … $$` blocks keep their source and show the rendered equation underneath.
 * - Inline `$ … $` is shown rendered; moving the cursor into it shows the source again,
 *   with the rendered equation in a tooltip below.
 * Code fences and inline code are left alone.
 */

function render(latex: string, displayMode: boolean): { html: string; error: boolean } {
  try {
    return { html: katex.renderToString(latex, { displayMode, throwOnError: true, output: "html" }), error: false };
  } catch (err) {
    const message = err instanceof Error ? err.message.replace(/^KaTeX parse error:\s*/, "") : "Invalid equation";
    return { html: escapeHtml(message), error: true };
  }
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

class BlockMathWidget extends WidgetType {
  /** `editAt` set: the widget replaces the source, and clicking it moves the cursor there. */
  constructor(readonly latex: string, readonly editAt: number | null = null) {
    super();
  }
  eq(other: BlockMathWidget) {
    return other.latex === this.latex && other.editAt === this.editAt;
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement("div");
    const { html, error } = render(this.latex, true);
    wrap.className = error ? "cm-jot-math-block cm-jot-math-error" : "cm-jot-math-block";
    wrap.innerHTML = this.latex.trim() ? html : "";
    if (this.editAt !== null) {
      const at = this.editAt;
      wrap.classList.add("cm-jot-math-folded");
      wrap.title = "Click to edit";
      wrap.onmousedown = (e) => {
        e.preventDefault();
        view.dispatch({ selection: { anchor: at } });
        view.focus();
      };
    }
    // Spacing goes on a padded wrapper: CodeMirror can't measure margins on block widgets
    const outer = document.createElement("div");
    outer.className = "cm-jot-math-gap";
    outer.appendChild(wrap);
    return outer;
  }
  ignoreEvent() {
    return false;
  }
}

class InlineMathWidget extends WidgetType {
  constructor(readonly latex: string, readonly from: number) {
    super();
  }
  eq(other: InlineMathWidget) {
    return other.latex === this.latex && other.from === this.from;
  }
  toDOM(view: EditorView) {
    const span = document.createElement("span");
    const { html, error } = render(this.latex, false);
    span.className = error ? "cm-jot-math-inline cm-jot-math-error" : "cm-jot-math-inline";
    span.innerHTML = html;
    span.title = "Click to edit";
    // Clicking puts the cursor inside the source, which reveals it
    span.onmousedown = (e) => {
      e.preventDefault();
      view.dispatch({ selection: { anchor: this.from + 1 } });
      view.focus();
    };
    return span;
  }
  ignoreEvent() {
    return false;
  }
}

interface MathPreview {
  decorations: DecorationSet;
  tooltip: Tooltip | null;
}

/** The rendered equation, shown under inline maths while it's being typed. */
function mathTooltip(latex: string, pos: number): Tooltip {
  return {
    pos,
    create: () => {
      const dom = document.createElement("div");
      const { html, error } = render(latex, false);
      dom.className = error ? "cm-jot-math-tooltip cm-jot-math-error" : "cm-jot-math-tooltip";
      dom.innerHTML = html;
      return { dom };
    },
  };
}

function build(state: EditorState): MathPreview {
  const decorations: Range<Decoration>[] = [];
  let tooltip: Tooltip | null = null;
  const doc = state.doc;
  const sel = state.selection.main;
  const touched = (from: number, to: number) => sel.from <= to && sel.to >= from;
  const { blocks, spans } = scanMath(doc.toString().split("\n"));

  for (const { startLine, endLine, latex, alone } of blocks) {
    const first = doc.line(startLine + 1);
    const { to } = doc.line(endLine + 1);
    // Folding would hide a list marker or text on the same lines, so those keep their source
    if (!alone || !latex.trim() || touched(first.from, to)) {
      decorations.push(Decoration.widget({ widget: new BlockMathWidget(latex), block: true, side: 1 }).range(to));
      continue;
    }
    // Clicking puts the cursor at the start of the equation itself, not after the opening $$
    const editAt = startLine === endLine ? first.from + first.text.indexOf("$$") + 2 : doc.line(startLine + 2).from;
    decorations.push(
      Decoration.replace({ widget: new BlockMathWidget(latex, editAt), block: true }).range(first.from, to)
    );
  }

  for (const { line, start, end, latex } of spans) {
    const from = doc.line(line + 1).from + start;
    const to = doc.line(line + 1).from + end;
    // Show the source while the cursor or selection touches it
    if (touched(from, to)) {
      if (sel.empty) tooltip = mathTooltip(latex, from);
      continue;
    }
    decorations.push(Decoration.replace({ widget: new InlineMathWidget(latex, from) }).range(from, to));
  }
  return { decorations: Decoration.set(decorations, true), tooltip };
}

/** Editor extension that renders equations in place. */
export const mathPreview = StateField.define<MathPreview>({
  create: build,
  update(value, tr) {
    if (!tr.docChanged && !tr.selection) return value;
    return build(tr.state);
  },
  provide: (field) => [
    EditorView.decorations.from(field, (v) => v.decorations),
    EditorView.atomicRanges.of((view) => view.state.field(field).decorations),
    showTooltip.from(field, (v) => v.tooltip),
  ],
});
