import { type EditorState, StateField, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type DecorationSet } from "@codemirror/view";
import { parseFences } from "@shared/snips";

/** Small language tag on the opening fence, so the block is easy to scan. */
class CodeLangWidget extends WidgetType {
  constructor(readonly language: string) {
    super();
  }

  eq(other: CodeLangWidget) {
    return other.language === this.language;
  }

  toDOM() {
    const label = document.createElement("span");
    label.className = "cm-jot-code-lang";
    label.textContent = this.language;
    return label;
  }

  ignoreEvent() {
    return true;
  }
}

function fenceClosed(doc: EditorState["doc"], openLine: number, closeLine: number): boolean {
  if (closeLine <= openLine || closeLine > doc.lines) return false;
  const open = /^( {0,3})(`{3,}|~{3,})/.exec(doc.line(openLine).text);
  const close = /^( {0,3})(`{3,}|~{3,})\s*$/.exec(doc.line(closeLine).text);
  return Boolean(open && close && close[2][0] === open[2][0] && close[2].length >= open[2].length);
}

function buildCodeBlockDecorations(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const doc = state.doc;
  for (const fence of parseFences(doc.toString())) {
    const open = doc.line(Math.min(fence.openLine, doc.lines));
    const closed = fenceClosed(doc, fence.openLine, fence.closeLine);
    const lastLine = closed ? fence.closeLine : Math.min(fence.closeLine, doc.lines);
    for (let lineNo = fence.openLine; lineNo <= lastLine; lineNo++) {
      const line = doc.line(lineNo);
      const first = lineNo === fence.openLine;
      const last = closed && lineNo === fence.closeLine;
      decorations.push(
        Decoration.line({
          class: [
            "cm-jot-code-line",
            first ? "cm-jot-code-open" : "",
            last ? "cm-jot-code-close" : "",
            !closed && lineNo === lastLine ? "cm-jot-code-unclosed" : "",
          ]
            .filter(Boolean)
            .join(" "),
        }).range(line.from)
      );
    }
    if (fence.language) {
      decorations.push(
        Decoration.widget({
          widget: new CodeLangWidget(fence.language),
          side: 1,
        }).range(open.to)
      );
    }
  }
  return Decoration.set(decorations, true);
}

/** Plain fenced code blocks in the jot editor: source stays visible, the block grows with the text. */
export const codeBlockPreview = StateField.define<DecorationSet>({
  create: buildCodeBlockDecorations,
  update(value, tr) {
    if (!tr.docChanged) return value;
    return buildCodeBlockDecorations(tr.state);
  },
  provide: (field) => EditorView.decorations.from(field, (v) => v),
});
