import { expect, test } from "bun:test";

test.each([
  ["ssh", "git@example.invalid:fixture/repository.git"],
  ["https", "https://example.invalid/fixture/repository.git"],
])("the test preload keeps git away from %s remotes", async (transport, remote) => {
  const result = await Bun.$`git ls-remote ${remote}`.quiet().nothrow();

  expect(result.exitCode).not.toBe(0);
  expect(result.stderr.toString()).toContain(`transport '${transport}' not allowed`);
});
