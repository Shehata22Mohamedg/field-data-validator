<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- The validation rules exist twice: `src/lib/validation/engine.ts` (web app) and `scripts/field_data_validation.py` (the user's desktop script). Change both in the same edit and keep their issue messages identical, because the user compares the two reports.
- `src/lib/validation/engine.ts` stays pure (no Excel or browser APIs); Excel reading and report writing live in `src/lib/validation/excel.ts`, so the rules can be unit-tested in `src/test/validation.test.ts`.
- Every limit, list, column and rule mode is a field of `Settings`; never hard-code one in the engines. Defaults live in `src/lib/validation/default-settings.json` and are embedded verbatim as `DEFAULT_SETTINGS` in the Python script, which also loads the `validation_settings.json` the app exports, so a new setting needs both engines, the defaults and `normalizeSettings`/`load_settings`.
- Uploaded files stay in app state in `src/components/validation-store.tsx`; settings come from the single published `public/validation_settings.json` (field settings at top level, `sieving` and the password `lock` beside them), fetched at start with a device cache of the published copy only — why: the user wants no database, one file on GitHub that every device and the Python scripts read.
- Data entry (`src/lib/entry/sheet.ts`, pure) turns the sheet into the validator's `FileInput`; the entry screen checks rows only through `validateFiles` and the export writes those same rows — why: entry, export and validation can never disagree. Excel writing lives in `src/lib/entry/excel.ts`.
- The entry sheet is app state in `validation-store.tsx` with a device-only draft in localStorage; it is never stored on a server — why: the user works offline and moves data only by Excel import and export.
- Voice notes run on the device in `src/lib/entry/whisper.worker.ts` (transformers.js, model and runtime cached by the library after one download); `vite.config.ts` drops the bundled ONNX runtime wasm — why: it must work offline, and that file exceeds the 25 MB hosting limit.
- Offline support is vite-plugin-pwa (generateSW) registered only by `src/lib/register-sw.ts`; add every new page route to its `OFFLINE_PAGES` — why: pages open offline only if they were stored, and previews must never register the worker.

- Voice transcription uses Whisper model.generate with decoder_input_ids for the geology prompt, not pipeline prompt_ids (unsupported here); only one model is kept in worker memory — why: geology spelling must improve without exceeding phone memory.
- GitHub Pages builds use `GITHUB_PAGES=true` to prerender all public screens and upload only `dist/client`; use `appPath`/Vite BASE_URL for app-owned file URLs and the same router basepath — why: Pages has no server and project sites live under a repository prefix.

- Sieving rules live in the pure `src/lib/sieving/engine.ts`, mirrored from `scripts/sieving-validation.py`; Excel delivery is separate — why: browser and desktop messages and scores must agree.
- Sieving settings are a separate `SievingSettings` (defaults in `src/lib/sieving/default-settings.json`, mirrored as `DEFAULT_SETTINGS` in `scripts/sieving-validation.py`), held in `validation-store.tsx` and saved under the `sieving` key of the same settings file; a new sieving setting needs both engines, the defaults and `normalizeSievingSettings`/`load_settings` — why: one file configures both validators without touching the field script's embedded defaults.
- Settings are read-only until the password matching the file's `lock` (salted SHA-256, `src/lib/settings-lock.ts`) is entered; the app never creates or replaces a lock, only `scripts/set_settings_password.py` writes it into `public/validation_settings.json`; edits stay in tab state and are shared by downloading the file and replacing it in the repository; never add sign-in, email or a database for settings — why: the user rejected both and the site is static.
- A change to either `default-settings.json` must also be made in `public/validation_settings.json` — why: the published file overrides the embedded defaults.
