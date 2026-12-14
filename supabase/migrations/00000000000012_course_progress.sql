-- Course progress: which talks of a course (lib/courses.ts) a signed-in
-- viewer has finished. course_slug and talk_id point into the course list and
-- the video catalog in data/streameth.db, so there are no foreign keys.
create table if not exists public.course_progress (
  user_id uuid not null references auth.users (id) on delete cascade,
  course_slug text not null,
  talk_id text not null,
  done_at timestamptz not null default now(),
  primary key (user_id, course_slug, talk_id)
);

alter table public.course_progress enable row level security;

create policy "Users can view their own course progress"
  on public.course_progress for select
  using (auth.uid() = user_id);

create policy "Users can mark talks done for themselves"
  on public.course_progress for insert
  with check (auth.uid() = user_id);

create policy "Users can clear their own course progress"
  on public.course_progress for delete
  using (auth.uid() = user_id);

-- Course starts and completions, one row per viewer, course and kind, so
-- they can be counted:
--   select course_slug, kind, count(*) from course_events group by 1, 2;
create table if not exists public.course_events (
  user_id uuid not null references auth.users (id) on delete cascade,
  course_slug text not null,
  kind text not null check (kind in ('start', 'complete')),
  created_at timestamptz not null default now(),
  primary key (user_id, course_slug, kind)
);

alter table public.course_events enable row level security;

create policy "Users can view their own course events"
  on public.course_events for select
  using (auth.uid() = user_id);

create policy "Users can record their own course events"
  on public.course_events for insert
  with check (auth.uid() = user_id);
