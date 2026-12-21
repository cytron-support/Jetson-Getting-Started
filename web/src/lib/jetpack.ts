/** Readable release name from the first line of /etc/nv_tegra_release. */

/** L4T (Jetson Linux) release to the JetPack that ships it. Only releases that are certain. */
const JETPACK: Record<string, string> = {
  "36.3.0": "6.0",
  "36.4.0": "6.1",
  "36.4.3": "6.2",
  "36.4.4": "6.2.1",
};

/** "# R36 (release), REVISION: 4.3, ..." becomes "36.4.3", or null when it is not a release line. */
export function l4tVersion(raw: string | null | undefined): string | null {
  const major = /\bR(\d{2,3})\b/.exec(raw ?? "")?.[1];
  const revision = /REVISION:\s*(\d+(?:\.\d+)*)/.exec(raw ?? "")?.[1];
  return major && revision ? `${major}.${revision}` : null;
}

/**
 * "# R36 (release), REVISION: 4.3, GCID: ..." becomes "JetPack 6.2 · L4T 36.4.3". A release
 * that is not in the table shows only the L4T number; text that is not a release line is
 * returned as null so the caller can show "n/a".
 */
export function releaseName(raw: string | null | undefined): string | null {
  const l4t = l4tVersion(raw);
  if (!l4t) return null;
  const jp = JETPACK[l4t] ?? JETPACK[`${l4t}.0`];
  return jp ? `JetPack ${jp} · L4T ${l4t}` : `L4T ${l4t}`;
}
