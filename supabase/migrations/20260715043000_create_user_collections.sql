create table if not exists public.user_collections (
  user_id text primary key,
  collection jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_collections enable row level security;

comment on table public.user_collections is
  'PocketDex collections keyed by Clerk user ID. Access is restricted to the collection Edge Function using the service role.';
