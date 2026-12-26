import { inputLines, loadSource, outcome, type Query } from "./reference-kit";

type Contracts = { config: Record<string, unknown>; id: string; packs: string[]; text: string };
type Prioritised = { depends: string[]; id: string; priority: string | null; status: string };

const PACK_SOURCE = "pack .ari/packs/x.yaml";
const SELECTIONS = ["all", "criteria", "expect:pass", "expect:fail", "expect:regression"];

const config = () => loadSource("domain/config.ts");
const contract = () => loadSource("domain/contract.ts");
const packs = () => loadSource("domain/packs.ts");
const knowledge = () => loadSource("domain/knowledge.ts");
const priority = () => loadSource("domain/priority.ts");

function changed(value: Record<string, unknown>, usual: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value).filter(([key, member]) => JSON.stringify(member) !== JSON.stringify(usual[key])),
  );
}

export const formatQueries: Record<string, Query> = {
  "argus-calls": async () => {
    const { argusArgv, argusStepVariables, argusSteps, readReviewArgus } = await loadSource("domain/review-argus.ts");
    return inputLines(({ argus, call }: { argus: unknown; call: unknown }) => {
      const read = readReviewArgus(argus);
      const steps = argusSteps(read);
      return JSON.stringify(steps.map((step: string) => [step, argusStepVariables(step), argusArgv(read, step, call)]));
    });
  },
  "branch-names": async () => {
    const { branchNameProblem } = await config();
    return inputLines((name: string) => JSON.stringify(branchNameProblem(name)));
  },
  "built-in-packs": async () => {
    const { BUILTIN_PACKS, gatesHash } = await packs();
    const { parseConfig } = await config();
    return BUILTIN_PACKS.map(
      (pack: { name: string }) => `${gatesHash(pack, parseConfig({}))} ${JSON.stringify(pack)}`,
    ).join("\n");
  },
  "config-values": async () => {
    const { configProblem, parseConfig, parseVerifyPolicy } = await config();
    return inputLines((text: string) => {
      const value = JSON.parse(text);
      const read = outcome(() => changed(parseConfig(value), parseConfig({})));
      return `${read} | ${JSON.stringify(configProblem(value))} | ${outcome(() => parseVerifyPolicy(value))}`;
    });
  },
  "contract-changes": async () => {
    const { doneChangeFields, parseContract } = await contract();
    const { DEFAULT_CONFIG } = await config();
    return inputLines(([before, after]: [string, string]) =>
      JSON.stringify(
        doneChangeFields(parseContract("a", before, DEFAULT_CONFIG), parseContract("a", after, DEFAULT_CONFIG)),
      ),
    );
  },
  "contract-templates": async () => {
    const { contractTemplate } = await contract();
    return inputLines(([title, pack, extras]: [string, string, object]) =>
      JSON.stringify(contractTemplate(title, pack, extras)),
    );
  },
  "contract-texts": async () => {
    const { amendableProblems, contractProblems, criteriaProblems, hashContract, parseContract, selectChecks } =
      await contract();
    const { availablePacks, parsePack } = await packs();
    const { DEFAULT_CONFIG } = await config();
    return inputLines((asked: Contracts) => {
      const known = availablePacks(asked.packs.map((text) => parsePack(text)));
      const read = outcome(() => {
        const found = parseContract(asked.id, asked.text, { ...DEFAULT_CONFIG, ...asked.config });
        const names = (select: string) => selectChecks(found, select).map((check: { name: string }) => check.name);
        return [
          found,
          contractProblems(found, known),
          amendableProblems(found, known),
          criteriaProblems(found),
          SELECTIONS.map(names),
        ];
      });
      return `${hashContract(asked.text)} ${read}`;
    });
  },
  "dependency-cycles": async () => {
    const { cycleProblem, cycleThrough } = await loadSource("domain/dependencies.ts");
    return inputLines(([start, graph]: [string, Record<string, string[]>]) => {
      const cycle = cycleThrough(start, (id: string) => graph[id] ?? []);
      return cycle === null ? "none" : cycleProblem(cycle);
    });
  },
  "effective-priorities": async () => {
    const { effectivePriorities } = await priority();
    return inputLines((given: Prioritised[]) => {
      const tasks = given.map(({ depends, id, priority: own, status }) => ({
        contract: { depends, id, ...(own === null ? {} : { priority: own }) },
        record: { status },
      }));
      const effective = effectivePriorities(tasks);
      return ["a", "b", "c", "d", "e", "f"].map((id) => effective(id)).join(" ");
    });
  },
  "entry-texts": async () => {
    const { normaliseText, parseEntry, serialiseEntry } = await knowledge();
    return inputLines(([id, text]: [string, string]) => {
      const read = outcome(() => {
        const entry = parseEntry(id, text);
        return [entry, serialiseEntry(entry)];
      });
      return `${JSON.stringify(normaliseText(text))} ${read}`;
    });
  },
  "fixed-texts": async () => {
    const own = await loadSource("domain/commands.ts");
    const { CODE_ALPHABET, CODE_LENGTH } = await loadSource("services/approvals/digest.ts");
    const { CHECK_VARIABLE } = await loadSource("services/update/enabled.ts");
    const { RUN_BLOCK_AUTHOR } = await loadSource("domain/outcomes.ts");
    const commands = [own.startCommand("x"), own.blockCommand("x"), own.answerCommand("x"), own.acceptCommand("x")];
    return [own.NEW_TASK_COMMAND, ...commands, CODE_ALPHABET, CODE_LENGTH, CHECK_VARIABLE, RUN_BLOCK_AUTHOR].join("\n");
  },
  "gates-hashes": async () => {
    const { BUILTIN_PACKS, gatesHash } = await packs();
    const { parseConfig } = await config();
    return inputLines((text: string) => {
      const read = parseConfig(JSON.parse(text));
      return BUILTIN_PACKS.map((pack: unknown) => gatesHash(pack, read)).join(" ");
    });
  },
  "label-problems": async () => {
    const { labelProblems } = await priority();
    return inputLines((labels: string[]) => JSON.stringify(labelProblems(labels)));
  },
  "model-names": async () => {
    const { isModelName } = await loadSource("domain/model-name.ts");
    return inputLines((name: string) => `${isModelName(name)}`);
  },
  "pack-choices": async () => {
    const { availablePacks, parsePack, resolvePack } = await packs();
    return inputLines(([texts, name]: [string[], string]) => {
      const own = texts.map((text) => parsePack(text));
      const names = availablePacks(own).map((pack: { description: string; name: string }) => pack.name);
      return `${names.join(" ")} | ${outcome(() => resolvePack(name, own))}`;
    });
  },
  "pack-texts": async () => {
    const { parsePack } = await packs();
    return inputLines((text: string) => outcome(() => parsePack(text, PACK_SOURCE)));
  },
};
