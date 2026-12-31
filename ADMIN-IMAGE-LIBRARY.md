# FatBrackets Admin Image Library

## Install

1. Back up your local FatBrackets folder and database.
2. Extract this patch into the existing FatBrackets project root, preserving paths.
3. In Supabase SQL Editor, run `supabase/admin-image-library.sql` in full. It assumes
   the existing image library and contestant storage migrations have been applied.
4. In SQL Editor, grant your existing FatBrackets user access. Replace the example
   email with the email you actually sign in with:

   ```sql
   insert into public.image_library_admins (user_id)
   select id from auth.users where lower(email) = lower('YOUR_FATBRACKETS_EMAIL')
   on conflict do nothing;

   select u.email, a.user_id
   from public.image_library_admins a
   join auth.users u on u.id = a.user_id;
   ```

   The second statement should show your account. The regular Admin button is not
   itself an administrator role. No accounts are granted access automatically.
   To revoke access, delete the account's row from image_library_admins using SQL Editor.
5. Run `npm run build`, then `npm run dev`. Sign in again or refresh.
6. Go to **Admin → Image Library**.

## Behavior

- Inventory: registered reusable uploads in image_assets, including those with
  no current entry references. Remote URL-only images, old unregistered Storage
  objects, and profile avatars are outside this inventory.
- Usage counts represent current entry references across public and private
  brackets, matching registered ID or exact public URL. Private/otherwise restricted
  bracket names are listed to authorized admins; links respect normal bracket access.
- Select all selects the filtered rows. Selection survives changing filters, and
  the toolbar displays selection outside the filter before confirming deletion.
- Preview visibility is an administrator-controlled, per-asset global setting
  persisted in Supabase. It affects subsequent generated Bracket and Spotlight
  share images, including downloaded/copied images from those previews. It does
  not remove photos from interactive brackets or the image reuse picker.
  Existing downloads, already-generated previews, and third-party caches cannot
  be recalled. The server's existing link-card SVG has no entry photographs.
- Deletion first records a pending operation, hides the asset and detaches
  contestant references, then calls Supabase Storage to remove the physical file.
  A final RPC verifies the object record is absent before removing its metadata.
  Entries, seeds, bracket results and picks are not deleted. If a storage
  operation fails, select the pending image and retry. Stale editors cannot
  reattach deleted URLs; a legitimate new upload can register the URL again.
- This migration restricts ordinary uploaders from changing registered image
  metadata or deleting registered files directly. Unregistered owned files
  can still be removed through Storage. The normal upload and reuse flows are
  unchanged. No service role key is included or required.

## Test checklist

- Sign in as the authorized admin and a second ordinary account; verify the library
  is accessible only to the admin.
- Upload/crop an entry image, save a new and existing contestant, and reopen
  the bracket. Confirm the image appears in the reusable library.
- Reuse an image in a second bracket. Verify current usage counts and links.
- Toggle hide, reload, and open both share layouts; the photo should be absent
  in the preview but still visible in interactive brackets. Toggle it back.
- Search, filter unused, select a few rows and cancel; nothing should be changed.
- Delete a disposable image used in multiple test brackets. Confirm the image
  disappears from storage/library and the entries and winners remain.
- Do not test deletion on important images until you are comfortable with the flow.

## Validation performed

- Merged the share-visual-polish source with the contestant-save-split patch
  (which includes the mandatory cropper upload callback).
- Applied the known Vercel TypeScript build script fix.
- Production build passed with TypeScript and Vite on Node 24.
- Local PostgreSQL-compatible migration tests passed using minimal mocked
  Supabase auth/storage schemas with real roles and row-level security.
  Covered repeat migration execution, normal upload registration, admin checks,
  ID/URL usage counts, private-link restrictions, anonymous preview filtering,
  rejecting non-admin deletion, detaching references without deleting contestants,
  rejecting finalization before the object record is absent, pending retry,
  stale URL rejection and legitimate re-registration.
- No live Supabase or Vercel changes were performed. Real Supabase Storage API
  and interactive browser behavior still need the smoke test above.
