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

## Development

```
bun install
bun run dev
bun run test
```

The rules live twice and must stay identical: `src/lib/validation/engine.ts` and
`scripts/field_data_validation.py`.
