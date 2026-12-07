import { delimiter, isAbsolute } from "node:path";

export type PathEnvironment = Record<string, string | undefined>;

export function absolutePathEnvironment(environment: PathEnvironment = process.env): PathEnvironment {
  const { PATH: path } = environment;
  return path === undefined ? {} : { PATH: path.split(delimiter).filter(isAbsolute).join(delimiter) };
}

export function whichAbsolute(name: string, environment: PathEnvironment = process.env): string | null {
  const { PATH: path } = absolutePathEnvironment(environment);
  return path === undefined || path === "" ? null : Bun.which(name, { PATH: path });
}

export function withAbsolutePath(environment: PathEnvironment): PathEnvironment {
  return { ...environment, ...absolutePathEnvironment(environment) };
}
