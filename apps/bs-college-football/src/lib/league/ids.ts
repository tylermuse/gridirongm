/**
 * Short, league-local ids (BUILD-SPEC decision 12).
 *
 * A counter in base 36: "0", "1", ... "z", "10". Uuids are random hex that does
 * not compress; in the Phase 0 spike they took a 10-season cloud snapshot from
 * 2.4 MB to 6.9 MB. A uuid is minted only when a player is exported in a draft
 * class.
 *
 * The counter lives on the league (LeagueMeta.nextId), so ids never repeat
 * within a save, across seasons or sessions.
 */
export interface IdMinter {
  next(): string;
  /** The value to store back on the league. */
  readonly counter: number;
}

export function createIdMinter(start = 0): IdMinter {
  let n = start;
  return {
    next: () => (n++).toString(36),
    get counter() { return n; },
  };
}
