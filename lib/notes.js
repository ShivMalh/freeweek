// Turns a summarized week into text. Used two ways:
//  1. weekForPrompt(): a compact description of the week that is sent to the AI
//  2. fallbackNotes(): simple rule-based game plans, used when no AI key is set
//     or the AI call fails, so the app always works

import { DAY_NAMES, fmtTime, fmtDuration } from './dates.js';
import { urgencyOf } from './urgency.js';

export function weekForPrompt({ days, startDay, unscheduled = [], energyPeak }) {
  const lines = [];
  for (const d of days) {
    if (d.index < startDay) continue;
    lines.push(`${d.name}: stress ${d.stressLabel} (${d.stress}/100), free time ${fmtDuration(d.freeMin)}`);
    if (!d.items.length) lines.push('  (nothing scheduled)');
    for (const i of d.items) {
      const what =
        i.kind === 'event' ? `commitment (${i.category})` : `task (${i.category}${i.urgency ? `, ${urgencyOf(i.urgency).short.toLowerCase()}` : ''})`;
      lines.push(`  ${fmtTime(i.start)}-${fmtTime(i.end)} ${i.title} [${what}]`);
    }
    if (d.deadlines.length) lines.push(`  Due today: ${d.deadlines.join(', ')}`);
  }
  if (unscheduled.length) lines.push(`Did not fit this week: ${unscheduled.map((u) => u.title).join(', ')}`);
  if (energyPeak) lines.push(`The user has the most energy in the ${energyPeak}.`);
  return lines.join('\n');
}

function dayNote(d) {
  if (!d.items.length) {
    return `Wide-open day with about ${fmtDuration(d.freeMin)} free. Rest up, or get ahead on something you've been putting off.`;
  }
  const parts = [];
  const tasks = d.items.filter((i) => i.kind === 'task');
  const events = d.items.filter((i) => i.kind === 'event');
  const urgent = tasks.find((i) => i.urgency === 4);
  if (urgent) parts.push(`Very urgent first: ${urgent.title} at ${fmtTime(urgent.start)}.`);
  else if (tasks.length) parts.push(`Start with ${tasks[0].title} at ${fmtTime(tasks[0].start)}.`);
  else if (events.length) parts.push(`No tasks today, just ${events[0].title} at ${fmtTime(events[0].start)}.`);
  const lastEnd = Math.max(...d.items.map((i) => i.end));
  parts.push(`You're done by ${fmtTime(lastEnd)}, with about ${fmtDuration(d.freeMin)} of free time.`);
  if (d.deadlines.length) parts.push(`Due today: ${d.deadlines.join(', ')}.`);
  if (d.stressLabel === 'High') parts.push('Heavy day, so keep breaks short and push anything optional later in the week.');
  return parts.join(' ');
}

export function fallbackNotes({ days, startDay = 0, unscheduled = [] }) {
  const active = days.filter((d) => d.index >= startDay);
  const totalFree = active.reduce((s, d) => s + d.freeMin, 0);
  let week = `About ${fmtDuration(totalFree)} of free time from ${DAY_NAMES[startDay]} through Sunday.`;
  if (active.length > 1) {
    const sorted = [...active].sort((a, b) => b.busyMin - a.busyMin);
    week += ` ${sorted[0].name} is your heaviest day and ${sorted[sorted.length - 1].name} is your lightest.`;
  }
  if (unscheduled.length) week += ` ${unscheduled.length} task${unscheduled.length > 1 ? 's' : ''} didn't fit, see below.`;
  return {
    week,
    days: days.map((d) => (d.index < startDay ? '' : dayNote(d))),
  };
}
