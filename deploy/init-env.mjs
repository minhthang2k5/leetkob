import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const directory = dirname(fileURLToPath(import.meta.url));
const [site, release, dockerGid] = process.argv.slice(2);
if (
  !site ||
  !/^(?:http:\/\/localhost(?::\d+)?|[a-z0-9-]+(?:\.[a-z0-9-]+)+)$/.test(site) ||
  !release ||
  !/^[a-zA-Z0-9_.-]+$/.test(release) ||
  !/^\d+$/.test(dockerGid ?? "")
) {
  throw new Error(
    "Usage: node deploy/init-env.mjs <public-dns-or-http://localhost> <release-tag> <docker-socket-gid>",
  );
}
const files = [".env", ".env.worker", ".env.accounts"];
if (files.some((name) => existsSync(resolve(directory, name)))) {
  throw new Error(
    "Refusing to overwrite existing deployment credentials. Edit the existing files deliberately.",
  );
}
const secret = () => randomBytes(32).toString("hex");
const password = secret();
const values = [
  `SITE_ADDRESS=${site}\nRELEASE_TAG=${release}\nPOSTGRES_PASSWORD=${password}\nDATABASE_URL=postgresql://leetkob:${password}@postgres:5432/leetkob?schema=public\nWORKER_SAMPLE_SEED=${secret()}\nDOCKER_GID=${dockerGid}\nMODEL_OFF=1\nCHECKER_LAB_COST_CAP_USD=3\nCHECKER_TIMEOUT_MS=30000\n`,
  "ANTHROPIC_API_KEY=\nANTHROPIC_MODEL=\nGEMINI_API_KEY=\nGEMINI_MODEL=\n",
  ["ADMIN", "TA_A", "TA_B", "STUDENT_AN", "STUDENT_BINH"]
    .map((name) => `SEED_PASSWORD_${name}=${secret()}`)
    .join("\n") + "\n",
];
files.forEach((name, i) =>
  writeFileSync(resolve(directory, name), values[i], {
    mode: 0o600,
    flag: "wx",
  }),
);
mkdirSync(resolve(directory, "backups"), { recursive: true, mode: 0o700 });
console.log(
  "Created ignored deploy/.env, .env.worker and .env.accounts. Passwords are in .env.accounts; no values are logged.",
);
