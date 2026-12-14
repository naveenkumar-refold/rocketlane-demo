/** Colour helpers. Values mirror the tokens in tokens.css; use these when a colour is needed in JS (inline styles, SVG). */

export const PHASE_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#ec4899', '#8b5cf6'] as const;

/** Stable phase colour by phase position (0-based). */
export function phaseColor(index: number): string {
  const n = PHASE_COLORS.length;
  return PHASE_COLORS[((Math.trunc(index) % n) + n) % n]!;
}

const AVATAR_COLORS = ['#e5484d', '#e93d82', '#8e4ec6', '#5b5bd6', '#0090ff', '#12a594', '#30a46c', '#f76b15', '#ab6400', '#3e63dd'];

/** Stable colour for a user / customer / project seed (name or id). */
export function avatarColor(seed: string | number): string {
  let h = 0;
  for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length]!;
}

export type StatusCategory = 'todo' | 'progress' | 'blocked' | 'done' | 'overdue' | 'neutral';
export interface StatusTone { base: string; soft: string; ink: string }

const TONES: Record<StatusCategory, StatusTone> = {
  todo: { base: '#64748b', soft: '#f1f5f9', ink: '#475569' },
  progress: { base: '#3b82f6', soft: '#eaf2ff', ink: '#1d4ed8' },
  blocked: { base: '#f59e0b', soft: '#fff4dc', ink: '#a16207' },
  done: { base: '#16a34a', soft: '#e6f6ec', ink: '#15803d' },
  overdue: { base: '#e5484d', soft: '#fdecec', ink: '#c4262b' },
  neutral: { base: '#9ca3af', soft: '#f3f4f6', ink: '#4b5563' },
};

/** base = dot / ring colour, soft = tinted pill background, ink = pill text. */
export function statusTone(category: StatusCategory): StatusTone {
  return TONES[category] ?? TONES.neutral;
}
