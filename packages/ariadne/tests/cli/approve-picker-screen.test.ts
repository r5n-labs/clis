import { describe, expect, test } from "bun:test";
import { propose, recordIn, SECOND_ANSWER, twoBlockedTasks } from "../helpers/approve-batch";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { ENTER, inPty, type PtyRun } from "../helpers/pty";

const ALL = "a";
const YES = "y";
const ROWS = 60;
const QUESTION = [
  "The frozen contract's 'build' check (bun run build) cannot pass in CI's verify job,",
  "because its budgets fail on Linux. Should the task drop it?",
].join("\n");
const ANSWER = "Drop it from the contract and let the build job of CI measure the budgets";
const FRAMED = /^(?:[│└]|[◆◇] {2}\S)/;
const DRAWN_AGAIN = "Esc cancel\r\n└";
const PROPOSED_AT = /\d{4}-\d{2}-\d{2}T[\d:.]+Z/;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function answerAll(columns: number): Promise<PtyRun> {
  const { first, second, side } = await twoBlockedTasks(repo, [QUESTION, "Which markup?"]);
  await propose(repo, second, "--answer", SECOND_ANSWER);
  const steps = [
    { keys: [ALL], prompt: "Which decisions" },
    { keys: [ENTER], shown: DRAWN_AGAIN },
    { keys: [...ANSWER, ENTER], prompt: `Your answer to ${first}` },
    { keys: [YES], shown: "Record these 2 decisions? [y/N] " },
  ];

  const run = await inPty(repo, ["approve"], steps, {}, { columns, rows: ROWS });

  expect(run).toMatchObject({ exitCode: 0, modeKept: true });
  expect([recordIn(repo.root, first).status, recordIn(side, second).status]).toEqual(["active", "active"]);
  expect(JSON.stringify(recordIn(repo.root, first).history)).toContain(ANSWER);
  return run;
}

describe("the screen of the bare form", () => {
  test("draws the list and the question after it in frames of their own, with the keys in the open one", async () => {
    const { screens } = await answerAll(80);

    const [, ticked = [], asked = [], answered = []] = screens;
    const list = [
      "│",
      "◇  Which decisions do you want to record?",
      "│  Answer add-the-second-part, Answer add-the-first-part",
    ];
    const question = [
      "│  question: The frozen contract's 'build' check (bun run build) cannot pass in",
      "│  CI's verify job,",
      "│  because its budgets fail on Linux. Should the task drop it?",
    ];
    expect(ticked.map((row) => row.replace(PROPOSED_AT, "<time>"))).toEqual([
      "│",
      "◆  Which decisions do you want to record?",
      "│  ◼ Answer add-the-second-part (question: Which markup?; answer: Markdown;",
      "│  proposed by agent at <time>)",
      "│  ◼ Answer add-the-first-part (needs a typed answer; question: The frozen",
      "│  contract's 'build' check (bun run build) cannot pass in …)",
      "│  ↑↓ navigate · Space toggle · a all · Enter confirm · Esc cancel",
      "└",
    ]);
    expect(asked).toEqual([
      ...list,
      "│",
      "◆  Your answer to add-the-first-part",
      ...question,
      "│  _",
      "│  Enter submit · Esc cancel",
      "└",
    ]);
    expect(answered.slice(0, answered.indexOf(""))).toEqual([
      ...list,
      "│",
      "◇  Your answer to add-the-first-part",
      ...question,
      "│  Drop it from the contract and let the build job of CI measure the budgets",
    ]);
  });

  test("keeps every row of the list, the question and the typed answer in the frame at 40 columns", async () => {
    const { screens } = await answerAll(40);

    const [open = [], ticked = [], asked = [], answered = []] = screens;
    const form = answered.slice(0, answered.indexOf(""));
    expect([...open, ...ticked, ...asked, ...form].filter((row) => !FRAMED.test(row))).toEqual([]);
    expect(asked.slice(-2)).toEqual(["│  Enter submit · Esc cancel", "└"]);
    expect(form.join(" ")).toContain("measure the budgets");
    expect(answered.join("\n")).not.toContain("Esc cancel");
  });
});
