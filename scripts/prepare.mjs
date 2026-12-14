import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const UPSTREAM = "https://github.com/RoundRedDot/better-paseo.git";
export const PACKAGE_NAME = "better-paseo";

export const PACKAGE_FILES = [
  "paseo-plugin.json",
  "index.client.tsx",
  "index.server.ts",
  "client",
  "server",
  "shared",
  "assets/icon.png",
  "assets/tool-marks/pinky-LICENSE.txt",
  "assets/tool-marks/pinky-face-large.svg",
  "tsconfig.json",
  "scripts/build-client.mjs",
  "licenses/highlight-grammars-themes.txt",
  "OVERVIEW.md",
  "README.md",
  "README-zh.md",
  "npm-shrinkwrap.json",
];

const REQUIRED = [
  "paseo-plugin.json",
  "package.json",
  "package-lock.json",
  "LICENSE",
  "index.client.tsx",
  "index.server.ts",
  "client",
  "server",
  "shared",
  "scripts/build-client.mjs",
  "tsconfig.json",
  "licenses/highlight-grammars-themes.txt",
  "assets/icon.png",
  "assets/tool-marks/pinky-LICENSE.txt",
  "assets/tool-marks/pinky-face-large.svg",
  "OVERVIEW.md",
  "README.md",
  "README-zh.md",
];

export function compareSemver(left, right) {
  const a = left.split(".").map(Number);
  const b = right.split(".").map(Number);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return 0;
}

export function selectLatestTag(lines) {
  const tags = [];
  for (const line of lines) {
    const ref = line.includes("\t") ? line.split("\t").pop().trim() : line.trim();
    const match = /^refs\/tags\/(\d+\.\d+\.\d+)$/.exec(ref);
    if (match) tags.push(match[1]);
  }
  if (tags.length === 0) throw new Error("upstream has no stable release tag");
  tags.sort(compareSemver);
  return tags.at(-1);
}

export function validateRef(ref) {
  if (
    typeof ref !== "string"
    || ref.startsWith("-")
    || !/^[A-Za-z0-9._/-]+$/.test(ref)
    || ref.includes("..")
    || ref.startsWith("/")
    || ref.endsWith("/")
  ) {
    throw new Error("--ref must be a tag, branch, or commit");
  }
}

export function validateRepository(repository) {
  if (typeof repository !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository)) {
    throw new Error("MIRROR_REPOSITORY must be owner/name");
  }
}

export function patchPackage(pkg, { repository, commit, ref }) {
  validateRepository(repository);
  if (pkg.name !== PACKAGE_NAME) throw new Error(`upstream package name is ${pkg.name}, expected ${PACKAGE_NAME}`);
  if (pkg.license !== "MIT") throw new Error(`upstream license is ${String(pkg.license)}, expected MIT`);
  if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) throw new Error("upstream version must be a stable X.Y.Z");
  const next = { ...pkg };
  delete next.private;
  next.description = `Unofficial npm distribution of RoundRedDot/better-paseo (not affiliated). ${pkg.description}`;
  next.repository = { type: "git", url: `git+https://github.com/${repository}.git` };
  next.homepage = "https://github.com/RoundRedDot/better-paseo#readme";
  next.bugs = { url: "https://github.com/RoundRedDot/better-paseo/issues" };
  next.files = PACKAGE_FILES;
  next.betterPaseoMirror = {
    upstream: "https://github.com/RoundRedDot/better-paseo",
    ref,
    commit,
    notice: "Unofficial npm distribution so Paseo can install this plugin without GitHub. Not affiliated with RoundRedDot.",
  };
  return next;
}

export function assertLockMatches(pkg, lock) {
  if (!lock || lock.lockfileVersion < 2 || !lock.packages?.[""]) {
    throw new Error("package-lock.json must be a lockfile v2 or newer");
  }
  const root = lock.packages[""];
  if (root.name !== pkg.name || root.version !== pkg.version) {
    throw new Error("package-lock.json does not match package.json");
  }
  if (JSON.stringify(root.dependencies ?? {}) !== JSON.stringify(pkg.dependencies ?? {})
    || JSON.stringify(root.devDependencies ?? {}) !== JSON.stringify(pkg.devDependencies ?? {})) {
    throw new Error("package-lock.json dependencies do not match package.json");
  }
}

function registryPayload(stdout) {
  try {
    return JSON.parse(stdout);
  } catch {
    throw new Error("npm registry query returned malformed JSON");
  }
}

function registryFailure(data) {
  if (data?.error?.code === "E404") return null;
  const code = data?.error?.code;
  throw new Error(`npm registry query failed${typeof code === "string" && /^E[A-Z0-9]+$/.test(code) ? ` (${code})` : ""}`);
}

export function publishedFromView(version, { status, stdout }) {
  const data = registryPayload(stdout);
  if (status !== 0) {
    registryFailure(data);
    return false;
  }
  if (data !== version) throw new Error("npm registry query returned an unexpected version");
  return true;
}

