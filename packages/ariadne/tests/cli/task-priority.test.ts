import { describe, expect, test } from "bun:test";
import { ari, ariJson, expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import type { PriorityFields } from "../helpers/priority";
import { contractText } from "../helpers/tasks";

type Failure = { error: { _tag: string; message: string; hint: string; exitCode: number } };
type Created = { id: string; contractPath: string; pack: string; status: string; title: string };
type Row = { id: string; pack: string; status: string; title: string; priority?: string; labels?: string[] };
type Listing = { tasks: Row[]; invalid: { id: string }[] };
type Shown = { task: { contract: { priority?: string; labels?: string[] } } };

const TICKET = "ticket:tracker:ABC-123";
const EPIC = "epic:login";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function fields(title: string, extra: Partial<PriorityFields> = {}): PriorityFields {
  return {
    checks: { feature: { run: "test -f src/feature.txt" } },
    criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
    pack: "basic",
    scope: ["src/**"],
    title,
    ...extra,
  };
}

async function task(title: string, extra: Partial<PriorityFields> = {}, ready = false): Promise<string> {
  const created = await ariJson<Created>(repo, ["task", "--new", title, "--pack", "basic"]);
  repo.write(created.contractPath, contractText(fields(title, extra)));
  if (ready) await expectOk(repo, ["task", created.id, "--ready"]);
  await repo.commitAll(`contract ${created.id}`);
  return created.id;
}

async function usageError(args: readonly string[]): Promise<Failure["error"]> {
  const result = await ari(repo, [...args, "--json"]);
  expect(result.exitCode, `ari ${args.join(" ")}`).toBe(2);
  return (JSON.parse(result.stdout) as Failure).error;
}

function frontMatter(path: string): Record<string, unknown> {
  return Bun.YAML.parse(repo.read(path).split("---")[1] ?? "") as Record<string, unknown>;
}

describe("ari task --new with --priority and --label", () => {
  test("writes both keys into the contract and prints the unchanged new document", async () => {
    const created = await ariJson<Created>(repo, [
      "task",
      "--new",
      "Fix the redirect",
      "--pack",
      "basic",
      "--priority",
      "high",
      "--label",
      `${TICKET}, ${EPIC}`,
    ]);

    expect(created).toEqual({
      contractPath: ".ari/tasks/fix-the-redirect.md",
      id: "fix-the-redirect",
      pack: "basic",
      status: "draft",
      title: "Fix the redirect",
    });
    expect(repo.read(created.contractPath)).toContain(`priority: "high"\nlabels: ["${TICKET}", "${EPIC}"]\n`);
    expect(frontMatter(created.contractPath)).toMatchObject({ labels: [TICKET, EPIC], priority: "high" });
  });

  test("writes neither key when neither flag is given", async () => {
    const created = await ariJson<Created>(repo, ["task", "--new", "Plain task"]);

    const front = frontMatter(created.contractPath);
    expect(Object.keys(front)).not.toContain("priority");
    expect(Object.keys(front)).not.toContain("labels");
  });

  test("refuses an unknown priority, an empty label list and invalid labels with exit 2", async () => {
    expect((await usageError(["task", "--new", "X", "--priority", "urgent"])).message).toContain('"urgent"');
    expect((await usageError(["task", "--new", "X", "--label", " , "])).message).toContain("at least one label");
    expect((await usageError(["task", "--new", "X", "--label", "a,a"])).message).toContain("repeat");
    const listed = await ariJson<Listing>(repo, ["task"]);
    expect(listed.tasks).toEqual([]);
  });
});

describe("misplaced --priority and --label", () => {
  test("--priority without --new and --label with an id or another mode exit 2", async () => {
    const id = await task("Some task");

    expect((await usageError(["task", "--priority", "high"])).message).toBe("--priority applies only with --new");
    expect((await usageError(["task", id, "--priority", "high"])).message).toBe("--priority applies only with --new");
    expect((await usageError(["task", id, "--label", TICKET])).message).toContain("--label");
    expect((await usageError(["task", id, "--ready", "--label", TICKET])).message).toContain("--label");
    expect((await usageError(["task", id, "--start", "--label", TICKET])).message).toContain("--label");
  });
});

describe("listing and showing priority and labels", () => {
  test("--label keeps tasks with at least one listed label, exactly, and combines with --status", async () => {
    const ticket = await task("Ticket work", { labels: [TICKET], priority: "high" }, true);
    const epic = await task("Epic work", { labels: [EPIC, "other"] });
    await task("Unlabelled work", {}, true);
    await task("Case work", { labels: ["Ticket:tracker:ABC-123"] }, true);
    repo.write(".ari/tasks/broken.md", "not a contract\n");

    const byTicket = await ariJson<Listing>(repo, ["task", "--label", TICKET]);
    expect(byTicket.tasks.map((row) => row.id)).toEqual([ticket]);
    expect(byTicket.invalid.map((row) => row.id)).toEqual(["broken"]);
    const either = await ariJson<Listing>(repo, ["task", "--label", `${EPIC},${TICKET}`]);
    expect(either.tasks.map((row) => row.id).sort()).toEqual([epic, ticket].sort());
    const readyOnly = await ariJson<Listing>(repo, ["task", "--label", `${EPIC},${TICKET}`, "--status", "ready"]);
    expect(readyOnly.tasks.map((row) => row.id)).toEqual([ticket]);
    expect(readyOnly.invalid.map((row) => row.id)).toEqual(["broken"]);
  });

  test("list rows add priority and labels only when the contract declares them, in JSON and text", async () => {
    const marked = await task("Marked work", { labels: [TICKET], priority: "high" });
    const normal = await task("Normal work", { priority: "normal" });
    const plain = await task("Plain work");

    const { tasks } = await ariJson<Listing>(repo, ["task"]);
    expect(tasks).toEqual([
      { id: marked, labels: [TICKET], pack: "basic", priority: "high", status: "draft", title: "Marked work" },
      { id: normal, pack: "basic", priority: "normal", status: "draft", title: "Normal work" },
      { id: plain, pack: "basic", status: "draft", title: "Plain work" },
    ]);
    const text = (await expectOk(repo, ["task"])).stdout.trimEnd().split("\n");
    expect(text).toEqual([
      `${marked}  draft  basic  Marked work  [priority high; labels ${TICKET}]`,
      `${normal}  draft  basic  Normal work`,
      `${plain}  draft  basic  Plain work`,
    ]);
  });

  test("the single-task view shows both keys in text and JSON", async () => {
    const marked = await task("Marked work", { labels: [TICKET, EPIC], priority: "critical" });
    const plain = await task("Plain work");

    const shown = await ariJson<Shown>(repo, ["task", marked]);
    expect(shown.task.contract).toMatchObject({ labels: [TICKET, EPIC], priority: "critical" });
    const text = (await expectOk(repo, ["task", marked])).stdout;
    expect(text).toContain("Priority: critical\n");
    expect(text).toContain(`Labels: ${TICKET}, ${EPIC}\n`);
    const plainShown = await ariJson<Shown>(repo, ["task", plain]);
    expect(Object.keys(plainShown.task.contract)).not.toContain("priority");
    const plainText = (await expectOk(repo, ["task", plain])).stdout;
    expect(plainText).not.toContain("Priority:");
    expect(plainText).not.toContain("Labels:");
  });
});

describe("ari next with priorities", () => {
  test("a high task starts before a normal one, and a low prerequisite of a critical task starts first", async () => {
    await task("Aaa normal", {}, true);
    const high = await task("Zzz high", { priority: "high" }, true);

    expect((await ariJson<{ task: string }>(repo, ["next"])).task).toBe(high);

    const prerequisite = await task("Zzzz low prerequisite", { priority: "low" }, true);
    const created = await ariJson<Created>(repo, ["task", "--new", "Zzzzz critical"]);
    repo.write(
      created.contractPath,
      contractText(fields("Zzzzz critical", { depends: [prerequisite], priority: "critical" })),
    );
    await expectOk(repo, ["task", created.id, "--ready"]);
    await repo.commitAll("critical");

    expect((await ariJson<{ task: string }>(repo, ["next"])).task).toBe(prerequisite);
  });
});
