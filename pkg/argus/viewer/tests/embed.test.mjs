import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Script } from "node:vm";
import { embeddedReport, recordedPage } from "./support.mjs";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const EMBEDDED = readFileSync(at("../../src/domain/reports/viewer_assets.blood"), "utf8");
const [, , SCRIPT] = /^priv const VIEWER_SCRIPT: str = r(#+)"([\s\S]*?)"\1$/m.exec(EMBEDDED);

test("the Blood sources hold the modules and the style as they are now", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "argus-embed-"));
  t.after(() => rmSync(directory, { recursive: true }));
  const fresh = join(directory, "viewer_assets.blood");
  execFileSync("sh", [at("../embed.sh"), fresh]);
  assert.ok(readFileSync(fresh, "utf8") === EMBEDDED, "run sh pkg/argus/viewer/embed.sh and commit what it writes");
});

test("the joined script is one that a browser can read", () => {
  assert.doesNotThrow(() => new Script(SCRIPT));
});

test("the notices name the Prism that the page carries", () => {
  const [, version] = /^ \* Prism ([\d.]+) /m.exec(SCRIPT);
  const notices = readFileSync(at("../../THIRD_PARTY_NOTICES.md"), "utf8");
  assert.deepEqual(notices.match(/^## .* in the HTML viewer$/gm), [`## Prism ${version} in the HTML viewer`]);
});

/** Where the script that starts at `from` ends for a browser: `<!--<script>` hides the next `</script>`. */
function scriptEnd(page, from) {
  let state = "script";
  for (const mark of page.slice(from).matchAll(/<!--|-->|<(\/?)script[\s/>]/gi)) {
    if (mark[0] === "<!--") state = state === "script" ? "comment" : state;
    else if (mark[0] === "-->") state = "script";
    else if (mark[1] && state !== "nested") return from + mark.index;
    else if (state !== "script") state = mark[1] ? "comment" : "nested";
  }
  return page.length;
}

/** The elements of `page` as a browser finds them. */
function elements(page) {
  const found = [];
  const tag = /<([a-z]+)((?:\s+[\w-]+(?:="[^"]*")?)*)\s*>|<!--/gi;
  for (let match = tag.exec(page); match; match = tag.exec(page)) {
    const [, name, attributes] = match;
    const raw = name === "script" || name === "style" || name === "title";
    const end = name === "script" ? scriptEnd(page, tag.lastIndex) : raw ? page.indexOf(`</${name}`, tag.lastIndex) : 0;
    found.push({ name: name ?? "comment", attributes, text: raw ? page.slice(tag.lastIndex, end) : "" });
    if (raw) tag.lastIndex = end;
  }
  return found;
}

test("foreign text and the script itself add no element to a page", () => {
  const script = SCRIPT.replaceAll("</script", "<\\/script");
  for (const name of ["page", "hostile"]) {
    const page = recordedPage(name).replace(/(<script nonce="[^"]*">)[\s\S]*(<\/script>)/, (_, open, close) =>
      [open, script, close].join(""),
    );
    const found = elements(page);
    assert.equal(
      found.map((element) => element.name).join(" "),
      "html head meta meta meta title style body div p noscript script script",
    );
    const [data, code] = found.slice(-2);
    assert.deepEqual(JSON.parse(data.text), embeddedReport(page));
    assert.ok(JSON.parse(data.text).root.startsWith('</script><img src=x onerror="alert(1)">\u2028\u2029<!--<script>'));
    assert.ok(code.text === script);
    assert.ok(found.every(({ attributes }) => !/\b(src|href)=/.test(attributes)));
  }
});
