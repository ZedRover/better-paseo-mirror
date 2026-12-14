import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { prepare, publishDistTag, registryLatest } from "./prepare.mjs";
import { parseReleaseArgs } from "./release-options.mjs";

const here = dirname(dirname(fileURLToPath(import.meta.url)));
const workspace = mkdtempSync(join(tmpdir(), "better-paseo-release-"));
let exitCode = 0;
try {
  const options = parseReleaseArgs(process.argv.slice(2));
  const repository = process.env.MIRROR_REPOSITORY || process.env.GITHUB_REPOSITORY || "ZedRover/better-paseo-mirror";
  const result = prepare({
    ref: options.ref,
    destination: join(workspace, "package"),
    repository,
    revision: options.revision,
    checkRegistry: true,
    registryArgs: options.registryArgs,
    npmCwd: here,
  });
  if (result.kind === "built") {
    const tag = publishDistTag(result.version, registryLatest(options.registryArgs, here));
    if (tag === null) {
      console.log(`better-paseo@${result.version} is already the latest release`);
    } else {
      console.log(`publishing better-paseo@${result.version} from ${result.ref} (${result.commit.slice(0, 12)}) with dist-tag ${tag}`);
      const publication = spawnSync(
        "npm",
        ["publish", result.directory, "--access=public", `--tag=${tag}`, "--ignore-scripts", ...options.npmArgs, "--workspaces=false"],
        { cwd: here, stdio: "inherit" },
      );
      if (publication.error || publication.signal || publication.status !== 0) {
        console.error("npm publish failed");
        exitCode = publication.status || 1;
      }
    }
  }
} catch (error) {
  console.error(error.message);
  exitCode = error.exitCode || 1;
} finally {
  rmSync(workspace, { recursive: true, force: true });
}
process.exit(exitCode);
