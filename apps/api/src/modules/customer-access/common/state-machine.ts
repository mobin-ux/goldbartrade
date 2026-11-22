export class IllegalTransitionError extends Error {
  constructor(
    readonly entity: string,
    readonly from: string,
    readonly event: string,
  ) {
    super(`Illegal ${entity} transition: ${from} --${event}-->`);
    this.name = 'IllegalTransitionError';
  }
}

export type TransitionTable<S extends string, E extends string> = Readonly<Record<S, Partial<Record<E, S>>>>;

export interface StateMachine<S extends string, E extends string> {
  readonly entity: string;
  readonly table: TransitionTable<S, E>;
  /** Next state or throws `IllegalTransitionError`. */
  next(from: S, event: E): S;
  can(from: S, event: E): boolean;
  isTerminal(state: S): boolean;
}

/** Guarded state machine: the transition table is the only source of legal moves. */
export function defineStateMachine<S extends string, E extends string>(
  entity: string,
  table: TransitionTable<S, E>,
): StateMachine<S, E> {
  return {
    entity,
    table,
    next(from, event) {
      const to = table[from][event];
      if (to === undefined) {
        throw new IllegalTransitionError(entity, from, event);
      }
      return to;
    },
    can(from, event) {
      return table[from][event] !== undefined;
    },
    isTerminal(state) {
      return Object.keys(table[state]).length === 0;
    },
  };
}
