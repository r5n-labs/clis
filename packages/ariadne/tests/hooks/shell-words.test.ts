import { describe, expect, test } from "bun:test";
import { runsAriApprove, skipsCommitHooks } from "../../src/services/hooks/shell-words";

describe("skipsCommitHooks", () => {
  test.each([
    ["git commit --no-verify -m wip", true],
    ["git commit --no-veri -m wip", true],
    ["git commit -n -m wip", true],
    ["git commit -anm wip", true],
    ["git -C repo commit -n", true],
    ["make && git commit -m x --no-verify", true],
    ["FOO=1 /usr/bin/git commit -n", true],
    ['git commit -m "-n"', false],
    ["git commit -mn", false],
    ["git commit --message --no-verify", false],
    ["git commit -m x -- --no-verify", false],
    ["git push --no-verify", false],
    ["echo 'git commit --no-verify'", false],
    ["sh -c 'git commit --no-verify -m x'", true],
    ['bash -lc "cd repo && git commit -n -m x"', true],
    ["$(command -v git) commit -n", true],
    ["GIT=git; $GIT commit --no-verify", true],
    ["bash <<'EOF'\ngit commit -n -m x\nEOF", true],
    ["git commit -m \"$(cat <<'EOF'\nfix: stop git commit --no-verify\nEOF\n)\"", false],
    ["cat <<'EOF' > notes.md\ngit commit -n\nEOF", false],
    ["git commit -m x", false],
  ])("%s -> %p", (command, expected) => {
    expect(skipsCommitHooks(command)).toBe(expected);
  });
});

describe("runsAriApprove", () => {
  test.each([
    ["ari approve my-task", true],
    ["cd src; ari --json approve my-task", true],
    ["bunx ariadne approve my-task", true],
    ["$(ari approve my-task)", true],
    ["ari show approve", false],
    ["echo 'ari approve my-task'", false],
    ["bash -c 'ari approve my-task'", true],
    ['sh -c "ari approve my-task"', true],
    ["zsh -lc 'cd src && ari approve my-task'", true],
    ["eval 'ari approve my-task'", true],
    ["$(command -v ari) approve my-task", true],
    ["`which ari` approve my-task", true],
    ['"$(which ari)" approve my-task', true],
    ['echo "$(ari approve my-task)"', true],
    ["ARI=ari; $ARI approve my-task", true],
    ["bash -c 'x=$(ari approve my-task)'", true],
    ["bash <<'EOF'\nari approve my-task\nEOF", true],
    ["cat <<EOF\n$(ari approve my-task)\nEOF", true],
    ["git commit -m \"$(cat <<'EOF'\ndocs: explain ari approve\nEOF\n)\"", false],
    ["cat <<'EOF' > notes.md\nari approve my-task\nEOF", false],
    ["bash -c 'echo \"ari approve my-task\"'", false],
    ["bash scripts/build.sh", false],
    ["ari next", false],
  ])("%s -> %p", (command, expected) => {
    expect(runsAriApprove(command)).toBe(expected);
  });
});
