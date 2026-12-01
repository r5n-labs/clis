export type ArgType = "string" | "boolean" | "number";

export type ArgValue = string | boolean | number;

export type ArgDefinition = {
  type: ArgType;
  alias?: string;
  default?: ArgValue;
  description?: string;
  displayDefault?: string;
};

type ArgTypeMap = { string: string; boolean: boolean; number: number };

type Defaulted = { default: ArgValue };

type Simplify<T> = { [K in keyof T]: T[K] };

export type InferArgs<T extends Record<string, ArgDefinition>> = Simplify<
  { [K in keyof T as T[K] extends Defaulted ? K : never]: ArgTypeMap[T[K]["type"]] } & {
    [K in keyof T as T[K] extends Defaulted ? never : K]?: ArgTypeMap[T[K]["type"]];
  }
>;

export function args<const T extends Record<string, ArgDefinition>>(defs: T): T {
  return defs;
}
