export interface Store<S> {
  getState(): S;
  subscribe(listener: () => void): () => void;
}

export function createStore<S, E>(reducer: (state: S, event: E) => S, initial: S) {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispatch(event: E) {
      const next = reducer(state, event);
      if (next === state) return;
      state = next;
      for (const listener of listeners) listener();
    },
  };
}
