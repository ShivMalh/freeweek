// Learns from check-ins.
//  - multiplier: how long tasks really take compared with the user's estimate
//    (per task type once there are 2+ finished tasks of that type)
//  - periodRate: how often the user finishes blocks in the morning / afternoon / evening

import { toMin, periodOf } from './dates.js';

const round2 = (x) => Math.round(x * 100) / 100;
const avg = (arr) => arr.reduce((s, x) => s + x, 0) / arr.length;
const clampRatio = (r) => Math.min(2, Math.max(0.8, r));

export function computeStats(history = [], tasks = [], since = null) {
  const sinceTime = since ? new Date(since).getTime() : 0;
  const hist = history.filter(
    (b) =>
      b.task_id &&
      b.status &&
      b.status !== 'planned' &&
      (!b.checked_at || new Date(b.checked_at).getTime() >= sinceTime)
  );

  // Completion rate by time of day
  const per = { morning: { n: 0, score: 0 }, afternoon: { n: 0, score: 0 }, evening: { n: 0, score: 0 } };
  for (const b of hist) {
    const p = per[periodOf(toMin(b.start_time))];
    p.n += 1;
    p.score += b.status === 'done' ? 1 : b.status === 'partial' ? 0.5 : 0;
  }
  const periodRate = {};
  for (const [k, v] of Object.entries(per)) periodRate[k] = v.n >= 3 ? round2(v.score / v.n) : null;

  // Actual vs. estimated time for finished tasks
  const actualByTask = {};
  for (const b of hist) {
    if (b.status === 'done' || b.status === 'partial') {
      actualByTask[b.task_id] = (actualByTask[b.task_id] || 0) + (Number(b.actual_minutes) || 0);
    }
  }
  const byCat = {};
  const all = [];
  for (const t of tasks) {
    if (!t.done || !t.est_minutes) continue;
    if (sinceTime && t.completed_at && new Date(t.completed_at).getTime() < sinceTime) continue;
    const actual = actualByTask[t.id];
    if (!actual) continue;
    const r = actual / t.est_minutes;
    (byCat[t.category] ||= []).push(r);
    all.push(r);
  }
  const multiplier = {};
  if (all.length >= 2) multiplier.all = round2(clampRatio(avg(all)));
  for (const [cat, arr] of Object.entries(byCat)) if (arr.length >= 2) multiplier[cat] = round2(clampRatio(avg(arr)));

  const done = hist.filter((b) => b.status === 'done').length;
  const partial = hist.filter((b) => b.status === 'partial').length;
  const ranked = Object.entries(periodRate)
    .filter(([, v]) => v != null)
    .sort((a, b) => b[1] - a[1]);

  return {
    multiplier,
    periodRate,
    checkedBlocks: hist.length,
    completionRate: hist.length ? round2((done + 0.5 * partial) / hist.length) : null,
    tasksMeasured: all.length,
    estimateRatio: all.length ? round2(avg(all)) : null,
    bestPeriod: ranked.length >= 2 ? ranked[0][0] : null,
  };
}
