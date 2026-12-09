// Global mutation counter. Every structural or attribute change bumps it, so
// derived indexes know when they are stale. Scraping workloads are read-only,
// which makes this effectively free in the common case.
let version = 0;

export function touch(): void {
  version++;
}

export function currentVersion(): number {
  return version;
}
