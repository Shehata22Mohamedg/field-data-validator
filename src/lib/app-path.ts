/** Resolve app-owned URLs inside a repository subdirectory or at the domain root. */
export function appPath(path: string, base = import.meta.env.BASE_URL): string {
  return `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}