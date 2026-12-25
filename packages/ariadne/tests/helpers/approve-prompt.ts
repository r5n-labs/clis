import type { AriResult } from "./cli";
import type { TestRepo } from "./git-repo";
import { spawnInTerminal } from "./terminal";

export type WaitingApproval = { shown: string; type: (text: string) => Promise<AriResult> };

export const CHOICES = "[y/N] ";

export function unwrapped(text: string): string {
  return text.replace(/\s/g, "");
}

export async function approvalAtPrompt(
  repo: TestRepo,
  args: readonly string[],
  prompt: string = CHOICES,
  env: Record<string, string> = {},
): Promise<WaitingApproval> {
  const child = spawnInTerminal(repo, args, env);
  const stdout = new Response(child.stdout).text();
  const reader = child.stderr.getReader();
  const decoder = new TextDecoder();
  let stderr = "";
  while (!stderr.includes(prompt)) {
    const chunk = await reader.read();
    if (chunk.done) {
      const exitCode = await child.exited;
      throw new Error(`ari ${args.join(" ")} exited ${exitCode} before it asked: ${stderr}${await stdout}`);
    }
    stderr += decoder.decode(chunk.value, { stream: true });
  }
  const shown = stderr;
  const type = async (text: string): Promise<AriResult> => {
    child.stdin.write(text);
    await child.stdin.end();
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      stderr += decoder.decode(chunk.value, { stream: true });
    }
    return { exitCode: await child.exited, stderr: stderr + decoder.decode(), stdout: await stdout };
  };
  return { shown, type };
}
