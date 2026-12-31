# FatBrackets — profile repair and preview refresh

Extract this changed-files ZIP over your FatBrackets project root, keeping the
folder structure. Restart the Vite development server if it is already running.

## What changed
- Profile activity stats are normal grid cards, not fixed-position drawers.
- A visible Save profile button and clear success/error/unsaved messages live
  immediately underneath the profile fields.
- Cropped photos save automatically to the signed-in user's profile. They do
  not overwrite unsaved name, location or bio edits. The other fields are saved
  when you click Save profile.
- Image hashing now works on HTTP LAN addresses as well as HTTPS/localhost.
  Images still use the existing 640px WebP crop/optimization and SHA-256 IDs.
- Native Ctrl+V image paste is supported. Direct clipboard reading and screen
  capture still require a browser-supported secure context.
- Profile activity cards use the same live preview as My Brackets and Explore,
  including the image-library hide-from-preview filtering.
- Failed profile and crop saves display actual errors rather than silently
  dismissing the editor.

## Optional Supabase repair
No database migration is required if your existing profile schema and avatar
bucket are set up. If you see a missing column, missing bucket or profile/storage
permission error, run supabase/profile-repair.sql in Supabase SQL Editor, then
reload the site. It adds only missing columns and restores the existing
owner-only write and public creator-profile/avatar read policies. It does not
delete user records, storage objects, submissions, or brackets.

## Test
1. Open Account > Profile; verify that stats are not covering the page.
2. Enter your name and bio, then upload and crop a photo. Confirm the photo is
   saved and the text remains in the form.
3. Click Save profile, then refresh. Confirm the text and photo persist.
4. Check preview cards and test on mobile.
5. Build with npm run build and deploy normally once satisfied.

Validation: TypeScript/Vite production build passed; browser tests with a mocked
Supabase backend passed desktop and mobile layout, insecure HTTP upload/crop
with content-hash verification, save/load, failed upload/save retry, text-draft
preservation, native paste event and preview loading. The optional SQL was
tested twice in a local PostgreSQL-compatible fixture with owner-only writes.
Live Supabase storage and production data were not accessed.
