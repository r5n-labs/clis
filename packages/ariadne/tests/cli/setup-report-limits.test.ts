import { describe, expect, test } from "bun:test";
import { chmodSync, closeSync, mkdirSync, openSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { perTestRepo } from "../helpers/git-repo";
import { afterSession, setupRepo } from "../helpers/setup-session";

const NOTES = 2100;
const HOOK = "printf '#!/bin/sh\\n' > .git/hooks/post-commit";
const MEBIBYTE = 1024 * 1024;
const LARGE_FILES = 3;
const LARGE_FILE_BYTES = 12 * MEBIBYTE;
const PIPE_RELEASE_MS = 10_000;
const PIPE_RETRY_MS = 250;
const NO_ACCESS = 0o000;
const OWNER_ACCESS = 0o700;
const OWNER_FILE = 0o600;
const ordinary = process.getuid?.() === 0 ? test.skip : test;

const repo = perTestRepo(setupRepo);

function fillKnowledge(count: number): void {
  mkdirSync(join(repo.root, ".ari", "knowledge"), { recursive: true });
  for (let index = 0; index < count; index++) repo.write(`.ari/knowledge/n${index}.md`, "");
}

async function withPipe(path: string, run: () => Promise<void>): Promise<void> {
  expect(Bun.spawnSync(["mkfifo", path]).exitCode).toBe(0);
  let released = false;
  let retry: ReturnType<typeof setInterval> | undefined;
  const release = (): void => {
    released = true;
    closeSync(openSync(path, "r+"));
  };
  const first = setTimeout(() => {
    release();
    retry = setInterval(release, PIPE_RETRY_MS);
  }, PIPE_RELEASE_MS);
  try {
    await run();
  } finally {
    clearTimeout(first);
    clearInterval(retry);
  }
  expect(released).toBe(false);
}

describe("the report never says that nothing changed when it could not compare", () => {
  test("after a session that left git unable to answer, and it still lists the rows it has", async () => {
    const { lines, stdout } = await afterSession(repo, "printf '\\n' >> AGENTS.md\nprintf '[broken\\n' >> .git/config");

    expect(lines).toContain("changed AGENTS.md");
    expect(lines).toContain("changed .git/config");
    expect(stdout).toContain("warning: ari could not");
    expect(stdout).not.toContain("No change");
  });

  test("when git fails for a reason that no watched file shows", async () => {
    const { stdout } = await afterSession(repo, "printf '[broken\\n' >> \"$GIT_CONFIG_GLOBAL\"");

    expect(stdout).toContain("warning: ari could not tell where git runs its hooks from");
    expect(stdout).not.toContain("No change");
  });

  test("and lists a row without its git-ignored mark when only that question failed", async () => {
    const { lines, stdout } = await afterSession(
      repo,
      "printf '[core]\\n\\texcludesFile = %s\\n' \"$PWD/.git\" >> \"$GIT_CONFIG_GLOBAL\"\nprintf '{}' > .mcp.json",
    );

    expect(lines).toContain("added .mcp.json");
    expect(stdout).toContain("warning: ari could not tell which files git ignores");
  });

  test("for a directory that was already too large before the session started", async () => {
    fillKnowledge(NOTES);

    const { stdout } = await afterSession(repo, "exit 0");

    expect(stdout).toMatch(/\d+ paths were not compared/);
    expect(stdout).toContain("not compared in: .ari/knowledge");
    expect(stdout).not.toContain("No change");
  });

  ordinary("for a path that it could not read before the session, and could not read after it either", async () => {
    repo.write(".ari/x/secret", "one");
    chmodSync(join(repo.root, ".ari/x/secret"), NO_ACCESS);
    try {
      const { stdout } = await afterSession(
        repo,
        "chmod 600 .ari/x/secret\nprintf 'two' > .ari/x/secret\nchmod 000 .ari/x/secret",
      );

      expect(stdout).toContain("not compared in: .ari/x/secret (1)");
      expect(stdout).not.toContain("No change");
    } finally {
      chmodSync(join(repo.root, ".ari/x/secret"), OWNER_FILE);
    }
  });

  ordinary("for a directory that it could not read, whose contents changed", async () => {
    repo.write(".ari/y/child", "one");
    chmodSync(join(repo.root, ".ari/y"), NO_ACCESS);
    try {
      const { stdout } = await afterSession(repo, "chmod 755 .ari/y\nprintf 'two' > .ari/y/child\nchmod 000 .ari/y");

      expect(stdout).toContain("not compared in: .ari/y (1)");
      expect(stdout).not.toContain("No change");
    } finally {
      chmodSync(join(repo.root, ".ari/y"), OWNER_ACCESS);
    }
  });

  ordinary("for a file that the session replaced with another that it could not read", async () => {
    repo.write(".mcp.json", "{}");
    chmodSync(join(repo.root, ".mcp.json"), NO_ACCESS);
    try {
      const { stdout } = await afterSession(
        repo,
        `rm .mcp.json\nprintf '%s' '{"mcpServers":{}}' > .mcp.json\nchmod 000 .mcp.json`,
      );

      expect(stdout).toContain("not compared in: .mcp.json (1)");
      expect(stdout).not.toContain("No change");
    } finally {
      chmodSync(join(repo.root, ".mcp.json"), OWNER_FILE);
    }
  });
});

describe("the report keeps what matters visible when a directory floods it", () => {
  test("by listing each watched place on its own, the git hooks and settings first", async () => {
    const { lines } = await afterSession(
      repo,
      [
        "mkdir -p .ari/knowledge",
        'i=0\nwhile [ $i -lt 150 ]; do : > ".ari/knowledge/n$i.md"; i=$((i+1)); done',
        HOOK,
        "printf '\\n' >> .claude/settings.json",
        "printf '{}' > .mcp.json",
        "printf '\\n' >> AGENTS.md",
      ].join("\n"),
    );

    for (const row of ["added .git/hooks/post-commit", "changed .claude/settings.json", "added .mcp.json"]) {
      expect(lines).toContain(row);
    }
    expect(lines).toContain("changed AGENTS.md");
    expect(lines).toContain("and 100 more changes under .ari");
    expect(lines.indexOf("added .git/hooks/post-commit")).toBeLessThan(
      lines.findIndex((line) => line.startsWith("added .ari/knowledge/")),
    );
  });

  test("by giving each watched place its own budget of paths, whatever fills .ari", async () => {
    fillKnowledge(NOTES);

    const { lines, stdout } = await afterSession(repo, `${HOOK}\nprintf '\\n' >> AGENTS.md\nprintf '{}' > .mcp.json`);

    for (const row of ["added .git/hooks/post-commit", "changed AGENTS.md", "added .mcp.json"]) {
      expect(lines).toContain(row);
    }
    expect(stdout).toContain("not compared in: .ari/knowledge");
  });

  test("and of bytes", async () => {
    mkdirSync(join(repo.root, ".ari", "knowledge"), { recursive: true });
    for (let index = 0; index < LARGE_FILES; index++) {
      writeFileSync(join(repo.root, ".ari", "knowledge", `big${index}.bin`), Buffer.alloc(LARGE_FILE_BYTES, index));
    }

    const { lines, stdout } = await afterSession(repo, HOOK);

    expect(lines).toContain("added .git/hooks/post-commit");
    expect(stdout).toContain("not compared in: .ari/knowledge (1)");
  });
});

describe("the report reads nothing that is not a regular file inside the repository", () => {
  test("not a settings file that is a pipe", async () => {
    await withPipe(join(repo.root, ".claude", "settings.local.json"), async () => {
      const { stdout } = await afterSession(repo, "exit 0");

      expect(stdout).toContain("Claude Code exited with code 0");
    });
  });

  test("not the settings file that decides whether the hooks are installed", async () => {
    rmSync(join(repo.root, ".claude", "settings.json"));
    await withPipe(join(repo.root, ".claude", "settings.json"), async () => {
      const { stderr } = await afterSession(repo, "exit 0");

      expect(stderr).toContain(".claude/settings.json cannot be read as JSON");
    });
  });

  test("not a file that CLAUDE.md imports from outside the repository", async () => {
    repo.write("CLAUDE.md", "See @../outside-pipe\n");
    await withPipe(join(repo.parent, "outside-pipe"), async () => {
      const { stderr } = await afterSession(repo, "exit 0");

      expect(stderr).toContain("warning: CLAUDE.md does not import AGENTS.md");
    });
  });
});
