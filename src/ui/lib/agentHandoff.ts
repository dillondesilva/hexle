/**
 * Save the jot, then hand the prompt to the terminal.
 * A failed or conflicted save returns null and must not open the terminal.
 */
export async function saveThenHandoff(
  save: () => Promise<string | null>,
  handoff: (slug: string) => void
): Promise<boolean> {
  const slug = await save();
  if (!slug) return false;
  handoff(slug);
  return true;
}
