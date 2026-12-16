-- FreeWeek database setup
-- Paste this whole file into Supabase > SQL Editor > New query, then click "Run".
-- It is safe to run more than once.

-- 1. User preferences (one row per user)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  wake_time text not null default '07:00',
  sleep_time text not null default '23:00',
  focus_minutes int not null default 60,
  energy_peak text not null default 'morning',
  min_free_minutes int not null default 120,
  stats_since timestamptz,
  created_at timestamptz not null default now()
);

-- 2. Fixed commitments: work shifts, classes, outings, appointments
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  category text not null default 'other',
  day_of_week int not null check (day_of_week between 0 and 6), -- 0 = Monday
  start_time text not null,  -- 'HH:MM'
  end_time text not null,    -- 'HH:MM'
  repeats boolean not null default true,
  week_start date,           -- only used when repeats = false
  created_at timestamptz not null default now()
);

-- Flexible commitments (e.g. the gym): start_time/end_time are the window it can
-- happen in, duration_minutes is how long it takes. The planner picks the exact slot.
alter table public.events add column if not exists flexible boolean not null default false;
alter table public.events add column if not exists duration_minutes int;
alter table public.events drop constraint if exists events_duration_check;
alter table public.events add constraint events_duration_check
  check (not flexible or (duration_minutes is not null and duration_minutes > 0));

-- 3. Tasks to fit into the week: assignments, errands, chores
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  category text not null default 'other',
  est_minutes int not null check (est_minutes > 0),
  remaining_minutes int,     -- null = nothing done yet (use est_minutes)
  deadline date,
  -- urgency: 1 whenever convenient, 2 this week, 3 prioritize, 4 very urgent
  priority int not null default 2,
  done boolean not null default false,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

-- Urgency levels 1-4 (also upgrades databases created with the old 1-3 rule)
alter table public.tasks drop constraint if exists tasks_priority_check;
alter table public.tasks add constraint tasks_priority_check check (priority between 1 and 4);
-- Optional best time of day for a task (null = any time)
alter table public.tasks add column if not exists time_pref text
  check (time_pref in ('morning', 'afternoon', 'evening', 'night'));

-- 4. One plan per user per week (AI notes live here)
create table if not exists public.plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  week_start date not null,
  week_note text,
  day_notes jsonb not null default '[]'::jsonb,
  unscheduled jsonb not null default '[]'::jsonb,
  note_source text,
  updated_at timestamptz not null default now(),
  unique (user_id, week_start)
);

-- 5. Scheduled time blocks + check-in results
create table if not exists public.plan_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  week_start date not null,
  day_of_week int not null check (day_of_week between 0 and 6),
  start_time text not null,
  end_time text not null,
  task_id uuid references public.tasks(id) on delete cascade,
  title text not null,
  category text not null default 'other',
  est_share int not null default 0,  -- minutes of the task estimate this block covers
  status text not null default 'planned' check (status in ('planned','done','partial','skipped')),
  actual_minutes int,
  prev_remaining int,                -- lets the user undo a check-in
  checked_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists plan_blocks_user_week on public.plan_blocks (user_id, week_start);
-- Set when a block is the planned slot of a flexible commitment
alter table public.plan_blocks add column if not exists event_id uuid references public.events(id) on delete cascade;
-- Set when the user moved a block by hand: re-planning leaves it where they put it
alter table public.plan_blocks add column if not exists pinned boolean not null default false;

-- How the user likes their week laid out: 'spread', 'early' or 'sunday'
alter table public.profiles add column if not exists week_style text not null default 'spread';

-- Row Level Security: every user can only see and change their own rows
alter table public.profiles enable row level security;
alter table public.events enable row level security;
alter table public.tasks enable row level security;
alter table public.plans enable row level security;
alter table public.plan_blocks enable row level security;

drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles for all
  using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "own events" on public.events;
create policy "own events" on public.events for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own tasks" on public.tasks;
create policy "own tasks" on public.tasks for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own plans" on public.plans;
create policy "own plans" on public.plans for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own blocks" on public.plan_blocks;
create policy "own blocks" on public.plan_blocks for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Let signed-in users reach these tables through the API
grant select, insert, update, delete on
  public.profiles, public.events, public.tasks, public.plans, public.plan_blocks
  to authenticated;
