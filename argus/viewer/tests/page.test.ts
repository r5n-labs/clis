import { expect, test } from "bun:test";
import { readGenerated } from "../viewer-source";
import { embeddedReport, PAGE_SCRIPT, recordedPage } from "./recorded";

type Element = { name: string; attributes: Record<string, string>; text: string };

function elements(page: string): Element[] {
  const found: Element[] = [];
  new HTMLRewriter()
    .on("*", {
      element(element) {
        found.push({ name: element.tagName, attributes: Object.fromEntries(element.attributes), text: "" });
      },
    })
    .on("script", {
      text(chunk) {
        const script = found.at(-1);
        if (script) script.text += chunk.text;
      },
    })
    .transform(page);
  return found;
}

const PAGE_ELEMENTS = "html head meta meta meta title style body div p noscript script script";

test.each(["page", "hostile"])("foreign text adds no element to the recorded %s", (name) => {
  const page = recordedPage(name);
  const found = elements(page);
  expect(found.map((element) => element.name).join(" ")).toBe(PAGE_ELEMENTS);
  expect(JSON.parse(found.at(-2)?.text ?? "null")).toEqual(embeddedReport(page));
  expect(embeddedReport(page).root).toStartWith('</script><img src=x onerror="alert(1)">\u2028\u2029<!--<script>');
  expect(found.every(({ attributes }) => !attributes.src && !attributes.href)).toBe(true);
});

test("the bundled viewer stays inside its element", () => {
  const script = readGenerated().script.replaceAll("</script", "<\\/script");
  const found = elements(recordedPage("page").replace(PAGE_SCRIPT, () => script));
  expect(found.map((element) => element.name).join(" ")).toBe(PAGE_ELEMENTS);
  expect(found.at(-1)?.text === script).toBe(true);
});
