import type { SuggestContext, Suggestion } from "@r5n/cli-core";
import { type RepositoryState, readRepositoryState } from "../services/repository-state";
import type { SisyphusConfig } from "../types";

const MAX_SUGGESTIONS = 3;

type Row = (state: RepositoryState, bin: string, version: string | undefined) => Suggestion[];

const brokenConfig: Row = (state, bin) =>
  state.config === "unreadable"
    ? [
        {
          command: `${bin} check`,
          reason: `The config at ${state.configPath} does not parse or match the schema; check names the problem`,
        },
      ]
    : [];

const interruptedRelease: Row = (state, bin) =>
  state.ledger === undefined
    ? []
    : [
        { command: `${bin} roll --resume`, reason: `An interrupted release is recorded in ${state.ledger}` },
        {
          command: `${bin} roll --abort`,
          reason: "Discards the interrupted release while nothing external has happened",
        },
      ];

const noRepository: Row = (state) =>
  state.git.kind === "none" ? [{ command: "git init", reason: "Sisyphus releases from Git commits" }] : [];

const belowProjectRoot: Row = (state) =>
  state.configuredRoot === undefined
    ? []
    : [
        {
          command: `cd ${state.configuredRoot}`,
          reason: "Sisyphus reads .sisyphus/config.json from the current directory",
        },
      ];

const notSetUp: Row = (state, bin) =>
  state.config === "missing" && state.configuredRoot === undefined
    ? [
        {
          command: state.setup === "single" ? `${bin} init --single` : `${bin} init`,
          reason: "Versioning is not set up here",
        },
      ]
    : [];

const pendingStones: Row = (state, bin) =>
  state.stones === undefined || state.stones === 0
    ? []
    : [
        {
          command: `${bin} check`,
          reason: `${state.stones} pending ${state.stones === 1 ? "stone: preview the versions it produces" : "stones: preview the versions they produce"}`,
        },
        { command: `${bin} roll --dry-run`, reason: "Check the release before rolling" },
      ];

const missingBaseline: Row = (state, bin) =>
  state.stones === 0 && state.baseline === "" && state.git.kind !== "none"
    ? [
        {
          command: `${bin} init`,
          reason:
            "Records HEAD as the release baseline that version --from-commits needs, once the repository has a commit",
        },
      ]
    : [];

const recordedBaseline: Row = (state, bin) =>
  state.stones === 0 && state.baseline !== undefined && state.baseline !== ""
    ? [
        { command: `${bin} version`, reason: "Record a change as a stone" },
        {
          command: `${bin} version --from-commits --dry-run`,
          reason: "Preview stones from conventional commits since the baseline",
        },
      ]
    : [];

const missingCi: Row = (state, bin) =>
  state.ci?.kind === "missing"
    ? [
        {
          command: `${bin} init --ci all --dry-run`,
          reason: "Preview workflows that create stones and release through a pull request",
        },
      ]
    : [];

const outdatedCi: Row = (state, bin, version) =>
  state.ci?.kind === "outdated"
    ? [
        {
          command: `${bin} init --ci ${state.ci.selection} --yes`,
          reason: `The workflows pin @r5n/sisyphus@${state.ci.pinned}; this is ${version}`,
        },
      ]
    : [];

const ROWS: readonly Row[] = [
  brokenConfig,
  interruptedRelease,
  noRepository,
  belowProjectRoot,
  notSetUp,
  pendingStones,
  missingBaseline,
  recordedBaseline,
  missingCi,
  outdatedCi,
];

export function suggestNextCommands(ctx: SuggestContext<SisyphusConfig>): Suggestion[] {
  const state = readRepositoryState({ config: ctx.config, cwd: ctx.cwd, env: process.env, version: ctx.cli.version });
  return ROWS.flatMap((row) => row(state, ctx.cli.bin, ctx.cli.version)).slice(0, MAX_SUGGESTIONS);
}
