// The four urgency levels a user can pick for a task (stored in tasks.priority).
// Higher number = more urgent. Each level has a time frame the scheduler aims for.

export const URGENCY = [
  {
    value: 4,
    label: 'Very urgent',
    short: 'Very urgent',
    frame: 'Today or tomorrow',
    hint: 'Scheduled first, at the earliest open time. Can use some of your free time if needed.',
  },
  {
    value: 3,
    label: 'Prioritize, unless something is more urgent',
    short: 'Prioritize',
    frame: 'Within the next 3 days',
    hint: 'Scheduled right after very urgent tasks, at your best time of day.',
  },
  {
    value: 2,
    label: 'Need to get it done some time this week',
    short: 'This week',
    frame: 'By Sunday',
    hint: 'Fit in on your lighter days. Only cuts into free time if the week is packed.',
  },
  {
    value: 1,
    label: 'Whenever convenient',
    short: 'When convenient',
    frame: 'Only when there is spare time',
    hint: 'Never cuts into your free time. Saved for later if the week is full.',
  },
];

export const urgencyOf = (v) => URGENCY.find((u) => u.value === Number(v)) || URGENCY[2];
