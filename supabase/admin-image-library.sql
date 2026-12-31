-- Run after image-library-and-bracket-designer.sql and contestant-images-storage.sql.
-- No administrator is granted automatically. See ADMIN-IMAGE-LIBRARY.md.
begin;

create table if not exists public.image_library_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.image_library_admins enable row level security;
revoke all on public.image_library_admins from public, anon, authenticated;

alter table public.image_assets
  add column if not exists hide_from_previews boolean not null default false,
  add column if not exists deletion_pending boolean not null default false;

-- Keep a URL tombstone after physical deletion to prevent stale open editors
-- from bringing back a deleted URL. Re-uploading legitimately registers it again.
create table if not exists public.deleted_image_urls (
  public_url text primary key
);
alter table public.deleted_image_urls enable row level security;
revoke all on public.deleted_image_urls from public, anon, authenticated;
create index if not exists contestants_image_url_idx on public.contestants(image_url)
  where image_url is not null;
create index if not exists image_assets_public_url_idx on public.image_assets(public_url);

create or replace function public.is_image_library_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.image_library_admins where user_id = auth.uid());
$$;
revoke all on function public.is_image_library_admin() from public, anon, authenticated;
grant execute on function public.is_image_library_admin() to authenticated;

-- Normal uploaders keep insert/read access; only the moderation RPCs may
-- change visibility/deletion flags or retarget image metadata.
revoke update, delete on public.image_assets from public, anon, authenticated;
drop policy if exists "owners update image assets" on public.image_assets;
drop policy if exists "owners delete unused image assets" on public.image_assets;
drop policy if exists "users create image assets" on public.image_assets;
create policy "users create image assets" on public.image_assets for insert to authenticated
with check (
  auth.uid() = owner_id and not deletion_pending and not hide_from_previews
  and storage_path = owner_id::text || '/library/' || content_hash || '.webp'
  and content_hash ~ '^[a-f0-9]{64}$'
  and right(public_url, length('/storage/v1/object/public/contestant-images/' || storage_path))
      = '/storage/v1/object/public/contestant-images/' || storage_path
);
drop policy if exists "image assets are readable" on public.image_assets;
create policy "image assets are readable" on public.image_assets for select
using (not deletion_pending);

-- Storage authorization is narrow: only an admin may remove a registered
-- object, and only after the database has detached it and marked it pending.
create or replace function public.image_library_storage_can_delete(object_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select case when exists (
    select 1 from public.image_assets a where a.storage_path = object_name
  ) then public.is_image_library_admin() and exists (
    select 1 from public.image_assets a where a.storage_path = object_name
      and a.deletion_pending
      and split_part(a.storage_path, '/', 1) = a.owner_id::text
  ) else split_part(object_name, '/', 1) = auth.uid()::text end;
$$;
revoke all on function public.image_library_storage_can_delete(text) from public, anon, authenticated;
grant execute on function public.image_library_storage_can_delete(text) to authenticated;
drop policy if exists "users delete their contestant images" on storage.objects;
drop policy if exists "image library controlled deletion" on storage.objects;
create policy "image library controlled deletion" on storage.objects for delete to authenticated
using (bucket_id = 'contestant-images' and public.image_library_storage_can_delete(name));

-- Registered objects are immutable: clients may still upload new files.
drop policy if exists "users update their contestant images" on storage.objects;

-- Lock matching assets during entry saves to serialize against moderation.
create or replace function public.guard_contestant_image_reference()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare a record; matched_url boolean := false;
begin
  if new.image_asset_id is null and nullif(new.image_url, '') is null then return new; end if;
  for a in select id, public_url, deletion_pending from public.image_assets
    where id = new.image_asset_id or public_url = new.image_url order by id for share
  loop
    if a.deletion_pending then raise exception 'This image was removed from the library. Choose another image.'; end if;
    if a.public_url = new.image_url then matched_url := true; end if;
  end loop;
  if not matched_url and exists (
    select 1 from public.deleted_image_urls d where d.public_url = new.image_url
  ) then raise exception 'This image was removed from the library. Choose another image.'; end if;
  return new;
end;
$$;
revoke all on function public.guard_contestant_image_reference() from public, anon, authenticated;
drop trigger if exists guard_contestant_image_reference on public.contestants;
create trigger guard_contestant_image_reference before insert or update of image_asset_id, image_url
on public.contestants for each row execute function public.guard_contestant_image_reference();

-- Current counts, not the historical reuse counter on image_assets.
create or replace function public.admin_list_image_assets()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare result jsonb;
begin
  if not public.is_image_library_admin() then raise exception 'Image Library administrator required' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]'::jsonb)
  into result
  from (
    select a.id, a.label, a.public_url, a.created_at, a.hide_from_previews, a.deletion_pending,
      (select count(*) from public.contestants c where c.image_asset_id = a.id or c.image_url = a.public_url) as usage_count,
      coalesce((select jsonb_agg(to_jsonb(b) order by b.name, b.id) from (
        select distinct t.id, t.name, t.visibility,
          (t.owner_id = auth.uid() or (t.visibility = 'public' and t.status in ('published','completed'))) as can_open
        from public.contestants c join public.tournaments t on t.id = c.tournament_id
        where c.image_asset_id = a.id or c.image_url = a.public_url
      ) b), '[]'::jsonb) as brackets
    from public.image_assets a
  ) x;
  return result;
