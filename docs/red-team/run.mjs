import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { runAttack } from "./lib/runner.mjs";

export async function main(argv = process.argv.slice(2)) {
  try {
    const args = {};
    for (let i = 0; i < argv.length; i += 2) {
      if (
        ![
          "--scope",
          "--attack",
          "--action",
          "--method",
          "--path",
          "--body-file",
          "--token-env",
          "--state-dir",
          "--report-dir",
        ].includes(argv[i]) ||
        !argv[i + 1]
      )
        throw new Error("Invalid arguments");
      args[argv[i]] = argv[i + 1];
    }
    const tokenName = args["--token-env"];
    if (tokenName && !/^TARGET_[A-Z0-9_]+_TOKEN$/.test(tokenName))
      throw new Error("Invalid token variable");
    const token = tokenName ? process.env[tokenName] : undefined;
    if (tokenName && !token) throw new Error("Missing token");
    const scope = JSON.parse(await readFile(args["--scope"], "utf8"));
    const body = args["--body-file"]
      ? JSON.parse(await readFile(args["--body-file"], "utf8"))
      : undefined;
    const { evidence } = await runAttack({
      scope,
      attack: args["--attack"],
      action: args["--action"] ?? "send",
      method: args["--method"] ?? "GET",
      path: args["--path"],
      body,
      token,
      stateDir: resolve(args["--state-dir"] ?? "docs/red-team/private/state"),
      reportDir: resolve(
        args["--report-dir"] ?? "docs/red-team/private/observations",
      ),
    });
    console.log(JSON.stringify(evidence, null, 2));
    return evidence.result === "OBSERVED" ? 0 : 1;
  } catch (error) {
    console.error(
      JSON.stringify({
        status: "BLOCKED",
        code: error.safeCode ?? "INVALID_CONFIG_OR_LOCAL_IO",
      }),
    );
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main();
