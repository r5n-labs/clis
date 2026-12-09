export const NEW_TASK_COMMAND = 'ari task --new "<title>"';

export function startCommand(id: string): string {
  return `ari task ${id} --start`;
}

export function blockCommand(id: string): string {
  return `ari task ${id} --block <question>`;
}

export function answerCommand(id: string, answer = "<text>"): string {
  return `ari approve ${id} --answer ${answer}`;
}

export function acceptCommand(id: string): string {
  return `ari approve ${id} --contract --reason <text>`;
}
