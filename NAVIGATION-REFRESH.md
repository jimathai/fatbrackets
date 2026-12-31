# FatBrackets — Navigation and card refresh

Install after the Competition Manager v1 and enhanced OCR patches.

1. Run the complete `supabase/competition-navigation.sql` in Supabase SQL Editor. This small, repeatable migration adds a per-user participation flag to the existing competition_list RPC and reloads the schema cache. It does not modify your saved brackets, votes, picks, or results.
2. Copy all files from the ZIP into your existing React/Vite project root, preserving folders.
3. Run `npm run dev` (no new npm packages). Before deploying, run `npm run build`.

Changes:
- Explore is the home screen unless a bracket/competition share link was used. It shows actual public live, registration and completed competitions plus recently updated public brackets. No invented popularity or featured data.
- Header: Explore, My Brackets, Competitions, Create menu, Account menu. Account contains Profile, Favorites, Admin settings and Sign out; sign-out is available on mobile.
- My Brackets is a compact collection. Gallery cards include a readable, two-sided opening-field sample from saved seed positions, actual names and available thumbnails. Only four sample entries per card are fetched lazily. The existing image-preview exclusion RPC is checked before loading images; if that check fails images are omitted. Clicking the artwork opens the real bracket. Your bracket's full designer settings are not changed by the preview.
- Bracket builder/settings no longer offer play modes. Existing historical voting flags remain untouched on update; new/remixed brackets use the default manual template. Casual fill-out and owner selections remain available.
- Manage Bracket: Settings, Entries, Styler; Import/Merge is a dialog launched within Entries. Launch Competition is beside Open Bracket, disabled until saved. The same action is available on My Brackets cards.
- Competition hub: Discover, My Entries (submitted predictions or votes), I'm Hosting and Completed. My Entries uses the new migration; unlisted and draft contests remain subject to existing server-side access.
- Competition detail: Overview, Bracket, Leaderboard, Manage (host only). The Bracket tab can use the original interactive pan/zoom canvas or round cards. Predictions and votes are handled by the existing competition RPCs. Vote highlights do not advance entries until official results are finalized. Competition canvas uses the standard theme for now; round cards remain useful for vote counts and resolution methods. Discussion, scheduling, custom scoring, featured/trending analytics and automated notifications are deferred.

Validation: production build passed (existing large bundle warning); disposable PostgreSQL-compatible PGlite migration tests passed twice including user-specific participation and the original competition tests; mocked Chromium desktop/mobile flow passed for gallery image exclusions, importer overlay, hosting, interactive-canvas prediction and voting, leaderboard and My Entries. Original OCR sample passed 8/8. No production database or live deployment was modified.
