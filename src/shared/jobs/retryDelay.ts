export const DEFAULT_MAX_ATTEMPTS = 8;

/** 30 s, 2 min, 15 min, 1 h, 4 h, 7 h, 9 h: 21 h 17 min in total. */
export const RETRY_DELAYS_S = [30, 120, 900, 3600, 14400, 25200, 32400];

/** Delay after failed try `attempt` (1-based). Types with a higher limit repeat the last delay. */
export function retryDelayMs(attempt: number): number {
  const i = Math.min(Math.max(attempt, 1), RETRY_DELAYS_S.length) - 1;
  return RETRY_DELAYS_S[i] * 1000;
}
