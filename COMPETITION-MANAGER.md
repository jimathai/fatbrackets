# FatBrackets Competition Manager v1

## Install
1. Back up your project and database. Ensure the existing Admin Image Library migration has already been applied.
2. Run `supabase/competition-manager.sql` in Supabase SQL Editor (entire file). It is transactional and can be rerun.
3. Copy the files in the ZIP into the existing FatBrackets root, preserving directories. There are no new npm packages.
4. Run `npm run build` and `npm run dev`. Deploy when ready using your existing Vercel process.

## Try it
1. Sign in, create and save a complete bracket (4, 8, 16, 32 or 64 entries).
2. Select **Competitions → Create competition** or **Manage Bracket → Settings → Host a competition**.
3. Choose your source, format and visibility. A draft copies the saved names, seed positions, descriptions and image references.
4. Open predictions. Copy the competition link and open it with a second signed-in account (or a separate browser profile).
5. As the second account, choose all winners and submit. Picks can be changed until the host starts the competition.
6. As host, press **Lock & start competition**. Predictions become immutable.
7. In Community or Hybrid mode, vote on the current round with both accounts. A user can revise a vote before that round closes; each account has one vote per matchup. In Prediction mode, the host instead selects actual winners.
8. Finalize the round; refresh as the participant. Results are permanent, and the next round opens automatically. Continue until a champion is crowned. Check the leaderboard, which scores predictions 1/2/4/8/etc. per correct pick.

## Rules
- Prediction: host records winners, and the host cannot enter the prediction pool of a competition they decide.
- Community vote: majority wins; exactly tied and zero-vote matchups use a fair 50/50 draw.
- Hybrid: each entry's chance equals its share of votes. Ties/no votes use a 50/50 draw. A 100/0 vote guarantees the 100% entry.
- Scoring compares the predicted winner to the actual winner for that same matchup, with double points per round. Ties share the rank.
- Public competitions appear on the Competitions page; unlisted competitions are accessible to anyone with their link, not invite-only or private. The default is unlisted. Drafts are host-only; opening predictions exposes the copied field. For a private source bracket, take care when opening the competition.
- Original bracket edits, selections, or deletion do not change competition matchups. Images are referenced rather than duplicating storage; Admin Image Library counts snapshot usage and removes deleted images from snapshots without affecting results. Existing image suggestion and social-preview preferences are preserved.
- The host controls phase transitions. This first release does not include timers, automated notifications, invite-only access, prize payments, live push updates or automatic real-world score feeds. Refresh retrieves the current state. Competition cards are organized by round, using the original seeding order; the normal pan-and-zoom canvas is unchanged.

## Validation
- Production TypeScript and Vite build passed with placeholder Supabase environment values (existing large bundle warning).
- PostgreSQL-compatible PGlite tests passed on a disposable database: repeat migration, snapshot layout, owner-only creation/control, draft visibility, unlisted discovery, complete/legal picks, locked predictions, one vote per account, invalid votes, scores, permanent results, weighted draw and majority, source deletion, image-deletion cleanup.
- Chromium end-to-end UI test with mocked Supabase responses passed: create a draft, open entry phase, second-account mobile deep link, submit picks, start, vote, finalize, leaderboard and 390px viewport width.
- No live database or production deployment was changed or tested.
