/** Viewport width below which comment threads open as a bottom sheet. */
export const COMMENT_RAIL_NARROW_PX = 900;

export interface CommentCardLayout {
  id: string;
  /** Preferred top, aligned with the commented passage. */
  top: number;
  height: number;
}

export interface StackedCommentCard {
  id: string;
  top: number;
}

/** True when the comment thread should open as a bottom sheet. */
export function commentRailIsNarrow(width: number): boolean {
  return width < COMMENT_RAIL_NARROW_PX;
}

/**
 * Place cards at their passage, then push later cards down so they don't overlap.
 * Cards keep the order of their passages.
 */
export function stackCommentCards(cards: CommentCardLayout[], gap = 8): StackedCommentCard[] {
  const ordered = [...cards].sort((a, b) => a.top - b.top || a.id.localeCompare(b.id));
  let floor = Number.NEGATIVE_INFINITY;
  return ordered.map((card) => {
    const top = Math.max(card.top, floor);
    floor = top + card.height + gap;
    return { id: card.id, top };
  });
}
