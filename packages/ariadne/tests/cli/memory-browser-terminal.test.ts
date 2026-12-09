import { describe, expect, test } from "bun:test";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { writeEntry } from "../helpers/memory-browser";
import { CTRL_D, DOWN, ENTER, ESCAPE, inPty, widestLine } from "../helpers/pty";

const ENTRY_COUNT = 40;
const LONG_LINE_LENGTH = 300;
const COLUMNS = 80;
const LONG_ID = "long-constraint";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function seedForty(): void {
  writeEntry(repo, {
    id: LONG_ID,
    kind: "constraint",
    text: `Keep every line short ${"and readable ".repeat(LONG_LINE_LENGTH)}`.slice(0, LONG_LINE_LENGTH),
  });
  for (let index = 1; index < ENTRY_COUNT; index++) {
    writeEntry(repo, { id: `fact-${String(index).padStart(2, "0")}`, text: `Fact number ${index} of the fixture.` });
  }
}

describe("ari memory --browse in a real terminal", () => {
  test("renders within 80 columns, cuts a long label, opens a note and ends with exit 0 after Escape at each level", async () => {
    seedForty();

    const run = await inPty(
      repo,
      ["memory", "--browse"],
      [
        { keys: [ENTER], prompt: "Memory" },
        { keys: [DOWN, ENTER], prompt: "Knowledge entries" },
        { keys: [ESCAPE], prompt: `Entry ${LONG_ID}` },
        { keys: [ESCAPE], prompt: "Knowledge entries" },
        { keys: [ESCAPE], prompt: "Memory" },
      ],
    );

    expect(run.exitCode).toBe(0);
    expect(run.transcript).toMatch(new RegExp(`constraint ${LONG_ID}: Keep every line short[^\\n]*…`));
    expect(run.transcript).toContain("Used by done tasks: 0");
    expect(run.transcript).toContain("Closed ari memory");
    expect(widestLine(run.transcript)).toBeLessThanOrEqual(COLUMNS);
  });

  test("ends with exit 0 after Ctrl-D at Memory", async () => {
    seedForty();

    const run = await inPty(repo, ["memory", "--browse"], [{ keys: [CTRL_D], prompt: "Memory" }]);

    expect(run.exitCode).toBe(0);
  });
});
