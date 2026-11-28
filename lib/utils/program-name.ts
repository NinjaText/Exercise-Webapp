/**
 * Program names as a client/member should see them.
 *
 * Before 2026-11-27 every assignment cloned the template through
 * duplicateProgram, which named the clone "<name> (Copy)" — so clients saw
 * "(Copy)" on cards, headings, breadcrumbs and session headers. New
 * assignments keep the template's name (duplicateProgram's keepName), and
 * this strips the suffix off rows written before the fix. Deliberately
 * display-only: scripts/strip-copy-suffix-from-client-programs.ts cleans the
 * stored rows.
 */
const COPY_SUFFIX = /(\s*\(Copy\))+\s*$/;

export function stripCopySuffix(name: string): string {
  const stripped = name.replace(COPY_SUFFIX, "").trim();
  // A program literally named "(Copy)" would otherwise become "".
  return stripped || name;
}

/** The name to show a client: the trainer's "(Copy)" bookkeeping stays trainer-side. */
export function clientProgramName(name: string | null | undefined): string {
  if (!name) return "";
  return stripCopySuffix(name);
}
