# Import a bracket from an image

## Install
Extract the archive into your existing project, then stop/restart the local development server:
```
npm install
npm run dev
```
No new Supabase migration, API key, service, or database setting is required. The existing image-library migration remains required for the existing Admin Image Library.

## Test
1. Sign in and select **Import bracket image** on My Brackets, or choose that method from the builder after Create Bracket.
2. Drop a screenshot into the import area, paste an image from the clipboard, or choose a file. The OCR worker and English recognition data are served by the app on demand. The source image is processed solely in the browser and is not uploaded.
3. Inspect the highlighted opening-round text and the review list. Select a different layout if necessary; click image text to add/remove it; reorder, edit, and add entries as necessary. Choose a supported bracket size (4, 8, 16, 32 or 64).
4. Select **Create bracket from image** to populate the builder. The suggested title is used only if the builder is unnamed. The visual order is mapped to FatBrackets' internal seeding so consecutive entries stay paired.
5. Review the builder, fill any missing slots, and select **Open bracket** or **Save changes**.

## Scope
This is English-language, browser-based OCR and geometric column inference, not a general-purpose vision model. Clear single-elimination bracket screenshots work best. Dense screenshots, stylized or very small text, extra scores, wrapped labels and unusual layouts can need correction; OCR is not guaranteed to identify every name. The importer recreates the opening round, not historical winners, scores, advanced-round selections, specific seed numbers in unconventional schemes, or separate entry photos. Current bracket size limits apply.

Validation: TypeScript and Vite build completed with test-only environment values; real Chromium OCR of an original synthetic 8-entry mirrored bracket detected all eight names and the title. The production-preview and Vite dev flows were tested with a mock signed-in account; production data was not accessed. No files were deployed.
