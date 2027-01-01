import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, type DecorationSet } from "@codemirror/view";

export interface CommentRange {
  from: number;
  to: number;
}

/** Sets or clears the highlight that stays on a passage while its chat is open. */
export const setCommentRange = StateEffect.define<CommentRange | null>();

/** The highlighted passage, mapped through later edits. */
export const commentRangeField = StateField.define<CommentRange | null>({
  create: () => null,
  update(range, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setCommentRange)) return effect.value;
    }
    if (!range || !tr.docChanged) return range;
    const from = tr.changes.mapPos(range.from, 1);
    const to = tr.changes.mapPos(range.to, -1);
    return from < to ? { from, to } : null;
  },
  provide: (field) =>
    EditorView.decorations.from(field, (range): DecorationSet => {
      if (!range || range.from >= range.to) return Decoration.none;
      return Decoration.set([Decoration.mark({ class: "cm-jot-comment-range" }).range(range.from, range.to)]);
    }),
});
