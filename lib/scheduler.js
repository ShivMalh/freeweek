// The FreeWeek planning "formula".
// Plain code places tasks into free time (so times are always valid and never overlap).
// The AI is only used afterwards to write the daily game plans.
//
// Goals, in order:
//   1. never overlap a commitment, and leave a short buffer between things
//   2. finish tasks before their deadlines, most urgent first, each within its
//      urgency level's time frame (very urgent: today/tomorrow, prioritize: 3 days,
//      this week: by Sunday, whenever convenient: only in spare time)
//   3. keep at least the user's minimum free time each day
//   4. lay the workload out the way the user likes it (week_style: spread evenly,
//      get it done early, or Sunday reset), never piling everything onto one day
//   5. use the user's habits: pad estimates if they usually run long, and favor
//      the times of day when they actually get things done
//   6. respect a task's chosen time of day (morning / afternoon / evening / night),
//      if it has one

import { toMin, toHHMM, dayIndex, periodOf, DAY_NAMES } from './dates.js';

export const DEFAULT_PREFS = {
  wake_time: '07:00',
  sleep_time: '23:00',
  focus_minutes: 60,
  energy_peak: 'morning',
  min_free_minutes: 120,
  week_style: 'spread',
};

// How the user likes their week laid out (chosen with three buttons on the Week page / Settings)
//   spread  even amount of task time on every day
//   early   get it done early: pack tasks into the first days, keep the rest of the week free
//   sunday  Sunday reset: lean on Sunday (up to SUNDAY_CAP) for anything not needed sooner,
//           and spread the rest evenly
export const WEEK_STYLES = ['spread', 'early', 'sunday'];
const SUNDAY_CAP = 300; // minutes of tasks Sunday takes before the rest spreads out
const EARLY_DAY_CAP = 360; // "get it done early" still won't put more than ~6h of tasks on one day

// Optional time of day for a task (tasks.time_pref). Null means any time.
// A task with one is only placed inside that window, never over a commitment. If the
// window is full every day before the deadline, the planner tries again at any time
// and reports it (offTime), instead of leaving the task out.
export const TIME_PREFS = {
  morning: { label: 'Morning', from: 0, to: 12 * 60 },
  afternoon: { label: 'Afternoon', from: 12 * 60, to: 17 * 60 },
  evening: { label: 'Evening', from: 17 * 60, to: 21 * 60 },
  night: { label: 'Night', from: 21 * 60, to: 24 * 60 },
};

const STEP = 15; // start times snap to 15 minutes
const BUF = 10; // minutes of breathing room around every item
const MAX_ERRAND_RUN = 150; // minutes of errands batched into one trip

const roundUp = (n, s = STEP) => Math.ceil(n / s) * s;

// How each urgency level is scheduled (see lib/urgency.js for the labels).
//   windowDays    time frame to aim for, counted from the first day being planned
//   earlyWeight   how strongly to prefer earlier days over lighter days
//   mayUseFreeTime  allowed to dip below the daily free-time minimum if the week is full
//   spread        penalty for putting two sessions of the same task on one day
export const URGENCY_RULES = {
  4: { windowDays: 1, earlyWeight: 400, mayUseFreeTime: true, spread: 0 }, // Very urgent: today or tomorrow
  3: { windowDays: 3, earlyWeight: 60, mayUseFreeTime: true, spread: 60 }, // Prioritize: next 3 days
  2: { windowDays: 6, earlyWeight: 15, mayUseFreeTime: true, spread: 75 }, // This week: by Sunday
  1: { windowDays: 6, earlyWeight: 0, mayUseFreeTime: false, spread: 75 }, // Whenever convenient: spare time only
};

const FRAMES = { 4: 'today or tomorrow', 3: 'the next 3 days', 2: 'this week', 1: 'spare time' };
const urgencyFrame = (u) => FRAMES[u];

