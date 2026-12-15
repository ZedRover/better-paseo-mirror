import assert from "node:assert/strict";
import test from "node:test";
import {
  PACKAGE_FILES,
  assertLockMatches,
  commitFromView,
  compareSemver,
  patchManifest,
  resolveReleaseVersion,
  selectTagCommit,
  patchPackage,
  releaseVersion,
  latestFromView,
  publishDistTag,
  publishedFromView,
  selectLatestTag,
  validateRef,
} from "../scripts/prepare.mjs";
import { parseReleaseArgs } from "../scripts/release-options.mjs";

const upstreamPackage = {
  name: "better-paseo",
  version: "1.9.0",
  private: true,
  description: "Paseo plugin",
  license: "MIT",
  dependencies: { remend: "1.4.0" },
  devDependencies: { typescript: "^5.9.3" },
};

test("selects the highest stable tag and ignores other refs", () => {
  const lines = [
    "abc\trefs/tags/1.8.3",
    "def\trefs/tags/1.9.0",
    "ghi\trefs/tags/1.9.0^{}",
    "jkl\trefs/tags/media-assets",
    "mno\trefs/tags/1.10.0-beta.1",
    "pqr\trefs/heads/main",
  ];
  assert.equal(selectLatestTag(lines), "1.9.0");
  assert.ok(compareSemver("1.10.0", "1.9.0") > 0);
});

test("patches the package into a publishable mirror", () => {
  const patched = patchPackage(upstreamPackage, {
    repository: "ZedRover/better-paseo-mirror",
    commit: "f".repeat(40),
    ref: "1.9.0",
  });
  assert.equal(patched.private, undefined);
  assert.equal(patched.name, "better-paseo");
  assert.equal(patched.version, "1.9.0");
  assert.equal(patched.repository.url, "git+https://github.com/ZedRover/better-paseo-mirror.git");
  assert.equal(patched.homepage, "https://github.com/RoundRedDot/better-paseo#readme");
  assert.ok(patched.description.startsWith("Unofficial npm distribution"));
  assert.ok(PACKAGE_FILES.includes("npm-shrinkwrap.json"));
  assert.deepEqual(patched.files, PACKAGE_FILES);
  assert.equal(patched.dependencies.remend, "1.4.0");
  assert.equal(patched.betterPaseoMirror.commit, "f".repeat(40));
});

test("copies the shrinkwrap back to package-lock before npm ci", () => {
  const manifest = {
    id: "better-paseo",
    build: [
      ["npm", "ci", "--omit=dev", "--ignore-scripts"],
      ["node", "scripts/build-client.mjs", "--install"],
    ],
  };
  const patched = patchManifest(manifest);
  assert.deepEqual(patched.build[0], ["node", "-e", "require('node:fs').copyFileSync('npm-shrinkwrap.json','package-lock.json')"]);
  assert.deepEqual(patched.build[1], manifest.build[0]);
  assert.deepEqual(patchManifest(patched).build, patched.build);
  assert.throws(() => patchManifest({ id: "other", build: manifest.build }), /better-paseo/);
});

test("refuses a package that is not the MIT better-paseo plugin", () => {
  assert.throws(() => patchPackage({ ...upstreamPackage, license: "Apache-2.0" }, {
    repository: "ZedRover/better-paseo-mirror",
    commit: "abc",
    ref: "1.9.0",
  }), /MIT/);
  assert.throws(() => patchPackage({ ...upstreamPackage, name: "other" }, {
    repository: "ZedRover/better-paseo-mirror",
    commit: "abc",
    ref: "1.9.0",
  }), /package name/);
});

test("requires the lockfile to match the package dependencies", () => {
  const lock = {
    lockfileVersion: 3,
    packages: {
      "": {
        name: "better-paseo",
        version: "1.9.0",
        dependencies: { remend: "1.4.0" },
        devDependencies: { typescript: "^5.9.3" },
      },
    },
  };
  assert.doesNotThrow(() => assertLockMatches(upstreamPackage, lock));
  assert.throws(() => assertLockMatches(upstreamPackage, {
    ...lock,
    packages: { "": { ...lock.packages[""], dependencies: { remend: "9.9.9" } } },
  }), /dependencies/);
});

test("reads an npm view 404 as unpublished and a matching version as published", () => {
  assert.equal(publishedFromView("1.9.0", {
    status: 1,
    stdout: JSON.stringify({ error: { code: "E404" } }),
  }), false);
  assert.equal(publishedFromView("1.9.0", { status: 0, stdout: JSON.stringify("1.9.0") }), true);
  assert.throws(() => publishedFromView("1.9.0", {
    status: 1,
    stdout: JSON.stringify({ error: { code: "E401" } }),
  }), /E401/);
  assert.equal(latestFromView({ status: 1, stdout: JSON.stringify({ error: { code: "E404" } }) }), null);
  assert.equal(latestFromView({ status: 0, stdout: JSON.stringify("1.9.0") }), "1.9.0");
  assert.equal(publishDistTag("1.9.0", null), "latest");
  assert.equal(publishDistTag("1.10.0", "1.9.0"), "latest");
  assert.equal(publishDistTag("1.9.0", "1.9.0"), null);
  assert.equal(publishDistTag("1.8.0", "1.9.0"), "1.8.0");
  assert.equal(releaseVersion("1.9.0", "1"), "1.9.1");
  assert.equal(releaseVersion("1.8.3", "2"), "1.8.5");
  assert.equal(publishDistTag("1.9.1", "1.9.0"), "latest");
  const commit = "e67ea3fd403801cae20b6fe844edae0707ef8762";
  assert.equal(commitFromView({ status: 0, stdout: JSON.stringify(commit) }), commit);
  assert.equal(commitFromView({ status: 1, stdout: JSON.stringify({ error: { code: "E404" } }) }), null);
  assert.equal(selectTagCommit([`${commit}\trefs/tags/1.9.0^{}`, `aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\trefs/tags/1.9.0`], "1.9.0"), commit);
  assert.deepEqual(resolveReleaseVersion("1.9.1", commit, () => false), { version: "1.9.1", skipped: false });
  assert.deepEqual(resolveReleaseVersion("1.9.1", commit, (version) => version === "1.9.1" ? "a".repeat(40) : false), { version: "1.9.2", skipped: false });
  assert.deepEqual(resolveReleaseVersion("1.9.1", commit, () => commit), { version: "1.9.1", skipped: true });
});

test("release arguments cannot retarget npm publish", () => {
  const options = parseReleaseArgs(["--ref", "1.9.0", "--provenance", "--dry-run"]);
  assert.equal(options.ref, "1.9.0");
  assert.deepEqual(options.npmArgs, ["--provenance", "--dry-run"]);
  assert.throws(() => parseReleaseArgs(["./somewhere.tgz"]), /named options/);
  assert.throws(() => parseReleaseArgs(["--workspace", "other"]), /redirect/);
  const revision = parseReleaseArgs(["--revision", "1", "--provenance"]);
  assert.equal(revision.revision, "1");
  assert.deepEqual(revision.npmArgs, ["--provenance"]);
  assert.throws(() => parseReleaseArgs(["--revision", "0"]), /revision/);
  assert.throws(() => parseReleaseArgs(["--tag", "next"]), /dist-tag/);
  assert.throws(() => parseReleaseArgs(["--access=restricted"]), /dist-tag/);
  assert.throws(() => validateRef("-rf"), /ref/);
  assert.throws(() => validateRef("refs/tags/../main"), /ref/);
});
