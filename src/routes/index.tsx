import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { ValidationScreen, ROW_FILTERS, type RowFilter } from "@/components/validation-screen";
import { useValidation } from "@/components/validation-store";
import { fileNameExample, validateFiles } from "@/lib/validation/engine";
import { buildReport, downloadBlob } from "@/lib/validation/excel";
const SHOW = ROW_FILTERS;
type Show = RowFilter;
export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>): { show?: Show } => {
    const show = SHOW.find((s) => s === search["show"]);
    return show && show !== "all" ? { show } : {};
  },
  head: () => ({
    meta: [
      { title: "Field Data Validator — check daily capture sheets" },
      {
        name: "description",
        content:
          "Upload daily Field Data Capture sheets and get a per-sheet summary, accuracy and row-by-row validation.",
      },
      { property: "og:title", content: "Field Data Validator — check daily capture sheets" },
      {
        property: "og:description",
        content:
          "Upload daily Field Data Capture sheets and get a per-sheet summary, accuracy and row-by-row validation.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

function Index() {
  const { show = "all" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { files, setFiles, settings, isDefault } = useValidation();
  const results = useMemo(() => validateFiles(files, settings), [files, settings]);
  return (
    <ValidationScreen
      files={files}
      setFiles={setFiles}
      settings={settings}
      isDefault={isDefault}
      results={results}
      show={show}
      onShow={(next) => void navigate({ to: ".", search: next === "all" ? {} : { show: next } })}
      onDownload={async () =>
        downloadBlob(await buildReport(results, settings), "Field_Data_Validation_Report.xlsx")
      }
      kind="field"
      emptyChecks={
        <>
          <li>
            File name follows <span className="font-mono">{fileNameExample(settings)}</span>, and
            the data sheet is named “{settings.sheetName}”.
          </li>
          <li>Date, permit and geologist in the file name match the data inside the file.</li>
          <li>
            Column names are in row {settings.headerRow}, spelled and ordered exactly as the{" "}
            {settings.columns.length} columns below.
          </li>
          <li>Every sample is less than {settings.limits.maxDistance} m from its planned point.</li>
          <li>
            All rules of the validation guide: required and blank fields by sample type, code lists,
            formats, duplicates, sequence order, field duplicates against their parent and QAQC
            positions.
          </li>
        </>
      }
    />
  );
}