// A close deadline raises urgency automatically: due within a day -> very urgent,
// within 3 days -> prioritize, later this week -> this week. Overdue -> very urgent.
export function effectiveUrgency(level, dl, startDay = 0) {
  let u = Math.max(1, Math.min(4, Number(level) || 2));
  if (dl != null && dl <= 6) {
    if (dl <= startDay + 1) u = Math.max(u, 4);
    else if (dl <= startDay + 3) u = Math.max(u, 3);
    else u = Math.max(u, 2);
  }
  return u;
}

export function dayBounds(prefs) {
  const p = { ...DEFAULT_PREFS, ...(prefs || {}) };
  const wake = toMin(p.wake_time);
  let sleep = toMin(p.sleep_time);
  if (sleep <= wake) sleep = 24 * 60; // bedtime after midnight: plan until midnight
  return { wake, sleep, awake: sleep - wake };
}

// Merge overlapping intervals and clip them to [lo, hi]
function union(intervals, lo, hi) {
  const list = intervals
    .map(([s, e]) => [Math.max(s, lo), Math.min(e, hi)])
    .filter(([s, e]) => e > s)
    .sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const iv of list) {
    const last = out[out.length - 1];
    if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

function gapsOf(merged, lo, hi) {
  const gaps = [];
  let cur = lo;
  for (const [s, e] of merged) {
    if (s > cur) gaps.push([cur, s]);
    cur = Math.max(cur, e);
  }
  if (hi > cur) gaps.push([cur, hi]);
  return gaps;
}

const lengthOf = (ivs) => ivs.reduce((sum, [s, e]) => sum + (e - s), 0);

export function stressScore(busyMin, awake, itemCount, deadlineCount) {
  const raw = (busyMin / Math.max(awake, 1)) * 90 + 4 * Math.max(0, itemCount - 3) + 10 * deadlineCount;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function stressLabel(score) {
  if (score < 35) return 'Low';
  if (score < 65) return 'Medium';
  return 'High';
}

// ---------------------------------------------------------------------------
// Summarize a week: items per day, free time, stress, deadlines, free windows.
// events: rows from the events table already filtered to this week
// blocks: rows from plan_blocks (or new blocks with the same fields)
// ---------------------------------------------------------------------------
export function summarizeWeek({ prefs, events = [], blocks = [], tasks = [], weekStart }) {
  const { wake, sleep, awake } = dayBounds(prefs);
  const taskById = Object.fromEntries(tasks.map((t) => [t.id, t]));
  // Urgency as the scheduler sees it on that day (a close deadline raises it)
  const urgencyOn = (taskId, d) => {
    const t = taskById[taskId];
    if (!t) return undefined;
    const dl = t.deadline && weekStart ? dayIndex(weekStart, t.deadline) : null;
    return effectiveUrgency(t.priority ?? 2, dl, d);
  };
  const days = [];
  for (let d = 0; d < 7; d++) {
    const items = [
      ...events
        .filter((e) => e.day_of_week === d && !e.flexible)
        .map((e) => ({
          id: e.id,
          kind: 'event',
          title: e.title,
          category: e.category,
          start: toMin(e.start_time),
          end: toMin(e.end_time),
        })),
      ...blocks
        .filter((b) => b.day_of_week === d)
        .map((b) => ({
          id: b.id,
          kind: b.event_id ? 'event' : 'task',
          flexible: Boolean(b.event_id),
          pinned: Boolean(b.pinned),
          event_id: b.event_id || null,
          title: b.title,
          category: b.category,
          start: toMin(b.start_time),
          end: toMin(b.end_time),
          status: b.status || 'planned',
          task_id: b.task_id,
          est_share: b.est_share,
          actual_minutes: b.actual_minutes,
          urgency: urgencyOn(b.task_id, d),
        })),
    ]
      .filter((i) => i.end > i.start)
      .sort((a, b) => a.start - b.start || a.end - b.end);

    const busy = union(items.map((i) => [i.start, i.end]), wake, sleep);
    const eventBusy = union(items.filter((i) => i.kind === 'event').map((i) => [i.start, i.end]), wake, sleep);
    const busyMin = lengthOf(busy);
    const eventMin = lengthOf(eventBusy);
    const deadlines = weekStart
      ? tasks.filter((t) => !t.done && t.deadline && dayIndex(weekStart, t.deadline) === d).map((t) => t.title)
      : [];
    const score = stressScore(busyMin, awake, items.length, deadlines.length);
    const gaps = gapsOf(busy, wake, sleep);
    // Flexible commitments with no slot yet (shown as their window until the week is planned)
    const flexPending = events
      .filter((e) => e.flexible && e.day_of_week === d && !blocks.some((b) => b.event_id === e.id))
      .map((e) => ({ id: e.id, title: e.title, category: e.category, start: toMin(e.start_time), end: toMin(e.end_time), duration: e.duration_minutes }));
    days.push({
      index: d,
      name: DAY_NAMES[d],
      items,
      busyMin,
      eventMin,
      taskMin: busyMin - eventMin,
      // "Free time" = open stretches of 30+ minutes (short gaps between things don't count)
      freeMin: lengthOf(gaps.filter(([s, e]) => e - s >= 30)),
      gaps,
      flexPending,
      deadlines,
      stress: score,
      stressLabel: stressLabel(score),
    });
  }
  return { wake, sleep, awake, days };
}

// ---------------------------------------------------------------------------
// Build the plan.
//   prefs      user preferences (profiles row)
//   events     this week's commitments
//   tasks      open tasks (done = false)
//   stats      output of computeStats() from lib/stats.js
//   keptBlocks blocks that stay as they are (already checked in, or earlier days)
//   startDay   first day to plan (0 = Monday)
//   nowMin     if planning today, the current time so nothing lands in the past
// Returns { blocks, unscheduled, deferred, late, tightDays }
// ---------------------------------------------------------------------------
export function buildPlan({ prefs, events = [], tasks = [], stats = {}, keptBlocks = [], startDay = 0, nowMin = null, weekStart }) {
  const p = { ...DEFAULT_PREFS, ...(prefs || {}) };
  const { wake, sleep, awake } = dayBounds(p);
  const focus = Math.max(15, Number(p.focus_minutes) || 60);
  const minFree = Math.max(0, Number(p.min_free_minutes) || 0);
  const multiplier = stats.multiplier || {};
  const periodRate = stats.periodRate || {};
  const mult = (cat) => multiplier[cat] ?? multiplier.all ?? 1;

  // Occupied time per day. Flexible commitments only block time once they get a slot (below).
  const blocked = Array.from({ length: 7 }, () => []);
  const flexEvents = events.filter((e) => e.flexible);
  for (const e of events.filter((ev) => !ev.flexible)) {
    const s = toMin(e.start_time);
    const en = toMin(e.end_time);
    if (en > s && e.day_of_week >= 0 && e.day_of_week < 7) blocked[e.day_of_week].push([s, en]);
  }
  for (const b of keptBlocks) blocked[b.day_of_week]?.push([toMin(b.start_time), toMin(b.end_time)]);

  // Today: nothing before "now"
  let todayCut = null;
  if (nowMin != null && startDay >= 0 && startDay < 7) {
    todayCut = Math.min(sleep, roundUp(nowMin + 15));
    if (todayCut > wake) blocked[startDay].push([wake, todayCut]);
  }

  const freeMinutes = (d) => lengthOf(gapsOf(union(blocked[d], wake, sleep), wake, sleep));

  // Workload per day, for the week style. Counted over the WHOLE day: today's work shift
  // still counts after it ends, so the rest of today doesn't look empty and soak up every task.
  const style = WEEK_STYLES.includes(p.week_style) ? p.week_style : 'spread';
  const taskMin = Array(7).fill(0);
  const eventMin = Array(7).fill(0);
  for (const e of events) if (!e.flexible && e.day_of_week >= 0 && e.day_of_week < 7) eventMin[e.day_of_week] += Math.max(0, toMin(e.end_time) - toMin(e.start_time));
  for (const b of keptBlocks) {
    const len = toMin(b.end_time) - toMin(b.start_time);
    if (b.task_id) taskMin[b.day_of_week] += len;
    else eventMin[b.day_of_week] += len;
  }
  // Share of the day still open for planning (today after "now" is smaller)
  const availFrac = (d) => (d === startDay && todayCut != null ? Math.max(0.15, (sleep - Math.max(wake, todayCut)) / awake) : 1);

  // Lower = better day for this unit
  function styleScore(d, avail, free, unit, lastDay) {
    const load = taskMin[d] / availFrac(d) + 0.35 * eventMin[d]; // task time weighs most; a long shift counts too
    if (style === 'early') {
      const cap = EARLY_DAY_CAP * availFrac(d); // tonight only gets its share of the cap
      let s = (d - startDay) * 90; // earliest day first
      if (taskMin[d] > 0 && taskMin[d] + unit.dur <= cap) s -= 60; // batch onto days that already have tasks
      if (taskMin[d] + unit.dur > cap) s += 400; // but never a crushing day
      return s + 0.1 * eventMin[d];
    }
    if (style === 'sunday' && d === 6 && lastDay >= 6 && taskMin[6] + unit.dur <= SUNDAY_CAP) return load - 500;
    return load;
  }
  const minFreeFor = (d) =>
    d === startDay && todayCut != null ? Math.round((minFree * Math.max(0, sleep - todayCut)) / awake) : minFree;

  function candidates(d, dur) {
    const merged = union(blocked[d], wake, sleep);
    const res = [];
    for (const [gs, ge] of gapsOf(merged, wake, sleep)) {
      const lo = gs === wake ? wake : gs + BUF;
      const hi = ge === sleep ? sleep : ge - BUF;
      for (let s = roundUp(lo); s + dur <= hi; s += STEP) {
        res.push({
          s,
          nextToSomething: (gs !== wake && s - lo < STEP) || (ge !== sleep && hi - (s + dur) < STEP),
        });
      }
    }
    return res;
  }

  function slotScore(c, unit) {
    const period = periodOf(c.s);
    let score = periodRate[period] ?? 0.8; // how often the user finishes things at this time of day
    if (unit.deep && period === p.energy_peak) score += 0.35; // hard work at peak energy
    if (unit.u === 4) score -= (c.s - wake) / 480; // very urgent: as early as possible
    if (unit.category === 'errand' && period !== 'morning') score += 0.1;
    if (c.nextToSomething) score += 0.2; // stack next to commitments -> bigger free blocks
    if (c.s < wake + 30) score -= 0.15; // leave a little morning routine time
    return score - c.s / 100000; // tie-break: earlier
  }

  const newBlocks = [];
  const unscheduled = [];

  // ---- flexible commitments (e.g. the gym) ---------------------------------
  // Placed before tasks because they are commitments: tasks fit around them.
  // Each gets the best open slot inside its window, so the time can vary by day.
  const flexScore = (c) => {
    let score = c.nextToSomething ? 0.2 : 0; // next to other things -> bigger free blocks
    if (c.s < wake + 30) score -= 0.15;
    return score - c.s / 100000; // tie-break: earlier
  };
  const flexQueue = flexEvents
    .filter((e) => e.day_of_week >= startDay && e.day_of_week < 7)
    .filter((e) => !keptBlocks.some((b) => b.event_id === e.id)) // already has a slot (checked in, or moved by the user)
    .sort((a, b) => toMin(a.end_time) - toMin(a.start_time) - (toMin(b.end_time) - toMin(b.start_time))); // tightest window first
  for (const e of flexQueue) {
    const d = e.day_of_week;
    const dur = Math.max(STEP, Number(e.duration_minutes) || 60);
    const lo = toMin(e.start_time);
    const hi = toMin(e.end_time);
    const cands = candidates(d, dur).filter((c) => c.s >= lo && c.s + dur <= hi);
    if (!cands.length) {
      unscheduled.push({ title: `${e.title} (${DAY_NAMES[d]})`, minutes: dur, reason: 'no open slot inside its time window' });
      continue;
    }
    const best = cands.reduce((a, c) => (flexScore(c) > flexScore(a) ? c : a));
    newBlocks.push({
      day_of_week: d,
      start_time: toHHMM(best.s),
      end_time: toHHMM(best.s + dur),
      task_id: null,
      event_id: e.id,
      title: e.title,
      category: e.category,
      est_share: 0,
      status: 'planned',
    });
    blocked[d].push([best.s, best.s + dur]);
    eventMin[d] += dur;
  }

  // ---- turn tasks into schedulable units -----------------------------------
  const units = [];
  const errands = [];
  for (const t of tasks) {
    if (t.done) continue;
    // Sessions the user moved by hand stay put and count toward the task
    const pinnedShare = keptBlocks
      .filter((b) => b.task_id === t.id && b.pinned && b.status === 'planned')
      .reduce((s, b) => s + (b.est_share || 0), 0);
    const remaining = (t.remaining_minutes ?? t.est_minutes) - pinnedShare;
    if (!remaining || remaining <= 0) continue;
    const dl = t.deadline && weekStart ? dayIndex(weekStart, t.deadline) : null;
    const u = effectiveUrgency(t.priority ?? 2, dl, startDay);
    const padded = Math.max(STEP, roundUp(remaining * mult(t.category)));
    const base = {
      dl,
      u,
      category: t.category,
      deep: t.category === 'assignment' || u >= 3,
      timePref: TIME_PREFS[t.time_pref] ? t.time_pref : null,
    };
    if (t.category === 'errand' && padded <= MAX_ERRAND_RUN) {
      errands.push({ t, remaining, padded, ...base });
      continue;
    }
    // Split long tasks into focus-length sessions
    const durs = [];
    if (padded <= focus * 1.5) durs.push(padded);
    else {
      let left = padded;
      while (left > 0) {
        const d = Math.min(focus, left);
        durs.push(d);
        left -= d;
      }
      const last = durs[durs.length - 1];
      if (durs.length > 1 && last < 30) {
        durs.pop();
        durs[durs.length - 1] += last;
      }
    }
    let shareLeft = remaining;
    durs.forEach((dur, i) => {
      const share = i === durs.length - 1 ? shareLeft : Math.round((remaining * dur) / padded);
      shareLeft -= share;
      const title = durs.length > 1 ? `${t.title} (part ${i + 1}/${durs.length})` : t.title;
      units.push({ ...base, dur, label: title, taskId: t.id, parts: [{ t, title, dur, share }] });
    });
  }

  // Batch errands of the same urgency (and the same time of day, if one was chosen) into one trip
  errands.sort((a, b) => b.u - a.u || String(a.timePref).localeCompare(String(b.timePref)) || (a.dl ?? 99) - (b.dl ?? 99));
  let run = null;
  for (const e of errands) {
    if (!run || run.u !== e.u || run.timePref !== e.timePref || run.dur + e.padded > MAX_ERRAND_RUN) {
      run = { dl: e.dl, u: e.u, category: 'errand', deep: false, timePref: e.timePref, dur: 0, parts: [] };
      units.push(run);
    }
    run.dur += e.padded;
    run.parts.push({ t: e.t, title: e.t.title, dur: e.padded, share: e.remaining });
    if (e.dl != null) run.dl = run.dl == null ? e.dl : Math.min(run.dl, e.dl);
  }
  for (const u of units) if (u.parts.length > 1 && u.category === 'errand') u.label = 'Errand run';

  // Scheduling order: most urgent first, then nearest deadline, then longest
  units.sort((a, b) => b.u - a.u || (a.dl ?? 99) - (b.dl ?? 99) || b.dur - a.dur);

  // ---- place units ---------------------------------------------------------
  const deferred = [];
  const late = [];
  const offTime = []; // tasks whose chosen time of day was full, placed at another time
  const tightDays = new Set();
  const sessionsOn = Array.from({ length: 7 }, () => ({})); // task id -> sessions already on that day

  for (const unit of units) {
    const rule = URGENCY_RULES[unit.u];
    const hasDeadline = unit.dl != null && unit.dl >= startDay && unit.dl <= 6;
    const lastDay = hasDeadline ? unit.dl : 6; // a real deadline is a hard limit
    const targetDay = Math.min(lastDay, startDay + rule.windowDays); // the level's time frame (soft)

    const win = unit.timePref ? TIME_PREFS[unit.timePref] : null;
    const pick = (protectFree, inWindow) => {
      let best = null;
      for (let d = startDay; d <= lastDay; d++) {
        const free = freeMinutes(d);
        if (protectFree && free - unit.dur - BUF < minFreeFor(d)) continue;
        let cands = candidates(d, unit.dur); // open time only: never over a commitment
        if (inWindow && win) cands = cands.filter((c) => c.s >= win.from && c.s + unit.dur <= win.to);
        if (!cands.length) continue;
        const avail = d === startDay && todayCut != null ? Math.max(0, sleep - Math.max(wake, todayCut)) : awake;
        let dayScore = styleScore(d, avail, free, unit, lastDay);
        dayScore += (d - startDay) * rule.earlyWeight; // urgent work goes earlier
        if (d > targetDay) dayScore += 300 * (d - targetDay); // stay inside the time frame
        if (hasDeadline && d === unit.dl && d > startDay) dayScore += 90; // try to finish the day before it's due
        if (unit.taskId) dayScore += rule.spread * (sessionsOn[d][unit.taskId] || 0); // spread long tasks out
        if (!best || dayScore < best.dayScore) best = { d, dayScore, cands };
      }
      return best;
    };

    // Urgent and must-do-this-week tasks may use some protected free time; "whenever convenient" never does
    const tryPlace = (inWindow) => {
      let c = pick(true, inWindow);
      if (c || !rule.mayUseFreeTime) return { choice: c, tight: false };
      c = pick(false, inWindow);
      return { choice: c, tight: Boolean(c) };
    };
    let { choice, tight } = tryPlace(true);
    let movedOffTime = false;
    // The chosen time of day is taken by commitments on every day that works: try again at any time
    if (!choice && win) {
      ({ choice, tight } = tryPlace(false));
      movedOffTime = Boolean(choice);
    }

    const title = unit.label || unit.parts[0].title;
    if (!choice) {
      if (unit.u === 1) deferred.push({ title, minutes: unit.dur, reason: 'saved for a week with more room' });
      else unscheduled.push({ title, minutes: unit.dur, reason: hasDeadline ? 'not enough open time before the deadline' : 'not enough open time left this week' });
      continue;
    }

    if (tight) tightDays.add(choice.d);
    if (choice.d > targetDay) late.push({ title, day: choice.d, frame: urgencyFrame(unit.u) });
    if (movedOffTime) offTime.push({ title, day: choice.d, pref: win.label.toLowerCase() });
    const best = choice.cands.reduce((a, c) => (slotScore(c, unit) > slotScore(a, unit) ? c : a));
    let t = best.s;
    for (const part of unit.parts) {
      newBlocks.push({
        day_of_week: choice.d,
        start_time: toHHMM(t),
        end_time: toHHMM(t + part.dur),
        task_id: part.t.id,
        title: part.title,
        category: part.t.category,
        est_share: part.share,
        status: 'planned',
      });
      t += part.dur;
    }
    blocked[choice.d].push([best.s, best.s + unit.dur]);
    taskMin[choice.d] += unit.dur;
    if (unit.taskId) sessionsOn[choice.d][unit.taskId] = (sessionsOn[choice.d][unit.taskId] || 0) + 1;
  }

  newBlocks.sort((a, b) => a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time));

  // Number multi-session tasks in time order: "Essay (part 1/3)", "(part 2/3)", ...
  const byTask = {};
  for (const b of newBlocks) if (/\(part \d+\/\d+\)$/.test(b.title)) (byTask[b.task_id] ||= []).push(b);
  for (const list of Object.values(byTask)) {
    const name = list[0].title.replace(/ \(part \d+\/\d+\)$/, '');
    list.forEach((b, i) => {
      b.title = `${name} (part ${i + 1}/${list.length})`;
    });
  }
  return { blocks: newBlocks, unscheduled, deferred, late, offTime, tightDays: [...tightDays] };
}
