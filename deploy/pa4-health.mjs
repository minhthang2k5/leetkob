import { pathToFileURL } from "node:url";
import { writeFile } from "node:fs/promises";
import { runHealth } from "./pa4-health-core.mjs";

export async function main(argv = process.argv.slice(2)) {
  let db;
  try {
    const options = { mode: "service", env: process.env };
    let output;
    for (let i = 0; i < argv.length; i += 2) {
      const name = argv[i],
        value = argv[i + 1];
      if (!value) throw new Error("Missing option");
      if (name === "--mode") options.mode = value;
      else if (name === "--origin") options.origin = value;
      else if (name === "--out") output = value;
      else throw new Error("Unknown option");
    }
    const deps = {};
    if (["judge", "model"].includes(options.mode)) {
      if (!process.env.DATABASE_URL) throw new Error("No database config");
      const { PrismaClient } = await import("@prisma/client");
      db = new PrismaClient();
      deps.readCalls = (submissionId) =>
        db.modelCall.findMany({
          where: { submissionId },
          select: {
            provider: true,
            model: true,
            requestId: true,
            status: true,
            inputTokens: true,
            outputTokens: true,
            ms: true,
            costUsd: true,
          },
        });
    }
    const report = await runHealth(options, deps);
    const text = JSON.stringify(report, null, 2) + "\n";
    if (output) await writeFile(output, text, { flag: "wx", mode: 0o600 });
    console.log(text.trimEnd());
    return report.status === "PASS" ? 0 : 1;
  } catch {
    console.error(
      "HEALTH_RUN_FAILED: check arguments, DB access or output path; no secrets logged.",
    );
    return 1;
  } finally {
    if (db) await db.$disconnect().catch(() => {});
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.exitCode = await main();
}
