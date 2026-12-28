import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const RECORDING = new URL("../../fixtures/typescript/report-html.txt", import.meta.url);
const EMBEDDED = /<script id="argus-report-data" type="application\/json">([\s\S]*?)<\/script>/;

/** One of the two pages in the recording, `page` or `hostile`. */
export function recordedPage(name) {
  const page = readFileSync(RECORDING, "utf8")
    .split(/^=== /m)
    .find((part) => part.startsWith(`${name}\n`));
  assert.ok(page, `the recording has no page ${name}`);
  return page.slice(name.length + 1).trimEnd();
}

export const embeddedReport = (page) => JSON.parse(EMBEDDED.exec(page)[1]);
export const recordedReport = () => embeddedReport(recordedPage("page"));

/** As much of an element of the DOM as page.mjs uses, for Node, which has none. */
class Element {
  attributes = {};
  children = [];
  listeners = {};
  #value;

  constructor(name) {
    this.name = name;
  }
  get value() {
    return this.#value ?? this.attributes.value ?? (this.name === "select" ? this.children[0].value : "");
  }
  set value(value) {
    this.#value = value;
  }
  get textContent() {
    return this.children.map((child) => (typeof child === "string" ? child : child.textContent)).join("");
  }
  set textContent(text) {
    this.replaceChildren(text);
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }
  addEventListener(type, listener) {
    this.listeners[type] = listener;
  }
  #insert(at, nodes) {
    for (const node of nodes) {
      if (!(node instanceof Element)) continue;
      node.remove();
      node.parent = this;
    }
    this.children.splice(at, 0, ...nodes.map((node) => (node instanceof Element ? node : String(node))));
  }
  append(...nodes) {
    this.#insert(this.children.length, nodes);
  }
  after(...nodes) {
    this.parent?.#insert(this.parent.children.indexOf(this) + 1, nodes);
  }
  remove() {
    this.parent?.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = undefined;
  }
  replaceWith(node) {
    this.after(node);
    this.remove();
  }
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }

  /** The elements below this one with the name `name` and all of `attributes`. */
  all(name, attributes = {}) {
    const below = this.children.filter((child) => child instanceof Element);
    const wanted = Object.entries(attributes);
    return below.flatMap((child) => [
      ...(child.name === name && wanted.every(([key, value]) => child.attributes[key] === value) ? [child] : []),
      ...child.all(name, attributes),
    ]);
  }
  one(name, attributes) {
    const found = this.all(name, attributes);
    assert.equal(found.length, 1, `${found.length} elements ${name} ${JSON.stringify(attributes)}`);
    return found[0];
  }
  button(text) {
    const found = this.all("button").filter((element) => element.textContent === text);
    assert.equal(found.length, 1, `${found.length} buttons ${text}`);
    return found[0];
  }
  click() {
    assert.ok(!this.disabled, `the button ${this.textContent} is disabled`);
    return this.listeners.click();
  }
  /** What a person does in a field: gives it a value, which the browser then announces. */
  enter(value) {
    this.value = value;
    return this.listeners[this.name === "select" ? "change" : "input"]();
  }
}

globalThis.document = { createElement: (name) => new Element(name) };
export const newRoot = () => new Element("div");
