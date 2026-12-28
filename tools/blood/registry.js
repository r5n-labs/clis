// An npm registry on the loopback address for the tests that install packed packages.
//
//   node tools/blood/registry.js <directory of tarballs> <file for the address>
//
// It serves every tarball of the directory, also one that arrives later. `latest` names the highest version.
// The address stands in the file as soon as the registry answers.
const { spawnSync } = require("node:child_process");
const { createHash } = require("node:crypto");
const { readFileSync, readdirSync, renameSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { join } = require("node:path");

const [directory, addressFile] = process.argv.slice(2);
if (!directory || !addressFile) {
  console.error("usage: node tools/blood/registry.js <directory of tarballs> <file for the address>");
  process.exit(2);
}

const TAGS_REQUEST = /^-\/package\/(.+)\/dist-tags$/;
const known = new Map();
let address = "";

function packed(tarball) {
  if (!known.has(tarball)) {
    const path = join(directory, tarball);
    const { stdout, status } = spawnSync("tar", ["-xzOf", path, "package/package.json"], { encoding: "utf8" });
    if (status !== 0) throw new Error(`${path} holds no package/package.json`);
    const integrity = `sha512-${createHash("sha512").update(readFileSync(path)).digest("base64")}`;
    known.set(tarball, { ...JSON.parse(stdout), dist: { integrity, tarball: `${address}${tarball}` } });
  }
  return known.get(tarball);
}

const byVersion = (one, other) => one.version.localeCompare(other.version, "en", { numeric: true });

function packument(name) {
  const tarballs = readdirSync(directory).filter((file) => file.endsWith(".tgz"));
  const releases = tarballs.map(packed).filter((manifest) => manifest.name === name).sort(byVersion);
  if (releases.length === 0) return undefined;
  const versions = Object.fromEntries(releases.map((manifest) => [manifest.version, manifest]));
  return { "dist-tags": { latest: releases.at(-1).version }, name, versions };
}

function answer(path) {
  if (path.endsWith(".tgz")) return readFileSync(join(directory, path.replace(/.*\//, "")));
  const tagged = TAGS_REQUEST.exec(path)?.[1];
  const found = packument(tagged ?? path);
  return found && JSON.stringify(tagged ? found["dist-tags"] : found);
}

const server = createServer((request, response) => {
  try {
    const body = answer(decodeURIComponent(new URL(request.url, address).pathname).slice(1));
    response.writeHead(body === undefined ? 404 : 200, { "content-type": "application/json" });
    response.end(body ?? "{}");
  } catch (error) {
    console.error(`registry: ${request.url}: ${error.message}`);
    response.writeHead(500);
    response.end("{}");
  }
});

server.listen(0, "127.0.0.1", () => {
  address = `http://127.0.0.1:${server.address().port}/`;
  writeFileSync(`${addressFile}.new`, address);
  renameSync(`${addressFile}.new`, addressFile);
});
