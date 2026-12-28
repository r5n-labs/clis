// The npm registry that the tests of npm-bootstrap-placeholder.sh talk to, for one package.
//
//   node tools/scripts/placeholder-registry.js <directory>
//
// It reads `options.json` in the directory at every request, writes what npm sends to `put-<n>.json`, touches
// `polled` when npm asks for a second factor that nobody confirms, and writes its address to `address`.
const { existsSync, readFileSync, renameSync, writeFileSync } = require("node:fs");
const { createServer } = require("node:http");
const { join } = require("node:path");

const directory = process.argv[2];
const PASSWORD = "123456";
const PASSWORD_PATH = "/one-time-password";
const file = (name) => join(directory, name);
const options = () => JSON.parse(readFileSync(file("options.json"), "utf8"));
const { existing, hiddenViews = 0 } = options();
let stored = existing && { "dist-tags": { latest: Object.keys(existing).at(-1) }, name: options().name, versions: existing };
let hidden = hiddenViews;
let puts = 0;

for (const [version, manifest] of Object.entries(stored?.versions ?? {}))
  stored.versions[version] = { name: stored.name, version, ...manifest };

function get(path) {
  const { failView, unconfirmedAfter } = options();
  if (path === PASSWORD_PATH) {
    if (puts !== unconfirmedAfter) return [200, { token: PASSWORD }];
    writeFileSync(file("polled"), "");
    return [202, {}, { "retry-after": "1" }];
  }
  if (failView) return [500, { error: "unavailable" }];
  if (!stored) return [404, { error: "not_found" }];
  if (hidden > 0) {
    hidden -= 1;
    return [404, { error: "not_found" }];
  }
  return [200, { ...stored, _rev: `${puts}-fixture` }];
}

function put(body, password, address) {
  const { failDeprecate, failPublish, secondFactor } = options();
  if (secondFactor && password !== PASSWORD) {
    const urls = { authUrl: `${address}/login`, doneUrl: `${address}${PASSWORD_PATH}` };
    return [401, urls, { "www-authenticate": "OTP" }];
  }
  if (stored ? failDeprecate : failPublish) return [403, { error: "forbidden" }];
  puts += 1;
  writeFileSync(file(`put-${puts}.json`), JSON.stringify(body));
  const tags = { latest: "0.0.0", ...stored?.["dist-tags"], ...body["dist-tags"] };
  stored = { "dist-tags": tags, name: body.name, versions: body.versions };
  return [200, { ok: true }];
}

const server = createServer((request, response) => {
  const chunks = [];
  request.on("data", (chunk) => chunks.push(chunk));
  request.on("end", () => {
    const address = `http://127.0.0.1:${server.address().port}`;
    const [status, body, headers] =
      request.method === "PUT"
        ? put(JSON.parse(Buffer.concat(chunks)), request.headers["npm-otp"], address)
        : get(new URL(request.url, address).pathname);
    response.writeHead(status, { "content-type": "application/json", ...headers });
    response.end(JSON.stringify(body));
  });
});

if (!existsSync(file("options.json"))) throw new Error(`${directory} holds no options.json`);
server.listen(0, "127.0.0.1", () => {
  writeFileSync(file("address.new"), `http://127.0.0.1:${server.address().port}/`);
  renameSync(file("address.new"), file("address"));
});
