import type { EventType, ProctorEvent, RiskLevel, RiskWeights, Severity } from './types';

export const EVENT_META: Record<EventType, { label: string; severity: Severity; serious: boolean }> = {
  multiple_faces: { label: 'Multiple faces detected', severity: 'critical', serious: true },
  no_face: { label: 'Face not detected', severity: 'high', serious: false },
  looking_away: { label: 'Looking away from screen', severity: 'medium', serious: false },
  tab_switch: { label: 'Tab or window switched', severity: 'high', serious: true },
  fullscreen_exit: { label: 'Fullscreen exited', severity: 'medium', serious: false },
  mic_off: { label: 'Microphone disconnected', severity: 'high', serious: true },
  camera_off: { label: 'Camera disconnected', severity: 'critical', serious: true },
  screen_share_off: { label: 'Screen sharing stopped', severity: 'high', serious: true },
  voice: { label: 'Voice detected', severity: 'high', serious: true },
  inactivity: { label: 'Suspicious inactivity', severity: 'low', serious: false },
  network_lost: { label: 'Network connection lost', severity: 'medium', serious: false },
  copy_paste: { label: 'Copy / paste blocked', severity: 'medium', serious: false },
  identity_mismatch: { label: 'Identity mismatch', severity: 'critical', serious: true },
};

/** Rule breaks that warn the learner. They are counted together; at the exam's limit the exam closes. */
export const WARNING_TYPES: EventType[] = ['multiple_faces', 'no_face', 'looking_away', 'tab_switch', 'fullscreen_exit', 'voice', 'copy_paste', 'camera_off', 'mic_off', 'screen_share_off'];
export const isWarningType = (t: EventType) => WARNING_TYPES.includes(t);

export const DEFAULT_WEIGHTS: RiskWeights = {
  perEvent: {
    multiple_faces: 22, no_face: 8, looking_away: 4, tab_switch: 7, fullscreen_exit: 5,
    mic_off: 10, camera_off: 18, screen_share_off: 12, voice: 9, inactivity: 2, network_lost: 3, copy_paste: 4, identity_mismatch: 25,
  },
  perSecond: { no_face: 0.25, looking_away: 0.12, voice: 0.2, camera_off: 0.3 },
  thresholds: { medium: 31, high: 61, critical: 81 },
};

/**
 * Saturating score: raw points from every event (count + duration) are mapped
 * onto 0–100 so a handful of serious events moves the score quickly while a
 * long tail of minor ones levels off. Reviewed events still count — review
 * means "seen", not "dismissed".
 */
export function riskScore(events: ProctorEvent[], w: RiskWeights = DEFAULT_WEIGHTS): number {
  let raw = 0;
  for (const e of events) {
    raw += w.perEvent[e.type] ?? DEFAULT_WEIGHTS.perEvent[e.type] ?? 0;
    raw += (w.perSecond[e.type] ?? 0) * e.durationSec;
  }
  return Math.round(100 * (1 - Math.exp(-raw / 55)));
}

export function riskLevel(score: number, w: RiskWeights = DEFAULT_WEIGHTS): RiskLevel {
  if (score >= w.thresholds.critical) return 'critical';
  if (score >= w.thresholds.high) return 'high';
  if (score >= w.thresholds.medium) return 'medium';
  return 'low';
}

export const RISK_ORDER: Record<RiskLevel, number> = { critical: 3, high: 2, medium: 1, low: 0 };

export const RISK_STYLE: Record<RiskLevel, { label: string; chip: string; dot: string; ring: string; text: string; bar: string }> = {
  critical: { label: 'Critical', chip: 'bg-red-50 text-red-700 ring-red-200', dot: 'bg-red-600', ring: 'ring-red-500', text: 'text-red-600', bar: 'bg-red-600' },
  high: { label: 'High', chip: 'bg-orange-50 text-orange-700 ring-orange-200', dot: 'bg-orange-500', ring: 'ring-orange-400', text: 'text-orange-600', bar: 'bg-orange-500' },
  medium: { label: 'Medium', chip: 'bg-amber-50 text-amber-700 ring-amber-200', dot: 'bg-amber-400', ring: 'ring-amber-300', text: 'text-amber-600', bar: 'bg-amber-400' },
  low: { label: 'Low', chip: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500', ring: 'ring-emerald-300', text: 'text-emerald-600', bar: 'bg-emerald-500' },
};

export const SEVERITY_STYLE: Record<Severity, string> = {
  critical: 'bg-red-50 text-red-700 ring-red-200',
  high: 'bg-orange-50 text-orange-700 ring-orange-200',
  medium: 'bg-amber-50 text-amber-700 ring-amber-200',
  low: 'bg-slate-100 text-slate-600 ring-slate-200',
};
