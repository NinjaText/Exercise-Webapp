/**
 * One-off: renames client-assigned program copies that still carry the
 * " (Copy)" suffix duplicateProgram used to add on every assignment (QA B4,
 * fixed 2026-11-27 — assignments now keep the template's name and the client
 * UI strips the suffix for display). Only programs with a client are touched;
 * a trainer's own library duplicates keep their "(Copy)".
 *
 * Idempotent: a second run finds nothing.
 *
 *   npx tsx scripts/strip-copy-suffix-from-client-programs.ts          # dry run
 *   npx tsx scripts/strip-copy-suffix-from-client-programs.ts --apply  # write
 */
import { prisma } from "@/lib/prisma";
import { stripCopySuffix } from "@/lib/utils/program-name";

const apply = process.argv.includes("--apply");

async function main() {
  const copies = await prisma.program.findMany({
    where: { clientId: { not: null }, name: { endsWith: "(Copy)" } },
    select: { id: true, name: true, clientId: true },
  });

  console.log(`${copies.length} client program(s) named "… (Copy)"${apply ? "" : " (dry run — pass --apply to write)"}`);

  for (const p of copies) {
    const name = stripCopySuffix(p.name);
    console.log(`- ${p.id} (client ${p.clientId}): "${p.name}" -> "${name}"`);
    if (!apply || name === p.name) continue;
    await prisma.program.update({ where: { id: p.id }, data: { name } });
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
