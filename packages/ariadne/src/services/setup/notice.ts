import { SETUP_PROMPT } from "./settings";

const NOTICE = [
  `ari setup starts Claude Code in manual permission mode and runs ${SETUP_PROMPT} in it.`,
  "Use it only for a repository that you already trust: once you trust the folder, Claude Code runs the project's hooks and settings.",
  'The folder trust dialog defaults to "No, exit"; answer it yourself.',
  "The session runs the repository's install and test code with your environment, and sends repository text and command output to the model provider.",
  `If Claude Code says ${SETUP_PROMPT} is unknown, run 'ari doctor'.`,
  "When the session ends, ari lists what changed in .ari/, the skills, the settings and the git hooks.",
];

export function noticeText(): string {
  return `${NOTICE.join("\n")}\n`;
}
