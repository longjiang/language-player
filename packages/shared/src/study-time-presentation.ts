import { STUDY_ACTIVITIES, canonicalStudyL2, type StudyActivity, type StudySummary, type StudyResetKind, type StudyResetRequest, type StudyResetResponse, type StudyResetMetadata } from './study-time';

/** The UI consumes the server's already-disjoint totals; it does not add
 * device intervals, extrapolate time, or convert legacy progress to days. */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const isMs = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const isDate = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value + 'T00:00:00Z')) &&
  new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
const msMap = (value: unknown, allowed: (key: string) => boolean): boolean =>
  isRecord(value) && Object.entries(value).every(([key, ms]) => allowed(key) && isMs(ms));
const activityKeys = new Set<string>(STUDY_ACTIVITIES);
const levelKeys = new Set(['1','2','3','4','5','6','7','unknown']);
const sourceKeys = new Set(['web', 'ios', 'android', 'extension']);

/** Guard malformed responses and old/mismatched cache data, including a
 * summary for a different L2. This is a shape check, not a second calculator. */
export function parseStudySummary(value: unknown, l2: string): StudySummary | null {
  const lang = canonicalStudyL2(l2);
  if (!lang || !isRecord(value) || !isMs(value.asOfMs) || !isMs(value.collectionStartMs) || value.asOfMs > 8.64e15 || value.collectionStartMs > value.asOfMs ||
      typeof value.timeZone !== 'string' || !value.timeZone || value.timeZone.length > 100 ||
      !isRecord(value.range) || !isRecord(value.lifetime)) return null;
  try { new Intl.DateTimeFormat('en', { timeZone: value.timeZone }); } catch { return null; }
  const range = value.range, lifetime = value.lifetime;
  if (!isDate(range.from) || !isDate(range.to) || range.from >= range.to || !isMs(range.totalMs) ||
      !msMap(range.byLanguage, key => key === lang) || !msMap(range.byActivity, key => activityKeys.has(key)) ||
      !msMap(range.bySource, key => sourceKeys.has(key)) || !msMap(range.byLevel, key => levelKeys.has(key)) || !Array.isArray(range.days) || range.days.length > 7 ||
      !isMs(lifetime.measuredMs) || (lifetime.legacyEstimatedMs !== null && !isMs(lifetime.legacyEstimatedMs)) ||
      !msMap(lifetime.byLanguage, key => key === lang) || !msMap(lifetime.byLevel, key => levelKeys.has(key))) return null;
  const dates = new Set<string>();
  for (const day of range.days) {
    if (!isRecord(day) || !isDate(day.date) || day.date < range.from || day.date >= range.to ||
        !isMs(day.totalMs) || !msMap(day.byActivity, key => activityKeys.has(key)) || !msMap(day.byLevel, key => levelKeys.has(key)) || dates.has(day.date)) return null;
    dates.add(day.date);
  }
  if(!validStudyResetMetadata(value)) return null;
  return value as unknown as StudySummary;
}

export function studyDatePlus(date: string, days: number): string {
  const value = new Date(date + 'T00:00:00Z');
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
export interface StudyCalendar { today: string; from: string; to: string; tz: string }
export function studyTimeMetrics(summary: StudySummary | null, calendar: StudyCalendar) {
  const comparable = !!summary && summary.timeZone === calendar.tz &&
    summary.range.from === calendar.from && summary.range.to <= calendar.to;
  return {
    todayMs: comparable ? summary!.range.days.find(day => day.date === calendar.today)?.totalMs ?? null : null,
    weekMs: comparable ? summary!.range.totalMs : null,
    measuredMs: summary?.lifetime.measuredMs ?? null,
    legacyMs: summary?.lifetime.legacyEstimatedMs ?? null,
    comparable,
  };
}
/** Include all seven calendar slots, but a day not present in the server
 * range (future day or stale cache) is unknown, never an invented zero. */
export function studyWeekBars(summary: StudySummary) {
  const byDate = new Map(summary.range.days.map(day => [day.date, day.totalMs]));
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = studyDatePlus(summary.range.from, i);
    return { date, totalMs: byDate.get(date) ?? null };
  });
  const max = Math.max(1, ...days.map(day => day.totalMs ?? 0));
  return days.map(day => ({ ...day, fraction: day.totalMs === null ? null : day.totalMs / max }));
}
export const STUDY_ACTIVITY_LABEL_KEYS: Record<StudyActivity, string> = {
  video: 'title.video', listening: 'label.listening', reading: 'label.reading', review: 'title.review',
  lesson: 'label.lesson', conversation: 'label.conversation', dictionary: 'title.dictionary',
};
export function studyActivityBreakdown(summary: StudySummary) {
  return STUDY_ACTIVITIES.flatMap(activity => {
    const ms = summary.range.byActivity[activity];
    return ms && ms > 0 ? [{ activity, totalMs: ms, fraction: summary.range.totalMs > 0
      ? Math.min(1, ms / summary.range.totalMs) : 0 }] : [];
  });
}