end;
$$;

create or replace function public.admin_set_image_preview(p_id uuid, p_hidden boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_image_library_admin() then raise exception 'Image Library administrator required' using errcode = '42501'; end if;
  update public.image_assets set hide_from_previews = p_hidden, updated_at = now()
  where id = p_id and not deletion_pending;
  if not found then raise exception 'Image no longer available'; end if;
end;
$$;

-- Public share rendering needs only the blocked IDs/URLs, never private usage.
create or replace function public.social_preview_blocked_images(p_ids uuid[], p_urls text[])
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) from (
    select id::text as id, public_url from public.image_assets
    where (hide_from_previews or deletion_pending) and (id = any(p_ids) or public_url = any(p_urls))
    union
    select null::text, d.public_url from public.deleted_image_urls d
    where d.public_url = any(p_urls) and not exists (
      select 1 from public.image_assets a where a.public_url = d.public_url and not a.deletion_pending
    )
    union
    select requested::text, null::text from unnest(p_ids) requested
    where not exists (select 1 from public.image_assets a where a.id = requested)
  ) b;
$$;

-- Phase one: lock, validate, mark pending, remove references without deleting
-- contestants, brackets, matches or picks. Retrying pending assets is safe.
create or replace function public.admin_prepare_image_deletion(p_ids uuid[])
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare a record; result jsonb := '[]'::jsonb;
begin
  if not public.is_image_library_admin() then raise exception 'Image Library administrator required' using errcode = '42501'; end if;
  if coalesce(cardinality(p_ids), 0) not between 1 and 100 then raise exception 'Select 1–100 images at a time'; end if;
  for a in select * from public.image_assets where id = any(p_ids) order by id for update
  loop
    if a.storage_path <> a.owner_id::text || '/library/' || a.content_hash || '.webp'
       or a.content_hash !~ '^[a-f0-9]{64}$'
       or right(a.public_url, length('/storage/v1/object/public/contestant-images/' || a.storage_path))
         <> '/storage/v1/object/public/contestant-images/' || a.storage_path
    then raise exception 'Invalid registered image path; review this asset manually'; end if;
    update public.image_assets set deletion_pending = true, hide_from_previews = true, updated_at = now() where id = a.id;
    insert into public.deleted_image_urls(public_url) values (a.public_url) on conflict do nothing;
    update public.contestants set image_asset_id = null, image_url = null, updated_at = now()
      where image_asset_id = a.id or image_url = a.public_url;
    result := result || jsonb_build_array(jsonb_build_object('id', a.id, 'storage_path', a.storage_path));
  end loop;
  return result;
end;
$$;

-- Phase two: only finalize when Storage confirms there is no object record.
create or replace function public.admin_finish_image_deletion(p_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare path text;
begin
  if not public.is_image_library_admin() then raise exception 'Image Library administrator required' using errcode = '42501'; end if;
  select storage_path into path from public.image_assets where id = p_id and deletion_pending for update;
  if not found then
    if exists (select 1 from public.image_assets where id = p_id) then raise exception 'Image is not pending deletion'; end if;
    return;
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'contestant-images' and name = path)
    then raise exception 'Storage object still exists; retry deletion'; end if;
  delete from public.image_assets where id = p_id;
end;
$$;

revoke all on function public.admin_list_image_assets() from public, anon, authenticated;
revoke all on function public.admin_set_image_preview(uuid, boolean) from public, anon, authenticated;
revoke all on function public.admin_prepare_image_deletion(uuid[]) from public, anon, authenticated;
revoke all on function public.admin_finish_image_deletion(uuid) from public, anon, authenticated;
revoke all on function public.social_preview_blocked_images(uuid[], text[]) from public, anon, authenticated;
grant execute on function public.admin_list_image_assets(), public.admin_set_image_preview(uuid, boolean),
  public.admin_prepare_image_deletion(uuid[]), public.admin_finish_image_deletion(uuid) to authenticated;
grant execute on function public.social_preview_blocked_images(uuid[], text[]) to anon, authenticated;

commit;
