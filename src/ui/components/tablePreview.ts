import { EditorState, Prec, StateField, type Range } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from "@codemirror/view";
import {
  parseMarkdownTables,
  tableTouchesRange,
  type MarkdownTable,
  type MarkdownTableCell,
  type TableAlign,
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

/** Renders a cell's inline markdown with DOM nodes, never HTML strings. */
function appendInline(parent: HTMLElement, source: string) {
  let i = 0;
  while (i < source.length) {
    if (source[i] === "\\" && i + 1 < source.length) {
      appendText(parent, source[i + 1]);
      i += 2;
      continue;
    }
    if (source[i] === "`") {
      const end = source.indexOf("`", i + 1);
      if (end > i + 1) {
        const code = document.createElement("code");
        code.textContent = source.slice(i + 1, end);
        parent.appendChild(code);
        i = end + 1;
        continue;
      }
    }
    if (source.startsWith("~~", i)) {
      const end = source.indexOf("~~", i + 2);
      if (end > i + 2) {
        const strike = document.createElement("del");
        appendInline(strike, source.slice(i + 2, end));
        parent.appendChild(strike);
        i = end + 2;
        continue;
      }
    }
    if (source.startsWith("**", i) || source.startsWith("__", i)) {
      const mark = source.slice(i, i + 2);
      const end = source.indexOf(mark, i + 2);
      if (end > i + 2) {
        const strong = document.createElement("strong");
        appendInline(strong, source.slice(i + 2, end));
        parent.appendChild(strong);
        i = end + 2;
        continue;
      }
    }
    if ((source[i] === "*" || source[i] === "_") && source[i + 1] !== source[i]) {
      const mark = source[i];
      const end = source.indexOf(mark, i + 1);
      if (end > i + 1) {
        const em = document.createElement("em");
        appendInline(em, source.slice(i + 1, end));
        parent.appendChild(em);
        i = end + 1;
        continue;
      }
    }
    if (source[i] === "[") {
      const close = source.indexOf("]", i + 1);
      if (close > i && source[close + 1] === "(") {
        const hrefEnd = source.indexOf(")", close + 2);
        if (hrefEnd > close + 2) {
          const link = document.createElement("span");
          link.className = "cm-jot-table-link";
          appendInline(link, source.slice(i + 1, close));
          parent.appendChild(link);
          i = hrefEnd + 1;
          continue;
        }
      }
    }
    appendText(parent, source[i]);
    i++;
  }
}

function fillCell(cell: HTMLTableCellElement, data: MarkdownTableCell, align: TableAlign) {
  cell.style.textAlign = alignOf(align);
  cell.dataset.from = String(data.from);
  appendInline(cell, data.text);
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
  const sel = state.selection.main;
  if (tableTouchesRange(table, sel.from, sel.to)) return true;
  const comment = state.field(commentRangeField, false);
  return Boolean(comment && tableTouchesRange(table, comment.from, comment.to));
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
  for (const table of parseMarkdownTables(state.doc.toString())) {
    if (selectionTouches(state, table)) continue;
    if (lineNo >= table.startLine && lineNo <= table.endLine) return table;
  }
  return null;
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
