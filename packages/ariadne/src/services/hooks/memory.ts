import { buildContext, renderContext } from "../context";
import { sleep } from "../sleep";

export async function taskContext(root: string, id: string): Promise<string> {
  return renderContext(await buildContext(root, { id }));
}

export async function consolidateMemory(root: string): Promise<void> {
  await sleep(root);
}
