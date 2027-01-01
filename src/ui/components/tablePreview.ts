import { EditorState, Prec, StateField, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from "@codemirror/view";
import {
  parseMarkdownTables,
  parseTableCellInline,
  tableTouchesRange,
  type MarkdownTable,
  type MarkdownTableCell,
  type TableAlign,
  type TableInline,
} from "@shared/tables";
import { commentRangeField } from "./commentHighlight";

/**
 * Live table previews in the editor, like equations and snips:
 * a GFM table is drawn as a table while the cursor is outside it, and the
 * pipe source is shown for editing when the cursor or a comment highlight
 * moves into it. The jot on disk stays plain markdown.
 */

function alignOf(align: TableAlign): string {
  if (align === "center") return "center";
  if (align === "right") return "right";
  return "left";
}

function appendText(parent: HTMLElement, text: string) {
  if (text) parent.appendChild(document.createTextNode(text));
}

/** Turns parsed cell tokens into DOM nodes, never HTML strings. */
function appendTokens(parent: HTMLElement, tokens: TableInline[]) {
  for (const token of tokens) {
    if (token.type === "text") {
      appendText(parent, token.text);
      continue;
    }
    if (token.type === "code") {
      const code = document.createElement("code");
      code.textContent = token.text;
      parent.appendChild(code);
      continue;
    }
    const tag = token.type === "em" ? "em" : token.type === "strong" ? "strong" : token.type === "del" ? "del" : "span";
    const el = document.createElement(tag);
    if (token.type === "link") el.className = "cm-jot-table-link";
    appendTokens(el, token.children);
    parent.appendChild(el);
  }
}

function fillCell(cell: HTMLTableCellElement, data: MarkdownTableCell, align: TableAlign) {
  cell.style.textAlign = alignOf(align);
  cell.dataset.from = String(data.from);
  appendTokens(cell, parseTableCellInline(data.text));
}

class TablePreviewWidget extends WidgetType {
  constructor(readonly table: MarkdownTable) {
    super();
  }

  eq(other: TablePreviewWidget) {
    return other.table.from === this.table.from && tableKey(other.table) === tableKey(this.table);
  }

  toDOM(view: EditorView) {
    const table = this.table;
    const wrap = document.createElement("div");
    wrap.className = "cm-jot-table-gap";
    const scroller = document.createElement("div");
    scroller.className = "cm-jot-table-scroll";
    const el = document.createElement("table");
    el.className = "cm-jot-table";
    el.title = "Click to edit";

    const thead = document.createElement("thead");
    const headRow = document.createElement("tr");
    table.header.forEach((cell, i) => {
      const th = document.createElement("th");
      fillCell(th, cell, table.align[i] ?? null);
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    el.appendChild(thead);

    if (table.rows.length > 0) {
      const tbody = document.createElement("tbody");
      for (const row of table.rows) {
        const tr = document.createElement("tr");
        row.forEach((cell, i) => {
          const td = document.createElement("td");
          fillCell(td, cell, table.align[i] ?? null);
          tr.appendChild(td);
        });
        tbody.appendChild(tr);
      }
      el.appendChild(tbody);
    }

    const editAt = (target: EventTarget | null) => {
      const cell = target instanceof Element ? target.closest("[data-from]") : null;
      const from = cell ? Number((cell as HTMLElement).dataset.from) : table.from;
      const pos = Number.isFinite(from) ? from : table.from;
      view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
      view.focus();
    };
    el.onmousedown = (e) => {
      e.preventDefault();
      editAt(e.target);
    };

    scroller.appendChild(el);
    wrap.appendChild(scroller);
    return wrap;
  }

  ignoreEvent() {
    return false;
  }
}

function tableKey(table: MarkdownTable): string {
  const cells = [table.header, ...table.rows]
    .map((row) => row.map((cell) => cell.raw).join("\t"))
    .join("\n");
  return `${table.align.join(",")}\n${cells}`;
}

function selectionTouches(state: EditorState, table: MarkdownTable): boolean {
  if (state.selection.ranges.some((range) => tableTouchesRange(table, range.from, range.to))) return true;
  const comments = state.field(commentRangeField, false)?.ranges ?? [];
  return comments.some((comment) => tableTouchesRange(table, comment.from, comment.to));
}

function buildTableDecorations(state: EditorState): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  for (const table of parseMarkdownTables(state.doc.toString())) {
    if (selectionTouches(state, table)) continue;
    decorations.push(
      Decoration.replace({
        widget: new TablePreviewWidget(table),
        block: true,
      }).range(table.from, table.to)
    );
  }
  return Decoration.set(decorations, true);
}

function foldedTableAt(state: EditorState, lineNo: number): MarkdownTable | null {
  let found: MarkdownTable | null = null;
  state.field(tablePreview).between(0, state.doc.length, (_from, _to, deco) => {
    const widget = deco.spec.widget;
    if (!(widget instanceof TablePreviewWidget)) return;
    const table = widget.table;
    if (lineNo >= table.startLine && lineNo <= table.endLine) found = table;
  });
  return found;
}

/** Up or Down onto a folded table steps into its nearest source line. */
function enterTable(view: EditorView, dir: -1 | 1): boolean {
  const { state } = view;
  const sel = state.selection.main;
  if (!sel.empty || state.selection.ranges.length > 1) return false;
  const line = state.doc.lineAt(sel.head);
  const target = line.number + dir;
  if (target < 1 || target > state.doc.lines) return false;
  const table = foldedTableAt(state, target);
  if (!table) return false;
  const source = state.doc.line(dir > 0 ? table.startLine : table.endLine);
  const column = Math.min(sel.head - line.from, source.length);
  view.dispatch({ selection: { anchor: source.from + column }, scrollIntoView: true });
  return true;
}

/** Editor extension that draws markdown tables while they are not being edited. */
export const tablePreview = StateField.define<DecorationSet>({
  create: buildTableDecorations,
  update(value, tr) {
    const commentChanged =
      tr.startState.field(commentRangeField, false) !== tr.state.field(commentRangeField, false);
    if (!tr.docChanged && !tr.selection && !commentChanged) return value;
    return buildTableDecorations(tr.state);
  },
  provide: (field) => [
    EditorView.decorations.from(field, (v) => v),
    Prec.high(
      keymap.of([
        { key: "ArrowUp", run: (view) => enterTable(view, -1) },
        { key: "ArrowDown", run: (view) => enterTable(view, 1) },
      ])
    ),
  ],
});
