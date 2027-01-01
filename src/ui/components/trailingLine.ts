import { Annotation, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";

// A closing fence or $$ line as the jot's last line leaves nowhere below it to type
const BLOCK_EDGE = /^\s*(`{3,}|~{3,}|\$\$)\s*$/;

/** Marks the edit that adds a line beside a block at the start or end of the jot, so the snip box's edit guard lets it through. */
export const openTrailingLine = Annotation.define<boolean>();

function endsWithBlockEdge(view: EditorView): boolean {
  const { doc } = view.state;
  return BLOCK_EDGE.test(doc.line(doc.lines).text);
}

function openLineAtEnd(view: EditorView): boolean {
  const end = view.state.doc.length;
  view.dispatch({
    changes: { from: end, insert: "\n" },
    selection: { anchor: end + 1 },
    scrollIntoView: true,
    userEvent: "input",
    annotations: openTrailingLine.of(true),
  });
  return true;
}

/** Lets you leave a code or math block that ends the jot: Down on its last line, or a click below it, adds a new line. */
export function trailingLine() {
  return [
    Prec.high(
      keymap.of([
        {
          key: "ArrowDown",
          run: (view) => {
            const { selection, doc } = view.state;
            const sel = selection.main;
            if (selection.ranges.length > 1 || !sel.empty) return false;
            if (doc.lineAt(sel.head).number !== doc.lines || !endsWithBlockEdge(view)) return false;
            return openLineAtEnd(view);
          },
        },
      ])
    ),
    EditorView.domEventHandlers({
      mousedown(event, view) {
        // Only clicks on the empty editor area, not on text or widgets such as a snip result
        if (event.button !== 0 || event.shiftKey || event.target !== view.contentDOM) return false;
        if (!endsWithBlockEdge(view)) return false;
        const bottom = view.coordsAtPos(view.state.doc.length)?.bottom;
        if (bottom == null || event.clientY <= bottom) return false;
        event.preventDefault();
        view.focus();
        return openLineAtEnd(view);
      },
    }),
  ];
}
