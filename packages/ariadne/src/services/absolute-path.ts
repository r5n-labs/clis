import { delimiter, isAbsolute } from "node:path";

export type PathEnvironment = Record<string, string | undefined>;

export function absolutePathEnvironment(environment: PathEnvironment = process.env): PathEnvironment {
  const { PATH: path } = environment;
  return path === undefined ? {} : { PATH: path.split(delimiter).filter(isAbsolute).join(delimiter) };
}

export function withAbsolutePath(environment: PathEnvironment): PathEnvironment {
  return { ...environment, ...absolutePathEnvironment(environment) };
}

export function absoluteProgram(program: string, environment: PathEnvironment = process.env): string | null {
  if (isAbsolute(program)) return Bun.which(program);
  const path = absolutePathEnvironment(environment).PATH ?? "";
  return path.length === 0 ? null : Bun.which(program, { PATH: path });
}
