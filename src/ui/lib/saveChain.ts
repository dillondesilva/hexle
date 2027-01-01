/** Runs saves one after another so a second create waits for the first slug. */
export function createSaveChain() {
  let chain = Promise.resolve<string | null>(null);
  return function enqueue(run: () => Promise<string | null>): Promise<string | null> {
    const next = chain.then(run, run);
    chain = next.then(
      () => null,
      () => null
    );
    return next;
  };
}
