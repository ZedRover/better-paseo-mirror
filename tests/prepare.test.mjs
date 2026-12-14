import assert from "node:assert/strict";
import test from "node:test";
import {
  PACKAGE_FILES,
  assertLockMatches,
  compareSemver,
  patchPackage,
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
});

test("release arguments cannot retarget npm publish", () => {
  const options = parseReleaseArgs(["--ref", "1.9.0", "--provenance", "--dry-run"]);
  assert.equal(options.ref, "1.9.0");
  assert.deepEqual(options.npmArgs, ["--provenance", "--dry-run"]);
  assert.throws(() => parseReleaseArgs(["./somewhere.tgz"]), /named options/);
  assert.throws(() => parseReleaseArgs(["--workspace", "other"]), /redirect/);
  assert.throws(() => parseReleaseArgs(["--tag", "next"]), /dist-tag/);
  assert.throws(() => parseReleaseArgs(["--access=restricted"]), /dist-tag/);
  assert.throws(() => validateRef("-rf"), /ref/);
  assert.throws(() => validateRef("refs/tags/../main"), /ref/);
});