export function latestFromView({ status, stdout }) {
  const data = registryPayload(stdout);
  if (status !== 0) return registryFailure(data);
  if (typeof data !== "string" || !/^\d+\.\d+\.\d+$/.test(data)) {
    throw new Error("npm registry query returned an unexpected version");
  }
  return data;
}

export function publishDistTag(version, current) {
  if (current === null || compareSemver(version, current) > 0) return "latest";
  if (compareSemver(version, current) < 0) return version;
  return null;
}

function git(cwd, args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  if (result.error || result.status !== 0) {
    throw new Error((result.stderr || result.error?.message || "git failed").trim());
  }
  return (result.stdout || "").trim();
}

export function latestTag(upstream = UPSTREAM) {
  const result = spawnSync("git", ["ls-remote", "--tags", upstream], { encoding: "utf8" });
  if (result.error || result.status !== 0) throw new Error("could not list upstream tags");
  return selectLatestTag(result.stdout.split("\n").filter(Boolean));
}

function viewVersion(spec, registryArgs, cwd) {
  const result = spawnSync("npm", ["view", spec, "version", ...registryArgs, "--json", "--workspaces=false"], {
    cwd,
    encoding: "utf8",
  });
  if (result.error || result.signal) throw new Error("npm registry query could not complete");
  return { status: result.status ?? 1, stdout: result.stdout };
}

export function isPublished(version, registryArgs, cwd) {
  return publishedFromView(version, viewVersion(`${PACKAGE_NAME}@${version}`, registryArgs, cwd));
}

export function registryLatest(registryArgs, cwd) {
  return latestFromView(viewVersion(PACKAGE_NAME, registryArgs, cwd));
}

function fetchUpstream(upstream, ref, destination) {
  mkdirSync(destination, { recursive: true });
  git(destination, ["init", "-q"]);
  git(destination, ["remote", "add", "origin", upstream]);
  const spec = /^\d+\.\d+\.\d+$/.test(ref) ? `refs/tags/${ref}` : ref;
  git(destination, ["fetch", "-q", "--depth", "1", "origin", spec]);
  git(destination, ["-c", "core.autocrlf=false", "checkout", "-q", "--detach", "FETCH_HEAD"]);
  return git(destination, ["rev-parse", "HEAD"]);
}

function copyPackage(source, destination) {
  rmSync(destination, { recursive: true, force: true });
  cpSync(source, destination, {
    recursive: true,
    filter: (src) => !src.endsWith("/.git") && !src.includes("/.git/"),
  });
}

export function prepare({
  ref,
  destination,
  upstream = UPSTREAM,
  repository,
  checkRegistry = false,
  registryArgs = [],
  npmCwd = process.cwd(),
} = {}) {
  validateRepository(repository);
  ref ??= latestTag(upstream);
  validateRef(ref);
  if (checkRegistry && /^\d+\.\d+\.\d+$/.test(ref) && isPublished(ref, registryArgs, npmCwd)) {
    console.log(`${PACKAGE_NAME}@${ref} is already published`);
    return { kind: "skipped", version: ref, ref };
  }
  const workspace = mkdtempSync(join(tmpdir(), "better-paseo-prepare-"));
  const upstreamDir = join(workspace, "upstream");
  try {
    const commit = fetchUpstream(upstream, ref, upstreamDir);
    const pkg = JSON.parse(readFileSync(join(upstreamDir, "package.json"), "utf8"));
    if (/^\d+\.\d+\.\d+$/.test(ref) && pkg.version !== ref) {
      throw new Error(`tag ${ref} does not match package.json version ${pkg.version}`);
    }
    const lock = JSON.parse(readFileSync(join(upstreamDir, "package-lock.json"), "utf8"));
    assertLockMatches(pkg, lock);
    for (const file of REQUIRED) {
      if (!existsSync(join(upstreamDir, file))) throw new Error(`upstream is missing ${file}`);
    }
    const manifest = JSON.parse(readFileSync(join(upstreamDir, "paseo-plugin.json"), "utf8"));
    if (manifest.id !== PACKAGE_NAME) throw new Error("paseo-plugin.json id is not better-paseo");
    if (checkRegistry && isPublished(pkg.version, registryArgs, npmCwd)) {
      console.log(`${PACKAGE_NAME}@${pkg.version} is already published`);
      return { kind: "skipped", version: pkg.version, ref, commit };
    }
    copyPackage(upstreamDir, destination);
    writeFileSync(join(destination, "package.json"), `${JSON.stringify(patchPackage(pkg, { repository, commit, ref }), null, 2)}\n`);
    cpSync(join(destination, "package-lock.json"), join(destination, "npm-shrinkwrap.json"));
    return { kind: "built", directory: destination, version: pkg.version, ref, commit };
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}
