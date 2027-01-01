import { RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, GutterMarker, gutter, type DecorationSet } from "@codemirror/view";

export interface CommentRange {
  id: string;
  from: number;
  to: number;
}

/** Replaces the highlighted comment passages. */
export const setCommentRanges = StateEffect.define<CommentRange[]>();

/** Click handler for a gutter marker, kept on the editor so the gutter can stay mounted. */
export const setCommentMarkerClick = StateEffect.define<(id: string) => void>();

interface CommentHighlightState {
  ranges: CommentRange[];
  onMarkerClick: (id: string) => void;
}

function mapRanges(ranges: CommentRange[], tr: { docChanged: boolean; changes: { mapPos: (pos: number, assoc?: number) => number } }): CommentRange[] {
  if (!tr.docChanged) return ranges;
  const next: CommentRange[] = [];
  for (const range of ranges) {
    const from = tr.changes.mapPos(range.from, 1);
    const to = tr.changes.mapPos(range.to, -1);
    if (from < to) next.push({ ...range, from, to });
  }
  return next;
}

class CommentGutterMarker extends GutterMarker {
  constructor(
    readonly id: string,
    readonly onClick: (id: string) => void
  ) {
    super();
  }

  eq(other: CommentGutterMarker) {
    return other.id === this.id;
  }

  toDOM() {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "cm-jot-comment-marker";
    if (!this.id) {
      button.classList.add("cm-jot-comment-marker-spacer");
      button.tabIndex = -1;
      button.setAttribute("aria-hidden", "true");
      return button;
    }
    button.title = "Open comment";
    button.setAttribute("aria-label", "Open comment");
    button.onmousedown = (e) => e.preventDefault();
    button.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.onClick(this.id);
    };
    return button;
  }
}

function commentDecorations(ranges: CommentRange[]): DecorationSet {
  const marks = ranges
    .filter((range) => range.from < range.to)
    .map((range) => Decoration.mark({ class: "cm-jot-comment-range" }).range(range.from, range.to));
  return Decoration.set(marks, true);
}

/** Highlighted passages and gutter markers for comment threads. */
export const commentRangeField = StateField.define<CommentHighlightState>({
  create: () => ({ ranges: [], onMarkerClick: () => {} }),
  update(value, tr) {
    let ranges = mapRanges(value.ranges, tr);
    let onMarkerClick = value.onMarkerClick;
    for (const effect of tr.effects) {
      if (effect.is(setCommentRanges)) ranges = effect.value;
      if (effect.is(setCommentMarkerClick)) onMarkerClick = effect.value;
    }
    if (ranges === value.ranges && onMarkerClick === value.onMarkerClick) return value;
    return { ranges, onMarkerClick };
  },
  provide: (field) => [
    EditorView.decorations.from(field, (value) => commentDecorations(value.ranges)),
    EditorView.editorAttributes.from(field, (value) => ({
      class: value.ranges.length ? "cm-jot-has-comments" : "",
    })),
    gutter({
      class: "cm-jot-comment-gutter",
      markers: (view) => {
        const { ranges, onMarkerClick } = view.state.field(field);
        const builder = new RangeSetBuilder<GutterMarker>();
        const seen = new Set<number>();
        const ordered = [...ranges].sort((a, b) => a.from - b.from);
        for (const range of ordered) {
          if (range.from >= range.to) continue;
          const line = view.state.doc.lineAt(range.from);
          if (seen.has(line.from)) continue;
          seen.add(line.from);
          builder.add(line.from, line.from, new CommentGutterMarker(range.id, onMarkerClick));
        }
        return builder.finish();
      },
      initialSpacer: () => new CommentGutterMarker("", () => {}),
    }),
  ],
});
