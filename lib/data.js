// All reads and writes to Supabase live here, plus the "plan my week" flow.

import { supabase } from './supabase';
import { DEFAULT_PREFS, buildPlan, summarizeWeek } from './scheduler';
import { computeStats } from './stats';
import { fallbackNotes } from './notes';
import { weekStartISO } from './dates';

function check({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

// ---------- profile / preferences (use case 1) ----------
export async function loadProfile(userId) {
  const row = check(await supabase.from('profiles').select('*').eq('id', userId).maybeSingle());
  return { exists: Boolean(row), prefs: { ...DEFAULT_PREFS, ...(row || {}) } };
}

export async function saveProfile(userId, prefs) {
  const row = {
    id: userId,
    display_name: prefs.display_name || null,
    wake_time: prefs.wake_time,
    sleep_time: prefs.sleep_time,
    focus_minutes: Number(prefs.focus_minutes),
    energy_peak: prefs.energy_peak,
    min_free_minutes: Number(prefs.min_free_minutes),
    week_style: prefs.week_style || 'spread',
  };
  check(await supabase.from('profiles').upsert(row));
}

export async function saveWeekStyle(userId, week_style) {
  check(await supabase.from('profiles').upsert({ id: userId, week_style }));
}

export async function resetLearning(userId) {
  check(await supabase.from('profiles').upsert({ id: userId, stats_since: new Date().toISOString() }));
}

// Start over: removes every commitment, task, planned block, check-in and plan.
// Settings on the profile (wake time, week style, ...) are kept.
export async function clearEverything(userId) {
  for (const table of ['plan_blocks', 'plans', 'tasks', 'events']) {
    check(await supabase.from(table).delete().eq('user_id', userId));
  }
}

// ---------- commitments and tasks (use case 2) ----------
export async function loadEventsForWeek(weekStart) {
  return check(
    await supabase
      .from('events')
      .select('*')
      .or(`repeats.eq.true,week_start.eq.${weekStart}`)
      .order('day_of_week')
      .order('start_time')
  );
}

export async function loadEditableEvents() {
  const thisWeek = weekStartISO(0);
  return check(
    await supabase
      .from('events')
      .select('*')
      .or(`repeats.eq.true,week_start.gte.${thisWeek}`)
      .order('day_of_week')
      .order('start_time')
  );
}

export async function saveEvents(rows, editingId) {
  if (editingId) {
    check(await supabase.from('events').update(rows[0]).eq('id', editingId));
    // A flexible commitment's old slot no longer matches; the next plan places it again
    check(await supabase.from('plan_blocks').delete().eq('event_id', editingId).eq('status', 'planned'));
  } else {
    check(await supabase.from('events').insert(rows));
  }
}

export async function deleteEvent(id) {
  check(await supabase.from('events').delete().eq('id', id));
}

export async function loadTasks() {
  return check(await supabase.from('tasks').select('*').order('done').order('deadline', { ascending: true, nullsFirst: false }).order('created_at'));
}

export async function saveTask(row, editing) {
  if (editing) {
    const update = { ...row };
    // Only reset progress if nothing has been done on the task yet
    if (editing.remaining_minutes == null) update.remaining_minutes = null;
    check(await supabase.from('tasks').update(update).eq('id', editing.id));
  } else {
    check(await supabase.from('tasks').insert(row));
  }
}

export async function deleteTask(id) {
  check(await supabase.from('tasks').delete().eq('id', id));
}

// Mark a task finished. Its remaining time is kept (so it can be reopened as it was),
// and its upcoming sessions are removed from the calendar. Returns the removed
// sessions so an immediate "Undo" can put them back.
export async function completeTask(task) {
  check(await supabase.from('tasks').update({ done: true, completed_at: new Date().toISOString() }).eq('id', task.id));
  const removed = check(await supabase.from('plan_blocks').delete().eq('task_id', task.id).eq('status', 'planned').select());
  return removed || [];
}

// Un-finish a task. Pass the sessions completeTask returned to put them back on the calendar;
// otherwise the task simply goes back on the list for the next plan.
export async function reopenTask(task, restoreBlocks = []) {
  const left = task.remaining_minutes ?? task.est_minutes;
  check(
    await supabase
      .from('tasks')
      // A task finished through check-ins has 0 left: reopen it with its full estimate
      .update({ done: false, completed_at: null, remaining_minutes: left > 0 ? task.remaining_minutes : null })
      .eq('id', task.id)
  );
  if (restoreBlocks.length) check(await supabase.from('plan_blocks').insert(restoreBlocks));
}

// ---------- changing the plan by hand (from the calendar) ----------
// Move a block to another day/time. It is pinned so "Re-plan" leaves it there.
export async function moveBlock(block, { day, start, end }) {
  check(
    await supabase
      .from('plan_blocks')
      .update({ day_of_week: day, start_time: start, end_time: end, pinned: true })
      .eq('id', block.id)
  );
}

// Skip one occurrence of a flexible commitment this week (it is not placed again)
export async function skipFlexBlock(block) {
  check(
    await supabase
      .from('plan_blocks')
      .update({ status: 'skipped', actual_minutes: 0, checked_at: new Date().toISOString() })
      .eq('id', block.id)
  );
}

// ---------- week view ----------
export async function loadWeekBlocks(weekStart) {
  return check(await supabase.from('plan_blocks').select('*').eq('week_start', weekStart).order('day_of_week').order('start_time'));
}

export async function loadPlan(weekStart) {
  return check(await supabase.from('plans').select('*').eq('week_start', weekStart).maybeSingle());
}

export async function loadHistory() {
  return check(
    await supabase
      .from('plan_blocks')
      .select('task_id,status,actual_minutes,start_time,category,checked_at')
      .neq('status', 'planned')
  );
}

export async function loadStats(userId) {
  const [profile, history, tasks] = await Promise.all([loadProfile(userId), loadHistory(), loadTasks()]);
  return computeStats(history, tasks, profile.prefs.stats_since);
}

export async function loadWeekView(userId, weekStart) {
  const [profile, events, blocks, tasks, plan] = await Promise.all([
    loadProfile(userId),
    loadEventsForWeek(weekStart),
    loadWeekBlocks(weekStart),
    loadTasks(),
    loadPlan(weekStart),
  ]);
  const summary = summarizeWeek({ prefs: profile.prefs, events, blocks, tasks, weekStart });
  return { profile, events, blocks, tasks, plan, summary };
}

// ---------- plan my week (use case 3) ----------
async function fetchNotes({ summary, startDay, unscheduled, energyPeak }) {
  const days = summary.days.map((d) => ({
    index: d.index,
    name: d.name,
    items: d.items.map((i) => ({ kind: i.kind, title: i.title, category: i.category, start: i.start, end: i.end, urgency: i.urgency })),
    busyMin: d.busyMin,
    freeMin: d.freeMin,
    stress: d.stress,
    stressLabel: d.stressLabel,
    deadlines: d.deadlines,
  }));
  try {
    const { data } = await supabase.auth.getSession();
    const res = await fetch('/api/gameplan', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${data?.session?.access_token || ''}`,
      },
      body: JSON.stringify({ days, startDay, unscheduled, energyPeak }),
    });
    if (res.ok) {
      const json = await res.json();
      if (json && Array.isArray(json.days) && json.days.length === 7) return json;
    }
  } catch {
    // fall through to rule-based notes
  }
  return { ...fallbackNotes({ days: summary.days, startDay, unscheduled }), source: 'rules' };
}

export async function generatePlan({ userId, weekStart, startDay = 0, nowMin = null }) {
  const [profile, events, tasks, weekBlocks, plan, history] = await Promise.all([
    loadProfile(userId),
    loadEventsForWeek(weekStart),
    loadTasks(),
    loadWeekBlocks(weekStart),
    loadPlan(weekStart),
    loadHistory(),
  ]);
  const stats = computeStats(history, tasks, profile.prefs.stats_since);
  const openTasks = tasks.filter((t) => !t.done);

  // Keep anything already checked in, anything on earlier days, and anything the user moved by hand
  const isKept = (b) => b.day_of_week < startDay || b.status !== 'planned' || b.pinned;
  const kept = weekBlocks.filter(isKept);
  const replaced = weekBlocks.filter((b) => !isKept(b));

  const result = buildPlan({ prefs: profile.prefs, events, tasks: openTasks, stats, keptBlocks: kept, startDay, nowMin, weekStart });

  if (replaced.length) check(await supabase.from('plan_blocks').delete().in('id', replaced.map((b) => b.id)));
  if (result.blocks.length) {
    check(
      await supabase
        .from('plan_blocks')
        .insert(result.blocks.map((b) => ({ ...b, user_id: userId, week_start: weekStart })))
    );
  }

  const allBlocks = await loadWeekBlocks(weekStart);
  const summary = summarizeWeek({ prefs: profile.prefs, events, blocks: allBlocks, tasks: openTasks, weekStart });
  const notes = await fetchNotes({ summary, startDay, unscheduled: result.unscheduled, energyPeak: profile.prefs.energy_peak });

  const oldNotes = Array.isArray(plan?.day_notes) ? plan.day_notes : [];
  const dayNotes = notes.days.map((n, i) => (i < startDay ? oldNotes[i] || '' : n || ''));
  check(
    await supabase.from('plans').upsert(
      {
        user_id: userId,
        week_start: weekStart,
        week_note: notes.week,
        day_notes: dayNotes,
        unscheduled: [...result.unscheduled, ...result.deferred.map((d) => ({ ...d, later: true }))],
        note_source: notes.source || 'rules',
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,week_start' }
    )
  );
  return { ...result, notes, stats };
}

// ---------- daily check-in (use case 4) ----------
// status: 'done' | 'partial' | 'skipped'
// actual: minutes actually worked; need: extra minutes still needed (partial only)
export async function checkIn(block, task, { status, actual = 0, need = 0 }) {
  const remaining = task ? task.remaining_minutes ?? task.est_minutes : 0;
  let newRemaining = remaining;
  if (status === 'done') newRemaining = Math.max(0, remaining - (block.est_share || 0));
  if (status === 'partial') newRemaining = Math.max(0, remaining - (block.est_share || 0)) + Math.max(0, Number(need) || 0);

  check(
    await supabase
      .from('plan_blocks')
      .update({
        status,
        actual_minutes: status === 'skipped' ? 0 : Math.max(0, Number(actual) || 0),
        prev_remaining: remaining,
        checked_at: new Date().toISOString(),
      })
      .eq('id', block.id)
  );
  if (task) {
    const done = newRemaining <= 0;
    check(
      await supabase
        .from('tasks')
        .update({ remaining_minutes: newRemaining, done, completed_at: done ? new Date().toISOString() : null })
        .eq('id', task.id)
    );
  }
}

export async function undoCheckIn(block, task) {
  if (task && block.prev_remaining != null) {
    check(
      await supabase
        .from('tasks')
        .update({ remaining_minutes: block.prev_remaining, done: block.prev_remaining <= 0, completed_at: null })
        .eq('id', task.id)
    );
  }
  check(
    await supabase
      .from('plan_blocks')
      .update({ status: 'planned', actual_minutes: null, prev_remaining: null, checked_at: null })
      .eq('id', block.id)
  );
}

// Anything left unchecked on a finished day counts as not done
export async function skipUnchecked(weekStart, day) {
  check(
    await supabase
      .from('plan_blocks')
      .update({ status: 'skipped', actual_minutes: 0, checked_at: new Date().toISOString() })
      .eq('week_start', weekStart)
      .eq('day_of_week', day)
      .eq('status', 'planned')
  );
}
