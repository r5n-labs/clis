import { describe, expect, test } from "bun:test";
import { headingKey, readSections } from "../../src/domain/markdown-sections";

function summary(text: string): [string, string][] {
  return readSections(text).sections.map((section) => [section.heading, section.body]);
}

describe("readSections", () => {
  test("splits a document at its level-2 headings and ignores the preamble and deeper headings", () => {
    const text = ["# Title", "intro", "## One", "first", "### Detail", "deeper", "## Two", "second", ""].join("\n");

    expect(summary(text)).toEqual([
      ["One", "first\n### Detail\ndeeper"],
      ["Two", "second\n"],
    ]);
  });

  test("ends a section at a level-1 heading", () => {
    expect(summary("## One\nbody\n# Appendix\nnot part of one\n")).toEqual([["One", "body"]]);
  });

  test("reads CRLF and a byte order mark like LF", () => {
    expect(summary("﻿## One\r\nbody\r\n## Two\r\n\r\n")).toEqual([
      ["One", "body"],
      ["Two", "\n"],
    ]);
  });

  test("trims trailing spaces and closing hashes from a heading", () => {
    const text = "##   Decision   \nx\n## Risks ##  \ny\n## C#\nz\n##\nw\n";

    expect(summary(text).map(([heading]) => heading)).toEqual(["Decision", "Risks", "C#", ""]);
  });

  test("ignores a hash without a space, a deeper level and an indented code block", () => {
    expect(summary("#hashtag\n####### seven\n    ## indented\n")).toEqual([]);
  });

  test("keeps headings inside fenced code as body, for backtick and tilde fences", () => {
    const text = ["## One", "```md", "## Not a heading", "```", "~~~", "## Neither", "~~~", "## Two", "x"].join("\n");

    expect(summary(text)).toEqual([
      ["One", "```md\n## Not a heading\n```\n~~~\n## Neither\n~~~"],
      ["Two", "x"],
    ]);
  });

  test("closes a fence only with a run at least as long and of the same character", () => {
    const text = ["## One", "````", "```", "## still code", "~~~~", "````", "## Two"].join("\n");

    expect(summary(text).map(([heading]) => heading)).toEqual(["One", "Two"]);
  });

  test("lets an unclosed fence swallow the rest of the document", () => {
    expect(summary("## One\n```\n## Two\nnever closed\n").map(([heading]) => heading)).toEqual(["One"]);
  });

  test("does not take a backtick span with a closing run on the same line for a fence", () => {
    expect(summary("## One\n```inline``` text\n## Two\n").map(([heading]) => heading)).toEqual(["One", "Two"]);
  });

  test("hides HTML comments, also across lines and around a heading", () => {
    const text = [
      "## One",
      "<!-- one line -->",
      "kept <!-- inline --> text",
      "<!--",
      "## Hidden",
      "-->",
      "## Two",
    ].join("\n");

    expect(summary(text)).toEqual([
      ["One", "\nkept  text\n\n\n"],
      ["Two", ""],
    ]);
  });

  test("keeps comment markers in code spans and fences as text", () => {
    const text = ["## One", "Write `<!--` to open one.", "```", "<!-- literal -->", "```", "## Two"].join("\n");

    expect(readSections(text).unclosedComment).toBeNull();
    expect(summary(text)[0]?.[1]).toBe("Write `<!--` to open one.\n```\n<!-- literal -->\n```");
  });

  test("names the line of a comment that never closes and hides what follows it", () => {
    const text = ["## One", "a", "<!-- note", "## Two", "b"].join("\n");

    expect(readSections(text).unclosedComment).toBe(3);
    expect(summary(text).map(([heading]) => heading)).toEqual(["One"]);
  });

  test("names the line where the last comment opened when one closes and another opens on a line", () => {
    expect(readSections("## One\n<!-- a\nb --> <!-- c\n").unclosedComment).toBe(3);
  });

  test("keeps duplicated headings as separate sections in document order", () => {
    expect(summary("## Same\nfirst\n## Other\n## Same\nsecond").map(([heading]) => heading)).toEqual([
      "Same",
      "Other",
      "Same",
    ]);
  });

  test("separates the prose of a section from its fenced code", () => {
    const [section] = readSections("## One\n- AC-1: a\n```\n- AC-2: b\n```\n- AC-3: c\n").sections;

    expect(section?.prose).toEqual(["- AC-1: a", "- AC-3: c", ""]);
  });

  test("reports the line of each heading", () => {
    expect(readSections("# T\n\n## One\n\n## Two\n").sections.map((section) => section.line)).toEqual([3, 5]);
  });
});

describe("headingKey", () => {
  test("ignores case and the spacing inside a heading", () => {
    expect(headingKey("  Risks   and\topen  Questions ")).toBe(headingKey("risks and open questions"));
  });
});
