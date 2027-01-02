/** Which build of the game this is. Both values are set by vite.config.ts and absent under Vitest. */
declare global {
  const __LOS_BUILD__: string | undefined;
  const __LOS_BUILD_DATE__: string | undefined;
}

/** The package version and the commit it was built from: `0.1.0+1a2b3c4`. */
export function buildName(): string {
  return typeof __LOS_BUILD__ === "string" ? __LOS_BUILD__ : import.meta.env.MODE;
}

/** The day of that commit: `2027-01-02`. */
export function buildDay(): string {
  return typeof __LOS_BUILD_DATE__ === "string" ? __LOS_BUILD_DATE__ : "";
}
