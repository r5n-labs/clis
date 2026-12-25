import { createHash } from "node:crypto";
import fs from "node:fs";
import { basename, join, relative } from "node:path";
import { input, inputs, loadSource, type Query } from "./reference-kit";

type Entry = { directory: string; id: string; profile: string };
type ProcessCase = { ageSeconds: number; pid: string | null; ps: string; runner: string };
type HookCase = { env: string | null; script: string | null; settings: string[] };
type CleanupCase = { days: number; dryRun: boolean; extra: string[]; profiles: string[]; targets: string[] };
type Step = [action: string, subject: string, text?: string];

const RUNNER_LOCK = ".hydra.lock";
const NOW_MS = 1_700_000_000_000;
const MS_PER_SECOND = 1_000;
const EXECUTABLE_MODE = 0o755;
const MODE_BITS = 0o777;
const OCTAL_RADIX = 8;
const SHOWN_LENGTH = 200;
const DIGEST_LENGTH = 16;
const CREATED = 201;
const CREATED_AT = /"createdAt":\s*"[^"]*"/g;
const STAGING_SUFFIX = /(\.github-[\d.]+-)\w+/g;
const TOOLS_PATH = "/usr/bin:/bin";
const HOME_DIR = ".hydra";
const FLEET = ["keep", "others", "runners", "shared"];
const PREPARATIONS: ReadonlySet<string> = new Set(["pack", "put", "take"]);

const here = () => process.cwd();
const plain = (text: string) =>
  text.replaceAll(fs.realpathSync(here()), "<root>").replaceAll(here(), "<root>").replace(STAGING_SUFFIX, "$1<random>");

function tagged(error: unknown): string {
  const { _tag, hint, message } = error as { _tag?: string; hint?: string; message: string };
  return plain(JSON.stringify([_tag ?? "Error", message, hint ?? ""]));
}

function pathsBelow(directory: string): string[] {
  return fs
    .readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory() ? [path, ...pathsBelow(path)] : [path];
    })
    .sort();
}

function describePath(path: string): string {
  const stat = fs.lstatSync(path);
  const name = relative(here(), path);
  if (stat.isSymbolicLink()) return `link ${name} -> ${plain(fs.readlinkSync(path))}`;
  const mode = (stat.mode & MODE_BITS).toString(OCTAL_RADIX);
  if (stat.isDirectory()) return `${mode} ${name}/`;
  const text = plain(fs.readFileSync(path, "utf8"));
  const digest = createHash("sha256").update(text).digest("hex").slice(0, DIGEST_LENGTH);
  return `${mode} ${name} x${stat.nlink} ${text.length > SHOWN_LENGTH ? digest : JSON.stringify(text)}`;
}

function tree(...directories: string[]): string {
  return directories
    .filter((directory) => fs.existsSync(directory))
    .flatMap((directory) => pathsBelow(join(here(), directory)).map(describePath))
    .join("\n");
}

function takeText(path: string): string {
  const text = fs.existsSync(path) ? fs.readFileSync(path, "utf8") : "";
  fs.rmSync(path, { force: true });
  return plain(text);
}

function serveFiles() {
  return Bun.serve({
    fetch(request) {
      const { pathname, search } = new URL(request.url);
      fs.appendFileSync("requests", `${request.method} ${pathname}${search}\n`);
      const file = join("api", basename(pathname));
      if (!fs.existsSync(file)) return Response.json({ message: "Not Found" }, { status: 404 });
      return new Response(fs.readFileSync(file), { status: request.method === "POST" ? CREATED : 200 });
    },
    hostname: "127.0.0.1",
    port: 0,
  });
}

