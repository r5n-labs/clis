import fs from "node:fs";
import path from "node:path";
import { instance } from "banditypes";
import { Exit } from "./exit";
import { log } from "./prompts";
import { stderrOutput } from "./runtime";
import { deepMerge } from "./util";
import { color } from "./util/color";
import { withFileLock } from "./util/file-lock";
import { followLinks } from "./util/follow-links";
import { updateJson } from "./util/json-format";

const JSON_INDENT = 2;
const CONFIG_ERROR_TAG = "ConfigError";
const configSchema = instance(Object);

export type ConfigManagerOptions<T> = { parse?(config: T): T; strict?: boolean };

type LoadedConfig<T> = { config: T; error?: unknown; failure?: Exit };

export class ConfigManager<T extends object> {
  private loaded: LoadedConfig<T> | undefined;
  private readonly configPath: string;
  private readonly defaultConfig: T;
  private readonly options: ConfigManagerOptions<T>;

  constructor(filePath: string, defaultConfig: T, options: ConfigManagerOptions<T> = {}) {
    this.configPath = path.resolve(filePath);
    this.defaultConfig = defaultConfig;
    this.options = options;
  }

  public get path(): string {
    return this.configPath;
  }

  public get failure(): Exit | undefined {
    return this.state().failure;
  }

  public get<K extends keyof T>(key: K): T[K] {
    return this.current()[key];
  }

  public set<K extends keyof T>(key: K, value: T[K]): void {
    const state = this.writable();
    this.update((stored) => ({ ...stored, [key]: value }));
    state.config = { ...state.config, [key]: value };
  }

  public delete<K extends keyof T>(key: K): void {
    const state = this.writable();
    this.update((stored) => {
      delete stored[key];
      return stored;
    });
    delete state.config[key];
  }

  public exists(): boolean {
    return fs.existsSync(this.configPath);
  }

  public getAll(): T {
    return structuredClone(this.current());
  }

  public save(configToSave?: T): void {
    const state = this.writable();
    if (configToSave) {
      state.config = { ...configToSave };
    }
    this.update(() => state.config);
  }

  private state(): LoadedConfig<T> {
    this.loaded ??= this.load();
    return this.loaded;
  }

  private current(): T {
    const { config, failure } = this.state();
    if (failure) throw failure;
    return config;
  }

  private writable(): LoadedConfig<T> {
    const state = this.state();
    if (state.failure) throw state.failure;
    if (state.error) throw this.unreadable(state.error);
    return state;
  }

  private unreadable(cause: unknown): Exit {
    return new Exit(
      `Cannot overwrite unreadable config at ${this.configPath}`,
      "Repair the file and try again",
      undefined,
      { cause, tag: CONFIG_ERROR_TAG },
    );
  }

  private readStored(): T {
    try {
      const fileContent = this.readConfigFile();
      if (fileContent === undefined) return structuredClone(this.defaultConfig);
      return deepMerge<T>(structuredClone(this.defaultConfig), parseObject(fileContent));
    } catch (error) {
      throw this.unreadable(error);
    }
  }

  private update(change: (stored: T) => T): void {
    try {
      const savePath = this.savePath();
      withFileLock(savePath, () => this.write(savePath, change(this.readStored())));
    } catch (error) {
      throw error instanceof Exit ? error : this.saveFailure(error);
    }
  }

  private savePath(): string {
    const target = this.exists() ? fs.realpathSync(this.configPath) : followLinks(this.configPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    return target;
  }

  private write(savePath: string, config: T): void {
    const temporaryPath = `${savePath}.${crypto.randomUUID()}.tmp`;
    try {
      const mode = this.exists() ? fs.statSync(this.configPath).mode : undefined;
      const content = this.exists()
        ? updateJson(fs.readFileSync(this.configPath, "utf-8"), config)
        : `${JSON.stringify(config, null, JSON_INDENT)}\n`;
      fs.writeFileSync(temporaryPath, content, { flag: "wx", mode });
      if (mode !== undefined) fs.chmodSync(temporaryPath, mode);
      fs.renameSync(temporaryPath, savePath);
    } finally {
      fs.rmSync(temporaryPath, { force: true });
    }
  }

  private saveFailure(cause: unknown): Exit {
    return new Exit(
      `Cannot save config at ${this.configPath}: ${reasonOf(cause)}`,
      `Check that ${path.dirname(this.configPath)} is writable and that no other process is saving the file`,
      undefined,
      { cause, tag: CONFIG_ERROR_TAG },
    );
  }

  private load(): LoadedConfig<T> {
    const { parse, strict } = this.options;
    try {
      const fileContent = this.readConfigFile();
      if (fileContent === undefined) return { config: structuredClone(this.defaultConfig) };
      const merged = deepMerge<T>(structuredClone(this.defaultConfig), parseObject(fileContent));

      return { config: parse ? parse(merged) : merged };
    } catch (error) {
      if (strict) return { config: structuredClone(this.defaultConfig), failure: this.loadFailure(error) };
      log.warn(color.yellow(`Config file corrupted at ${this.configPath}. Using defaults.`), {
        output: stderrOutput(),
      });
      return { config: structuredClone(this.defaultConfig), error };
    }
  }

  private loadFailure(cause: unknown): Exit {
    return new Exit(
      `Cannot read config at ${this.configPath}: ${reasonOf(cause)}`,
      "Repair the file and try again",
      undefined,
      { cause, tag: CONFIG_ERROR_TAG },
    );
  }

  private readConfigFile(): string | undefined {
    try {
      return fs.readFileSync(this.configPath, "utf-8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }
}

function parseObject(content: string): object {
  const value: unknown = JSON.parse(content);
  if (Array.isArray(value)) throw new Error("Config must be an object");
  return configSchema(value);
}

function reasonOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}
