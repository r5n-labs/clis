export type GitEnvironment = Record<string, string | undefined>;

const LOCATION_VARIABLES = [
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_COMMON_DIR",
  "GIT_DIR",
  "GIT_INDEX_FILE",
  "GIT_OBJECT_DIRECTORY",
  "GIT_PREFIX",
  "GIT_WORK_TREE",
];

export const DETACHED_GIT_ENVIRONMENT: GitEnvironment = Object.fromEntries(
  LOCATION_VARIABLES.map((name) => [name, undefined]),
);
