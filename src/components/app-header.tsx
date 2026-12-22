import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

const tab =
  "rounded-t-md px-3 py-2 sm:px-4 text-sm font-medium opacity-75 hover:opacity-100 data-[status=active]:bg-background data-[status=active]:text-foreground data-[status=active]:opacity-100";

export function AppHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="bg-primary text-primary-foreground">
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-end justify-between gap-4 px-4 pt-6 pb-4 sm:px-6">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.2em] opacity-70">
            Soil sampling · data entry QC
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Field Data Validator</h1>
        </div>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
      <nav aria-label="Main" className="mx-auto flex max-w-[1500px] flex-wrap gap-1 px-4 sm:px-6">
        <Link to="/" activeOptions={{ exact: true, includeSearch: false }} className={tab}>
          Field validation
        </Link>
        <Link to="/entry" activeOptions={{ includeSearch: false }} className={tab}>
          Data entry
        </Link>
        <Link to="/sieving" activeOptions={{ includeSearch: false }} className={tab}>
          Sieving validation
        </Link>
        <Link to="/settings" activeOptions={{ includeSearch: false }} className={tab}>
          Settings
        </Link>
      </nav>
    </header>
  );
}
