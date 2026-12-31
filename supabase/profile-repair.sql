-- Optional FatBrackets profile repair. Run only if the app reports missing
-- profile columns, avatar bucket, or profile/storage permissions.
-- Existing profiles, images, favorites and submissions are not deleted.
begin;
alter table public.profiles
  add column if not exists display_name text,
  add column if not exists first_name text default '',
  add column if not exists last_name text default '',
  add column if not exists location text default '',
  add column if not exists bio text default '',
  add column if not exists avatar_url text default '',
  add column if not exists updated_at timestamptz not null default now();

alter table public.profiles enable row level security;
grant select on public.profiles to anon, authenticated;
grant insert, update on public.profiles to authenticated;

-- Preserve the existing public creator-profile design and owner-only writes.
drop policy if exists "public profiles are readable" on public.profiles;
create policy "public profiles are readable" on public.profiles
  for select to anon, authenticated using (true);
drop policy if exists "users create their profile" on public.profiles;
create policy "users create their profile" on public.profiles
  for insert to authenticated with check (auth.uid() = id);
drop policy if exists "users update their profile" on public.profiles;
create policy "users update their profile" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

insert into storage.buckets (id, name, public)
values ('profile-avatars', 'profile-avatars', true)
on conflict (id) do update set public = excluded.public;

drop policy if exists "profile avatars are public" on storage.objects;
create policy "profile avatars are public" on storage.objects
  for select to anon, authenticated using (bucket_id = 'profile-avatars');
drop policy if exists "users upload their profile avatar" on storage.objects;
create policy "users upload their profile avatar" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'profile-avatars' and auth.uid()::text = (storage.foldername(name))[1]
  );
drop policy if exists "users update their profile avatar" on storage.objects;
create policy "users update their profile avatar" on storage.objects
  for update to authenticated using (
    bucket_id = 'profile-avatars' and auth.uid()::text = (storage.foldername(name))[1]
  ) with check (
    bucket_id = 'profile-avatars' and auth.uid()::text = (storage.foldername(name))[1]
  );
commit;
notify pgrst, 'reload schema';
