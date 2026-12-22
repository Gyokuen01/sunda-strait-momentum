// Sunda Strait Momentum — sandbox entrypoint for predicted-crypto-race-02.
// The make.fun sandbox is network-isolated and scores nothing this program
// computes: it only needs PREDICTED.json, the bind-by-receipt file linking
// this entry to the fresh predicted.gg agent, copied byte for byte from the
// repository root (/bot in the grader) to /output. The live paper-trading
// bot runs outside the sandbox; see node/bot.mjs.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const candidates = ["/bot/PREDICTED.json", join(here, "PREDICTED.json")];
const source = candidates.find((p) => existsSync(p));
if (!source) {
  console.error("PREDICTED.json not found next to the entrypoint or in /bot");
  process.exit(1);
}
const outDir = existsSync("/output") ? "/output" : join(here, "output");
mkdirSync(outDir, { recursive: true });
copyFileSync(source, join(outDir, "PREDICTED.json"));
console.log(`copied ${source} -> ${join(outDir, "PREDICTED.json")}`);