type Translate = (key: string, values?: Record<string, string | number>) => string;
export function studyTimeDuration(ms: number | null, locale: string, t: Translate): string {
  if (ms === null) return '—';
  if (ms > 0 && ms < 60_000) return t('study_time.under_minute');
  const totalMinutes = Math.floor(ms / 60_000);
  const hours = Math.floor(totalMinutes / 60), minutes = totalMinutes % 60;
  const number = (n: number) => {
    try { return new Intl.NumberFormat(locale).format(n); } catch { return String(n); }
  };
  const values = { hours: number(hours), minutes: number(minutes) };
  return t(hours > 0 ? minutes > 0 ? 'study_time.hours_minutes' : 'study_time.hours' : 'study_time.minutes', values);
}
export function studyDateLabel(date: string, locale: string, weekday = false): string {
  try {
    return new Intl.DateTimeFormat(locale, weekday
      ? { weekday: 'short', timeZone: 'UTC' }
      : { month: 'short', day: 'numeric', timeZone: 'UTC' })
      .format(new Date(date + 'T00:00:00Z'));
  } catch { return date; }
}
export function studyAsOfLabel(summary: StudySummary, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: 'numeric',
      minute: '2-digit', timeZone: summary.timeZone }).format(new Date(summary.asOfMs));
  } catch { return new Date(summary.asOfMs).toISOString(); }
}

/** Level groups are historical selected-level snapshots for measured V3
 * time only, never a proficiency assessment or legacy estimate. */
export function studyLevelBreakdown(byLevel: Record<string, number>) {
  return [...levelKeys].flatMap(level => {
    const ms = byLevel[level];
    return ms && ms > 0 ? [{ level, totalMs: ms }] : [];
  });
}

/** Reset fields are additive; old servers and caches truthfully advertise no
 * deletion capability. Never infer capability solely from local configuration. */
export function validStudyResetMetadata(value: Record<string, unknown>): boolean {
  const epochs=value.resetEpochs, caps=value.resetCapabilities, watermark=value.lastResetMs;
  return (epochs===undefined || msMap(epochs, key => canonicalStudyL2(key)===key))
    && (caps===undefined || (isRecord(caps) && typeof caps.measured==='boolean' && typeof caps.legacy==='boolean'))
    && (watermark===undefined || isMs(watermark));
}
export function studyResetRequest(summary: StudySummary|null, l2:string, kind: StudyResetKind, requestId:string): StudyResetRequest|null {
  const language=canonicalStudyL2(l2);
  if(!summary || !language || kind!=='measured' || summary.resetCapabilities?.measured!==true) return null;
  return {l2:language,kind,requestId,expectedEpoch:summary.resetEpochs?.[language]??0};
}
export function parseStudyResetResponse(value:unknown, request:StudyResetRequest):StudyResetResponse|null {
  if(!isRecord(value)||value.l2!==request.l2||value.kind!==request.kind||value.requestId!==request.requestId||!isMs(value.resetAtMs))return null;
  if(request.kind!=='measured'||!isMs(value.epoch)||value.epoch!==request.expectedEpoch+1)return null;
  return value as unknown as StudyResetResponse;
}
export function studyResetMetadata(result:StudyResetResponse):StudyResetMetadata {
  return {lastResetMs:result.resetAtMs,resetEpochs:{[result.l2]:result.epoch}};
}

/** Classic's static host does not serve every direct L1/L2 profile URL.
 * Its existing authenticated login route navigates to the profile internally. */
export function classicStudyTimeManageUrl(l1:string,l2:string):string {
  const pair='/'+encodeURIComponent(canonicalStudyL2(l1)??l1)+'/'+encodeURIComponent(canonicalStudyL2(l2)??l2)+'/profile';
  return 'https://v2.languageplayer.io/login/?redirect='+encodeURIComponent(pair);
}
