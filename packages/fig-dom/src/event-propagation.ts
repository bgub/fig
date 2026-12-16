export interface PropagationState {
  immediateStopped: boolean;
  stopped: boolean;
}

const UNCHANGED: PropertyDescriptor = {};

export function withCurrentTarget<T>(
  event: Event,
  currentTarget: Element,
  callback: (event: Event) => T,
): T {
  const previous = patch(event, "currentTarget", { value: currentTarget });
  try {
    return callback(event);
  } finally {
    restore(event, "currentTarget", previous);
  }
}

// Runs one logical dispatch with isolated propagation state. Live dispatches
// honor a stop made by an earlier native listener; replays ignore stale state
// left on the spent native event.
export function withPropagationState<T>(
  event: Event,
  replay: boolean,
  callback: (state: PropagationState) => T,
): T {
  const state: PropagationState = {
    immediateStopped: false,
    stopped: !replay && event.cancelBubble === true,
  };
  const nativeStop = event.stopPropagation.bind(event);
  const nativeImmediate = event.stopImmediatePropagation.bind(event);

  const prevStop = patch(event, "stopPropagation", {
    value() {
      state.stopped = true;
      nativeStop();
    },
  });
  const prevImmediate = patch(event, "stopImmediatePropagation", {
    value() {
      state.stopped = state.immediateStopped = true;
      nativeImmediate();
    },
  });
  const prevCancel = patch(event, "cancelBubble", {
    get: () => state.stopped,
    set(value: unknown) {
      // Per spec, assigning false does nothing.
      if (value === true) state.stopped = true;
    },
  });

  try {
    return callback(state);
  } finally {
    restore(event, "cancelBubble", prevCancel);
    restore(event, "stopImmediatePropagation", prevImmediate);
    restore(event, "stopPropagation", prevStop);
    // Reflect the logical stop through the restored native method. Some DOM
    // implementations expose cancelBubble as read-only.
    if (state.stopped) event.stopPropagation();
  }
}

function patch(
  target: object,
  name: PropertyKey,
  descriptor: PropertyDescriptor,
): PropertyDescriptor | undefined {
  const previous = Object.getOwnPropertyDescriptor(target, name);
  return Reflect.defineProperty(target, name, {
    configurable: true,
    ...descriptor,
  })
    ? previous
    : UNCHANGED;
}

function restore(
  target: object,
  name: PropertyKey,
  previous: PropertyDescriptor | undefined,
): void {
  if (previous === UNCHANGED) return;
  if (previous === undefined) Reflect.deleteProperty(target, name);
  else Reflect.defineProperty(target, name, previous);
}
