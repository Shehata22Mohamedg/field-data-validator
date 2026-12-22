# Field Data Validator

Validates daily Field Data Capture sheets (soil sampling) and reports, for every sheet, its permit,
geologist, date, accuracy, a bullet-point overview of the checks and a row-by-row list of issues.

- **Web app**: upload the daily `.xlsx` files on the Validate screen; customize every rule on the
  Settings screen and download `validation_settings.json`.
- **Data entry**: the Data entry screen is a log sheet for the field: shared sheet header, one row per
  sample (table, or one sample at a time on a phone), live checks, voice notes turned into text on the
  device, import of an existing capture sheet and export of the standard `.xlsx`. The published app
  works offline; the unfinished sheet stays on the device.
- **Desktop script**: `python scripts/field_data_validation.py [folder] [settings file]` combines the
  daily files and writes `Field_Data_Validation_Report.xlsx`. It reads the same
  `validation_settings.json` when the file sits in that folder.

## Permit borders

Settings → Permit borders contains the 14 supplied permit polygons in WGS84 / UTM 29N.
Both planned and actual positions are checked independently against the row's permit, including
concave borders. A point on the border is accepted; the default allowance outside it is 0 metres.
Outside positions are errors in the row report and contribute to data accuracy. A missing polygon
or a different Datum_Zone gives a warning rather than an incorrect inside/outside result.

Edit corners and tolerance, or replace the polygons with a CSV containing `permit`, `corner`,
`easting_m`, and `northing_m` (additional columns are ignored). Corners follow their numbered order,
not a bounding box. Download settings to keep changes and use them with the desktop script.
Run its regression checks with `python -m unittest scripts.test_traverse_ranges` after installing
the desktop script's dependencies.

## Development

```
bun install
bun run dev
bun run test
```

The rules live twice and must stay identical: `src/lib/validation/engine.ts` and
`scripts/field_data_validation.py`.

## Publish on GitHub Pages

The workflow `.github/workflows/github-pages.yml` builds the actual app, renders all public screens
as static HTML, gathers them with the service worker in `_site`, and uploads **only `_site`**. It replaces the Jekyll workflow that published the README. The repository
path is detected automatically using GitHub Pages metadata; no keys or paid AI service are required
for the app's on-device voice notes.

1. Make sure these changes are present on your GitHub repository's default branch.
2. Open the repository **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**. Do not select a branch
   or add the suggested Jekyll workflow.
4. Open **Actions → Deploy app to GitHub Pages → Run workflow**. Choose the default branch,
   then press **Run workflow**. Future pushes to the default branch run it automatically.
5. Wait for both **build** and **deploy** to turn green. Open the website link shown by the
   deploy job or **Settings → Pages → Visit site**.
6. Test **Validate**, **Data entry**, **Sieving validation** and **Settings**, and refresh each page. In Data entry,
   import a workbook, edit a cell and export it again.
7. For field use, open the site online on the actual device first. Open Data entry and prepare
   voice notes (Most accurate downloads about 250 MB), then test again with airplane mode on.
   Browser data and downloaded voice models belong to this site's address; they are not copied
   from another host.

GitHub Pages is available for public repositories on GitHub Free; private-repository Pages
requires an eligible GitHub plan. Pages sites are generally public even with a private repository.
Keep private spreadsheets out of the repository: the workflow uploads app files, not your source
README, Python script or local Excel data.

If a run fails, open its red step under Actions for the reason. A Pages setup error usually means
step 3 has not been completed. A dependency-install error or failed test must be fixed before the
website can deploy. If the old README still appears after a successful deployment, verify the
Source is GitHub Actions and reload the site without its old cached copy.

For a local static-build check at a sample repository prefix:

```sh
GITHUB_PAGES=true VITE_APP_BASE_PATH=/field-data/ bun run build
```

The output must contain `index.html`, `entry/index.html`, `sieving/index.html`, and `settings/index.html` under
`.output/public` or `dist/client`, and `sw.js` under `dist/client`. The workflow copies whichever
folder holds the pages, plus the service worker, into the Pages artifact. Normal development and other hosting retain the existing server-rendered setup.

## Settings file and password

All settings live in one file, `public/validation_settings.json`, published with the site. Every
device reads it when the app opens and keeps a copy for offline use; the Python scripts read the
same file. There is no database and no sign-in.

Everyone can read the settings. To change them, open Settings and enter the settings password. There is
one password for everyone and the app has no way to change it: it is written into the
file by `scripts/set_settings_password.py` (run it with the password in the `SETTINGS_PASSWORD`
environment variable), never by the app. Changes apply in that browser tab only until they are published:

1. Change the settings, then choose **Download settings file**.
2. On GitHub open the `public` folder, choose **Add file → Upload files**, drop the downloaded
   `validation_settings.json` and commit. The site republishes itself in a minute or two.

The password is kept inside the file as a scrambled check value. It stops accidental and casual
edits in the app; anyone allowed to commit to the repository can still change the file directly.

## Sieving validation

Upload daily tracking workbooks under Sieving validation. The rules mirror the supplied
`scripts/sieving-validation.py`, including the sheet name, row 6 headers and aliases, mandatory
fields, permit and personnel lists, duration and weight ranges, real Excel dates, sample ID
sequence gaps, duplicates within and across files, and file/data consistency. A workbook's
Look Up lists override supplied lists. QAQC insertion checks are disabled in the supplied defaults.

Export the report for Summary, By geologist, Row by row, Issues and Duplicates tabs, or export
combined data. Scores pool cells and setup checks, using the same 20/80 weights and 25% warning
cost as the desktop script. Both validators share the same upload area, totals, accuracy bars, summary tables and row filters.
Uploaded workbooks stay in the open app when switching tabs; export before refreshing or closing. The desktop script retains the user's original Windows folder/output paths;
adjust those paths before running it on another computer.

Sieving has its own settings under **Settings → Sieving tracking**: file name title, sheet names, header
row, columns and accepted spellings, dropdown lists, required fields by sample type, limits, QAQC
positions, accuracy weights and each check's mode. They are saved in the same `validation_settings.json`
under `sieving`; `python scripts/sieving-validation.py [folder]` reads that file from the folder or from
beside the script. The standard file name is `DDMMYYYY_Sieving_Tracking_Sheet_PR<permit>_<INITIALS>.xlsx`.
