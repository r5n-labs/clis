import { args, Exit, positionals } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { blockDocument, readyDocument, startDocument } from "../services/documents";
import { gitUserName } from "../services/repo";
import { snapshotAutomatically } from "../services/snapshots/save";
import { amendTask, approveStage, resolveTask } from "../services/workflow";
import { projectRoot, requireText } from "./shared";

const taskId = positionals({ id: { description: "Task id", required: true } });

export const ready = defineCommand({
  description: "Validate a draft contract and mark it ready",
  examples: ["ari ready add-profile-inheritance"],
  json: true,
  name: "ready",
  positionals: taskId,
  run: async (ctx) => {
    const result = await readyDocument(await projectRoot(), ctx.positionals.id);
    ctx.output.result(result, ({ id }) => `Task "${id}" is ready; run 'ari start ${id}'`);
  },
});

export const start = defineCommand({
  description: "Start a ready task in this worktree, or adopt one that no worktree holds",
  examples: ["ari start add-profile-inheritance"],
  json: true,
  name: "start",
  positionals: taskId,
  run: async (ctx) => {
    const result = await startDocument(await projectRoot(), ctx.positionals.id);
    ctx.output.result(
      result,
      ({ id, instruction, stage }) =>
        `Task "${id}" is active at stage ${stage}\n${instruction}\nThen: ari check, ari done`,
    );
  },
});

export const amend = defineCommand({
  args: args({
    onto: { description: "Move the base to the merge base of HEAD and this ref", type: "string" },
    reason: { description: "Why the contract or locked files changed", type: "string" },
  }),
  description: "Accept a changed contract: re-freeze its hashes and withdraw the stage's approvals",
  examples: ['ari amend add-profile-inheritance --reason "Widen scope to the loader"'],
  json: true,
  name: "amend",
  positionals: taskId,
  run: async (ctx) => {
    const reason = requireText(ctx.args.reason, "--reason", `ari amend ${ctx.positionals.id} --reason <text>`);
    const task = await amendTask(await projectRoot(), ctx.positionals.id, reason, { onto: ctx.args.onto });
    const result = { base: task.record.base, id: task.contract.id, reason, status: task.record.status };
    ctx.output.result(result, ({ id }) => `Task "${id}" amended`);
  },
});

export const block = defineCommand({
  args: args({ reason: { description: "The question for a human", type: "string" } }),
  description: "Block the active task with a question for a human",
  examples: ['ari block add-profile-inheritance --reason "Should child profiles inherit secrets?"'],
  json: true,
  name: "block",
  positionals: taskId,
  run: async (ctx) => {
    const reason = requireText(ctx.args.reason, "--reason", `ari block ${ctx.positionals.id} --reason <question>`);
    const result = await blockDocument(await projectRoot(), ctx.positionals.id, reason);
    ctx.output.result(
      result,
      ({ id }) => `Task "${id}" is blocked; a human answers with 'ari resolve ${id} --answer <text>'`,
    );
  },
});

export const resolve = defineCommand({
  args: args({ answer: { description: "The answer to the task's question", type: "string" } }),
  description: "Answer a blocked task's question, record it as a decision and resume the task",
  examples: ['ari resolve add-profile-inheritance --answer "No; secrets stay per profile"'],
  json: true,
  name: "resolve",
  positionals: taskId,
  run: async (ctx) => {
    const answer = requireText(ctx.args.answer, "--answer", `ari resolve ${ctx.positionals.id} --answer <text>`);
    const resolved = await resolveTask(await projectRoot(), ctx.positionals.id, answer);
    const { contract, record } = resolved.task;
    const result = { id: contract.id, knowledgeId: resolved.knowledgeId, status: record.status };
    ctx.output.result(
      result,
      ({ id, knowledgeId }) => `Task "${id}" is active again; decision ${knowledgeId} recorded`,
    );
  },
});

export const approve = defineCommand({
  description: "Record a human approval for the task's current stage (as git user.name)",
  examples: ["ari approve add-profile-inheritance"],
  json: true,
  name: "approve",
  positionals: taskId,
  run: async (ctx) => {
    const root = await projectRoot();
    const by = await gitUserName(root);
    if (by === null) throw new Exit("git user.name is not set", "Run 'git config user.name \"<your name>\"'");
    const task = await approveStage(root, ctx.positionals.id, by);
    const approval = task.record.approvals.at(-1);
    const saved = await snapshotAutomatically(root, task.contract.id, "approve");
    if (saved.warning !== null) process.stderr.write(`${saved.warning}\n`);
    const result = {
      by,
      id: task.contract.id,
      stage: approval?.stage ?? null,
      ...(saved.id === null ? {} : { snapshot: saved.id }),
    };
    ctx.output.result(result, ({ id, snapshot, stage }) => {
      const approved = `Approved stage ${stage ?? "unknown"} of "${id}" as ${by}`;
      return snapshot === undefined ? approved : `${approved}\nSnapshot ${snapshot} saved`;
    });
  },
});
