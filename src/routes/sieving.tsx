import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";
import { ValidationScreen, ROW_FILTERS, type RowFilter } from "@/components/validation-screen";
import { useValidation } from "@/components/validation-store";
import { downloadBlob } from "@/lib/validation/excel";
import { validateSieving, reportSettings, SIEVING_SETTINGS } from "@/lib/sieving/engine";
import { buildSievingReport } from "@/lib/sieving/excel";
export const Route = createFileRoute("/sieving")({
  validateSearch: (search: Record<string, unknown>): { show?: RowFilter } => {
    const show = ROW_FILTERS.find((s) => s === search["show"]);
    return show && show !== "all" ? { show } : {};
  },
  head: () => ({
    meta: [
      { title: "Sieving validation — Field Data Validator" },
      {
        name: "description",
        content:
          "Check daily Sieving Tracking sheets offline, review accuracy and export detailed Excel reports.",
      },
      { property: "og:title", content: "Sieving validation — Field Data Validator" },
      {
        property: "og:description",
        content:
          "Validate sieving tracking sheets and review sample quality and geologist performance.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SievingPage,
});
function SievingPage() {
  const { show = "all" } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { sievingFiles: files, setSievingFiles: setFiles } = useValidation();
  const results = useMemo(() => validateSieving(files), [files]);
  return (
    <ValidationScreen
      files={files}
      setFiles={setFiles}
      settings={reportSettings}
      isDefault
      results={results}
      show={show}
      onShow={(next) => void navigate({ to: ".", search: next === "all" ? {} : { show: next } })}
      onDownload={async () =>
        downloadBlob(await buildSievingReport(results), "Sieving_Validation_Report.xlsx")
      }
      onCombined={async () =>
        downloadBlob(await buildSievingReport(results, true), "Combined_Sieving_Data.xlsx")
      }
      kind="sieving"
      emptyChecks={
        <>
          <li>
            File name follows{" "}
            <span className="font-mono">
              DDMMYYYY_Sieving Tracking Sheet_PR&lt;permit&gt;_&lt;INITIALS&gt;.xlsx
            </span>
            , and the data sheet is named “{SIEVING_SETTINGS.sheetName}”.
          </li>
          <li>Date, permit and geologist in the file name match the data inside the file.</li>
          <li>
            Column names are in row {SIEVING_SETTINGS.headerRow}, spelled and ordered as the{" "}
            {SIEVING_SETTINGS.columns.length} columns below. Supported header aliases are accepted.
          </li>
          <li>Sieving duration, XRF weight and sample weight are within the supplied limits.</li>
          <li>
            All rules of the supplied sieving script: required fields by sample type, code lists,
            formats, duplicate SampleIDs, sequence gaps, dates and sheet consistency.
          </li>
          <li>
            Workbook “Look Up” lists override the supplied technician, geologist and permit lists.
            QAQC insertion checks are off in the supplied defaults.
          </li>
        </>
      }
    />
  );
}
