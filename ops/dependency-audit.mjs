import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";
assert.notEqual(
  process.env.NODE_TLS_REJECT_UNAUTHORIZED,
  "0",
  "TLS verification must remain enabled",
);
export function inventory(lock) {
  assert.equal(lock.lockfileVersion, 3, "Expected npm lockfile v3");
  return Object.entries(lock.packages)
    .filter(([path]) => path)
    .map(([path, p]) => {
      assert(p.version, "Unresolved lock entry");
      return {
        path,
        name: p.name ?? path.slice(path.lastIndexOf("node_modules/") + 13),
        version: p.version,
        integrity: p.integrity,
        development: !!p.dev,
        optional: !!p.optional,
        license: p.license,
      };
    });
}
const run = (command) => {
  const r = spawnSync(
    process.platform === "win32" ? "cmd.exe" : "sh",
    process.platform === "win32"
      ? ["/d", "/s", "/c", command]
      : ["-c", command],
    {
      encoding: "utf8",
      timeout: 120000,
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, npm_config_ignore_scripts: "true" },
    },
  );
  if (r.error) throw Error("Dependency metadata command unavailable");
  return r;
};
if (process.argv.includes("--self-test")) {
  assert.deepEqual(
    inventory({
      lockfileVersion: 3,
      packages: {
        "": {},
        "node_modules/@scope/example": { version: "1.2.3", dev: true },
      },
    }).map(({ name, version, development }) => ({
      name,
      version,
      development,
    })),
    [{ name: "@scope/example", version: "1.2.3", development: true }],
  );
  assert.throws(() => inventory({ lockfileVersion: 2 }));
  assert.throws(() =>
    inventory({ lockfileVersion: 3, packages: { "node_modules/x": {} } }),
  );
  console.log("PASS dependency inventory contracts");
} else {
  const lockBytes = readFileSync("package-lock.json");
  const manifest = JSON.parse(readFileSync("package.json", "utf8"));
  const locked = JSON.parse(lockBytes);
  const packages = inventory(locked);
  const tree = JSON.parse(run("npm ls --all --json").stdout);
  assert(
    !tree.problems?.length,
    "Installed dependency graph has invalid peers; inspect npm ls locally",
  );
  for (const group of ["dependencies", "devDependencies"])
    assert.deepEqual(
      locked.packages[""][group],
      manifest[group],
      "Manifest and lock root differ",
    );
  const audit = JSON.parse(
    run(
      "npm audit --json --ignore-scripts --registry=https://registry.npmjs.org",
    ).stdout,
  );
  assert(
    !audit.error && audit.metadata,
    "Advisory coverage unavailable; never report clean",
  );
  const outdated = run(
    "npm outdated --json --registry=https://registry.npmjs.org",
  );
  assert([0, 1].includes(outdated.status), "Update metadata unavailable");
  const updates = JSON.parse(outdated.stdout || "{}");
  const direct = [];
  for (const [name, version] of Object.entries({
    ...manifest.dependencies,
    ...manifest.devDependencies,
  })) {
    const r = await fetch(
      `https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`,
      { redirect: "error", signal: AbortSignal.timeout(20000) },
    );
    assert(r.ok, "Direct package maintenance metadata unavailable");
    const metadata = await r.json();
    direct.push({
      name,
      version,
      deprecated: metadata.deprecated ?? null,
      latest: updates[name]?.latest ?? version,
    });
  }
  const folder = ".audit";
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    `${folder}/dependency-inventory.json`,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        lockSha256: createHash("sha256").update(lockBytes).digest("hex"),
        node: process.version,
        nodeMinimum: manifest.engines.node,
        packages,
        direct,
      },
      null,
      2,
    ),
  );
  // npm outdated can contain local directory paths. Retain only package versions.
  const cleanUpdates = Object.fromEntries(
    Object.entries(updates).map(([name, v]) => [
      name,
      { current: v.current, wanted: v.wanted, latest: v.latest },
    ]),
  );
  writeFileSync(
    `${folder}/dependency-audit.json`,
    JSON.stringify(
      { generatedAt: new Date().toISOString(), audit, updates: cleanUpdates },
      null,
      2,
    ),
  );
  console.log(
    `Locked packages: ${packages.length}; advisory findings: ${audit.metadata.vulnerabilities.total}; deprecated direct packages: ${direct.filter((p) => p.deprecated).length}. Reports: .audit/ (ignored).`,
  );
  if (audit.metadata.vulnerabilities.total) process.exitCode = 1;
}
