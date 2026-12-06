import type { ObjectValues } from "#types/type-helpers";

/** GRAFTED: The kinds of trait a graft piece can carry. */
export const GraftKind = {
  /** A move the donor knew */
  MOVE: 0,
  /** The donor's ability */
  ABILITY: 1,
  /** One of the donor's types */
  TYPE: 2,
  /** The donor's nature */
  NATURE: 3,
  /** One of the donor's base stats */
  STAT: 4,
} as const;

export type GraftKind = ObjectValues<typeof GraftKind>;