export const runnerQueries: Record<string, Query> = {
  cleanup: async () => {
    const { performCleanup } = await loadSource("providers/cleanup.ts");
    const { days, dryRun, extra, profiles, targets } = input(0) as CleanupCase;
    const directories = [...pathsOf("runners"), ...extra.map((path) => join(here(), path))];
    const report = await performCleanup({
      dryRun,
      entries: directories.map((directory) => ({ directory, id: basename(directory), profile: "main" })),
      now: NOW_MS,
      olderThanDays: days,
      profileDirectories: profiles.map((path) => join(here(), path)),
      sharedDir: join(here(), "shared"),
      targets,
    });
    return plain(`${JSON.stringify(report)}\n${FLEET.flatMap((top) => pathsBelow(join(here(), top))).join("\n")}`);
  },
  "hook-files": async () => {
    const { inspectJobHooks, resolveJobHooks, writeJobHooks } = await loadSource("providers/job-hooks.ts");
    const { env, script, settings } = input(0) as HookCase;
    const directory = join(here(), "r-1");
    fs.mkdirSync(join(directory, "hydra-hooks"), { recursive: true });
    if (env !== null) fs.writeFileSync(join(directory, ".env"), env.replaceAll("<root>", here()));
    if (script !== null) fs.writeFileSync(join(directory, "hydra-hooks/job-started.sh"), script);
    const lines: string[] = [];
    for (const text of settings) {
      const hooks = resolveJobHooks(JSON.parse(text));
      const before = await inspectJobHooks(directory, hooks);
      const sync = await writeJobHooks(directory, hooks);
      const after = await inspectJobHooks(directory, hooks);
      const states = [before, after].map((seen) => `${seen.states.started} ${seen.states.completed}`);
      lines.push(JSON.stringify([sync.envChanged, sync.scriptsChanged, ...states]), tree("r-1"));
    }
    return lines.join("\n");
  },
  "hook-scripts": async () => {
    const { resolveJobHooks } = await loadSource("providers/job-hooks.ts");
    const scripts = await loadSource("providers/job-hook-scripts.ts");
    const [kind = "", directory = "", settings = ""] = inputs;
    const hooks = resolveJobHooks(JSON.parse(settings));
    if (kind === "started") return scripts.renderDnsHook(hooks.dns);
    if (kind === "disabled") return scripts.renderDisabledHook();
    try {
      return scripts.renderCleanupHook(directory, hooks.workspaceCleanup);
    } catch (error) {
      return tagged(error);
    }
  },
  "log-helpers": async () => {
    const { formatFileSize, tailLines } = await loadSource("providers/log-files.ts");
    const { outputTail } = await loadSource("providers/subprocess.ts");
    const { sizes, tails, outputs } = input(0) as {
      outputs: [stderr: string, stdout: string][];
      sizes: number[];
      tails: [content: string, count: number][];
    };
    return [
      ...sizes.map((bytes) => formatFileSize(bytes)),
      ...tails.map(([content, count]) => JSON.stringify(tailLines(content, count))),
      ...outputs.map(([stderr, stdout]) => JSON.stringify(outputTail({ stderr, stdout }, ["s3cret"]) ?? null)),
    ].join("\n");
  },
  "process-states": async () => {
    const processes = await loadSource("providers/processes.ts");
    fs.mkdirSync("bin", { recursive: true });
    fs.writeFileSync("bin/ps", `#!/bin/sh\n/bin/cat '${join(here(), "ps.txt")}'\n`, { mode: EXECUTABLE_MODE });
    process.env.PATH = `${join(here(), "bin")}:${TOOLS_PATH}`;
    Date.now = () => NOW_MS;
    const lines: string[] = [];
    for (const { ageSeconds, pid, ps, runner } of input(0) as ProcessCase[]) {
      const directory = join(here(), runner);
      const pidFile = join(directory, ".pid");
      fs.rmSync(pidFile, { force: true });
      if (pid !== null) {
        fs.writeFileSync(pidFile, pid);
        const written = new Date(NOW_MS - ageSeconds * MS_PER_SECOND);
        fs.utimesSync(pidFile, written, written);
      }
      fs.writeFileSync(
        "ps.txt",
        ps.replaceAll("<stat> ", "").replaceAll("<real>", fs.realpathSync(here())).replaceAll("<root>", here()),
      );
      const list = await processes.processSnapshot();
      const state = await processes.pidFileState(directory, list, NOW_MS);
      const tracked = processes.readPidSync(directory);
      const groups = processes.ownedRunnerGroups(directory, list);
      const exited = processes.runnerProcessState(directory, tracked, list).kind === "stopped" && groups.length === 0;
      lines.push(JSON.stringify([state.kind, state.pid ?? 0, groups, processes.runsJob(directory, list), exited]));
    }
    return lines.join("\n");
  },
  provision: async () => {
    const { loadConfig } = await loadSource("config/load.ts");
    const { provisionRunners } = await loadSource("commands/provision.ts");
    const { createProvider } = await loadSource("providers/index.ts");
    const records = await loadSource("runner-records.ts");
    const server = serveFiles();
    process.env.PATH = `${join(here(), "bin")}:${TOOLS_PATH}`;
    process.env.HYDRA_GITHUB_API_URL = `http://127.0.0.1:${server.port}`;
    const write = process.stdout.write;
    process.stdout.write = () => true;
    const actions: Record<string, (subject: string, text: string) => Promise<unknown>> = {
      create: async (subject) => {
        const config = loadConfig(join(here(), HOME_DIR));
        const profile = config.get("profiles").main;
        const request = { concurrency: 1, config, count: Number(subject), profile, profileName: "main" };
        const { created, failed } = await provisionRunners(request);
        const [failure] = failed as { _tag: string; hint?: string; message: string }[];
        return failure ? [failure._tag, failure.message, failure.hint ?? ""] : created;
      },
      pack: async () => {
        const env = { COPYFILE_DISABLE: "1", PATH: TOOLS_PATH };
        await Bun.spawn(["tar", "czf", "release.tar.gz", "-C", "release", "."], { env }).exited;
      },
      put: async (subject, text) => {
        fs.mkdirSync(join(here(), subject, ".."), { recursive: true });
        fs.writeFileSync(subject, text.replaceAll("<root>", here()));
        return "ok";
      },
      remove: async (subject) => {
        const config = loadConfig(join(here(), HOME_DIR));
        const profile = config.get("profiles").main;
        const entry = config.get("runners").find(({ id }: Entry) => id === subject);
        records.assertRecordedDirectory(profile, entry);
        await records.setDesiredState(config, "main", [subject], "stopped");
        await createProvider(profile, config).remove([entry]);
        fs.rmSync(entry.directory, { force: true, recursive: true });
        await records.dropRunnerRecords(config, "main", [subject]);
        return "ok";
      },
      take: async (subject) => {
        fs.rmSync(subject, { force: true, recursive: true });
        return "ok";
      },
      update: async (subject) => {
        const config = loadConfig(join(here(), HOME_DIR));
        await createProvider(config.get("profiles").main, config).update([subject]);
        return "ok";
      },
    };
    const lines: string[] = [];
    for (const [action, subject, text = ""] of input(0) as Step[]) {
      const said = await actions[action]?.(subject, text).then(
        (result) => plain(JSON.stringify(result ?? null)),
        tagged,
      );
      if (PREPARATIONS.has(action)) continue;
      const config = fs.readFileSync(join(HOME_DIR, "config.json"), "utf8");
      const recorded = JSON.stringify(JSON.parse(plain(config).replace(CREATED_AT, '"createdAt":"<time>"')).runners);
      const calls = ["requests", "curl.calls", "config.calls"].map(takeText).join("");
      lines.push(`# ${action} ${subject}: ${said}`, calls + recorded, tree("runners", join(HOME_DIR, "shared")));
    }
    await server.stop(true);
    process.stdout.write = write;
    return lines.join("\n");
  },
  "runner-environments": async () => {
    const { runnerEnvironment } = await loadSource("providers/runner-process.ts");
    return JSON.stringify(Object.keys(runnerEnvironment(input(0)) ?? {}).sort());
  },
  "runner-lock-guard": async () => {
    const { breakStaleLock } = await loadSource("providers/runner-lock.ts");
    fs.writeFileSync(RUNNER_LOCK, inputs[0] ?? "");
    const { ino, mtimeNs } = fs.statSync(RUNNER_LOCK, { bigint: true });
    const guards: string[] = [];
    await breakStaleLock(RUNNER_LOCK, async () => {
      guards.push(...fs.readdirSync(".").filter((name) => name.includes(".break-")));
      return true;
    });
    return [ino, mtimeNs, ...guards].join(" ");
  },
  "runner-problems": async () => {
    const { notProvisioned, provisioningProblem } = await loadSource("providers/runner-process.ts");
    return (input(0) as string[])
      .map((id) => {
        const directory = join(here(), id);
        const problem = provisioningProblem(directory);
        return problem ? tagged(notProvisioned(id, directory, problem, "start")) : "none";
      })
      .join("\n");
  },
  "runner-registrations": async () => {
    const { readRunnerRegistration } = await loadSource("providers/runner-file.ts");
    const lines: string[] = [];
    for (const text of input(0) as string[]) {
      fs.writeFileSync(".runner", text);
      const { agentId, gitHubUrl, name } = await readRunnerRegistration(here());
      lines.push(JSON.stringify([agentId ?? null, gitHubUrl ?? null, name]));
    }
    return lines.join("\n");
  },
  "try-runner-lock": async () => {
    const { breakStaleLock, createExclusive, removeIfContent, abandonedHolder } =
      await loadSource("providers/runner-lock.ts");
    const token = `${process.pid}\nreference\n`;
    if (await createExclusive(RUNNER_LOCK, token)) {
      await removeIfContent(RUNNER_LOCK, token);
      return "taken";
    }
    return (await breakStaleLock(RUNNER_LOCK, abandonedHolder())) ? "broken" : "held";
  },
};

function pathsOf(directory: string): string[] {
  return fs
    .readdirSync(directory)
    .sort()
    .map((name) => join(here(), directory, name));
}
