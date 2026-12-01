export const cooldownMinutes = (until: number, now: number) => Math.max(1, Math.ceil((until - now) / 60000));
