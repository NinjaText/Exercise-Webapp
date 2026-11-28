/**
 * Escapes regex metacharacters. Prisma's MongoDB `contains` compiles to a raw
 * `$regex`, so user search text must be escaped first or "(Copy)" becomes a
 * capture group and "." matches anything.
 */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\/-]/g, "\\$&");
}
