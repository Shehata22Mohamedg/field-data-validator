# Field Data Validator

Validates daily Field Data Capture sheets (soil sampling) and reports, for every sheet, its permit,
geologist, date, accuracy, a bullet-point overview of the checks and a row-by-row list of issues.

- **Web app**: upload the daily `.xlsx` files on the Validate screen; customize every rule on the
  Settings screen and download `validation_settings.json`.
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
