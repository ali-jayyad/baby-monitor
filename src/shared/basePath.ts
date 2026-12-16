export function normalizeBasePath(rawBase?: string | null): string {
  const trimmed = (rawBase || '/').trim();
  if (!trimmed || trimmed === '/') return '/';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export function getAppBasePath(): string {
  try {
    const env = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
    return normalizeBasePath(env?.BASE_URL);
  } catch {
    return '/';
  }
}

export function withAppBase(relPath: string): string {
  const base = getAppBasePath();
  const cleanRel = relPath.replace(/^\/+/, '');
  if (!cleanRel) return base;
  return `${base}${cleanRel}`;
}

export function isAppRootPath(pathname: string): boolean {
  const base = getAppBasePath();
  return (
    pathname === '/' ||
    pathname === '/index.html' ||
    pathname === base ||
    pathname === `${base}index.html` ||
    (base !== '/' && pathname === base.slice(0, -1))
  );
}
