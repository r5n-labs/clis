import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { eachCase, input, inputFile, inputs, loadSource, outcome, plain, type Query, tree } from "./reference-kit";

const POLL_MS = 10;

type Asked = { question: Record<string, unknown>; model: string; endpoint?: string };

const store = async (directory: string) => {
  const { EvaluationStore } = await loadSource("storage/EvaluationStore.ts");
  return new EvaluationStore(join(process.cwd(), directory));
};

export const stateQueries: Record<string, Query> = {
  "json-texts": () =>
    (input(0) as string[])
      .map((text) => JSON.parse(text))
      .map((value) => `${JSON.stringify(value)}\n${JSON.stringify(value, null, 2)}`)
      .join("\n"),
  fingerprints: async () => {
    const { fingerprint } = await loadSource("storage/fingerprints.ts");
    return (inputFile(0) as unknown[]).map((value) => fingerprint(value)).join("\n");
  },
  "context-identity": async () => {
    const { contextIdentity } = await loadSource("storage/fingerprints.ts");
    const { root, target, context } = inputFile(0);
    return JSON.stringify(contextIdentity(root, { id: target }, context));
  },
  "question-fingerprints": async () => {
    const { questionFingerprint } = await loadSource("storage/fingerprints.ts");
    const { parseQuestion } = await loadSource("config/validation.ts");
    return eachCase(input(0), ({ question, model, endpoint }: Asked) =>
      questionFingerprint(parseQuestion(question), model, endpoint),
    );
  },
  answers: async () => {
    const { parseAnswer } = await loadSource("providers/systemone/schemas.ts");
    return eachCase(input(0), (text: string) => parseAnswer(JSON.parse(text), input(1)));
  },
  "write-state": async () => {
    const { saveRunReport } = await loadSource("storage/RunReports.ts");
    const directory = inputs[0] ?? "";
    const cache = await store(`${directory}/cache`);
    for (const evaluation of input(1)) cache.save(evaluation);
    cache.saveBatch(input(2));
    const reports = join(process.cwd(), directory, "reports");
    const saved = saveRunReport(join(reports, "2026-01-02T03-04-05.678Z.json"), input(3), 2);
    return plain(`${JSON.stringify(saved)}\n${tree(directory)}`);
  },
  "interrupted-batch": async () => {
    const directory = inputs[0] ?? "";
    const cache = await store(directory);
    try {
      cache.saveBatch(input(1));
    } catch {
      return tree(directory);
    }
    throw new Error("The batch was saved");
  },
  "read-state": async () => {
    const cache = await store(inputs[0] ?? "");
    cache.recover();
    return eachCase(input(1), (item) => cache.find(item) ?? null);
  },
  "restore-state": async () => {
    const cache = await store(inputs[0] ?? "");
    const said = outcome(() => cache.lock()() ?? null);
    return `${said}\n${tree(inputs[0] ?? "")}`;
  },
  "lock-race": async () => {
    const [directory = "", result = "", done = "", start = "0"] = inputs;
    const { EvaluationStore } = await loadSource("storage/EvaluationStore.ts");
    const publish = (text: string) => {
      writeFileSync(`${result}.new`, text);
      renameSync(`${result}.new`, result);
    };
    while (Date.now() < Number(start)) {}
    try {
      const release = new EvaluationStore(directory).lock();
      publish(`locked\n${readFileSync(join(directory, "run.lock"), "utf8").trimEnd()}`);
      while (!existsSync(done)) await Bun.sleep(POLL_MS);
      release();
    } catch (error) {
      const { hint, message } = error as { hint?: string; message: string };
      publish(`${message}\n${hint ?? ""}`);
    }
    return "";
  },
};
