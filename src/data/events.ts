type Listener = () => void;

const listeners = new Set<Listener>();

/** Notifies background auto-sync listeners after any local mutation. */
export function notifyLocalDataChanged(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  }
}

export function onLocalDataChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
