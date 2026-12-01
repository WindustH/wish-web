// ReorderItem accepts `layout=false` at runtime, but publishes only its animated layout modes.
export const snapReorderLayout = false as unknown as true;
// Motion merges this into the release animation. Type false applies the final position directly.
export const snapReorderDrag = { type: false, velocity: 0 } as const;
