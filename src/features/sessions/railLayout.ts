// Rail membership and offsets are planned from content, never from virtual scroll measurements.
export const RAIL_PITCH = 27;
/** One thing that happened: a step of a run (with its step key), or a notice (stepKey null).
 *  `step` and `preview` ride along for the window a gathered node opens; the placing here never
 *  reads them. */
export interface RailEvent {
  waitFor?: string;
  polls?: RailEvent[];
  chipKey: string;
  stepKey: string | null;
  icon: string;
  failed: boolean;
  warn: boolean;
  tip: string;
  seq?: number;
  step?: any;
  preview?: string;
}
/** A placed node: one event when `event` is set, or a gathered count of several. */
export interface RailNode {
  y: number;
  icon: string;
  count: number;
  failed: boolean;
  warn: boolean;
  tip: string;
  seq?: number;
  event: RailEvent | null;
  events: RailEvent[];
}

export interface RailPlan {
  nodes: RailNode[];
  minHeight: number;
}
export interface RailRow {
  top: number;
  events: RailEvent[];
  plan: RailPlan;
}

/** A short row gets one mark; a longer reply can show a small stack. Reserve exactly the
 * space the marks need. Measuring Markdown, images, or some distant row cannot change this plan. */
export function planRailRow(events: RailEvent[], estimatedHeight: number): RailPlan {
  if (!events.length) return { nodes: [], minHeight: 0 };
  const slots = Math.min(events.length, 8, Math.max(1, Math.floor((estimatedHeight - 4) / RAIL_PITCH)));
  const nodes = Array.from({ length: slots }, (_, i) => {
    const event = events[i]!;
    const members = i === slots - 1 ? events.slice(i) : [event];
    return {
      y: 16 + i * RAIL_PITCH,
      event: members.length === 1 ? event : null,
      events: members,
      icon: event.icon,
      count: members.length,
      failed: members.some((e) => e.failed),
      warn: members.some((e) => e.warn),
      tip: event.tip,
      seq: event.seq,
    };
  });
  return { nodes, minHeight: slots * RAIL_PITCH + 4 };
}

/** Translation only: the row and its marks use the same virtual origin. No merging, spreading
 * or borrowing space from another message during a scroll or ResizeObserver callback. */
export function layoutRail(rows: readonly RailRow[]) {
  const nodes = rows.flatMap((row) => row.plan.nodes.map((n) => ({ ...n, y: row.top + n.y })));
  return { nodes, line: nodes.length ? { top: nodes[0]!.y, bottom: nodes.at(-1)!.y } : null };
}
