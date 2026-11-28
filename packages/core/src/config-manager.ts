import fs from "node:fs";
import path from "node:path";
import { instance } from "banditypes";
import { deepMerge } from "./util";
import { updateJson } from "./util/json-format";

const JSON_INDENT = 2;
const configSchema = instance(Object);

export type ConfigManagerOptions<T> = { parse?(config: T): T; strict?: boolean };

export class ConfigManager<T extends object> {
  private config: T;
  private configPath: string;
  private defaultConfig: T;
  private loadError: unknown;
  private loadFailure: Error | undefined;

  constructor(filePath: string, defaultConfig: T, options: ConfigManagerOptions<T> = {}) {
    this.configPath = path.resolve(filePath);
    this.defaultConfig = defaultConfig;

    this.config = this.loadConfig(options);
  }

  public get path(): string {
    return this.configPath;
  }

  public get failure(): Error | undefined {
    return this.loadFailure;
  }

  public get<K extends keyof T>(key: K): T[K] {
    this.assertLoaded();
    return this.config[key];
  }

  public set<K extends keyof T>(key: K, value: T[K]): void {
    this.assertLoaded();
    this.config = { ...this.config, [key]: value };
    this.save();
  }

  public delete<K extends keyof T>(key: K): void {
    this.assertLoaded();
    delete this.config[key];
    this.save();
  }

  public exists(): boolean {
    return fs.existsSync(this.configPath);
  }

  public getAll(): T {
    this.assertLoaded();
    return structuredClone(this.config);
  }

  public save(configToSave?: T): void {
    this.assertLoaded();
    if (this.loadError) {
      throw new Error(`Cannot overwrite unreadable config at ${this.configPath}; repair the file and try again`, {
        cause: this.loadError,
      });
    }

    if (configToSave) {
      this.config = { ...configToSave };
    }

    this.ensureDirectoryExists();

    const savePath = this.exists() ? fs.realpathSync(this.configPath) : this.configPath;
    const temporaryPath = `${savePath}.${crypto.randomUUID()}.tmp`;
    try {
      const mode = this.exists() ? fs.statSync(this.configPath).mode : undefined;
      const content = this.exists()
        ? updateJson(fs.readFileSync(this.configPath, "utf-8"), this.config)
        : `${JSON.stringify(this.config, null, JSON_INDENT)}\n`;
      fs.writeFileSync(temporaryPath, content, { flag: "wx", mode });
      if (mode !== undefined) fs.chmodSync(temporaryPath, mode);
      fs.renameSync(temporaryPath, savePath);
    } catch (error) {
      throw new Error(`Failed to save config to ${this.configPath}`, { cause: error });
    } finally {
      fs.rmSync(temporaryPath, { force: true });
    }
  }

  private assertLoaded(): void {
    if (this.loadFailure) throw this.loadFailure;
  }

  private ensureDirectoryExists(): void {
    const dir = path.dirname(this.configPath);

    if (!fs.existsSync(dir)) {
      try {
        fs.mkdirSync(dir, { recursive: true });
      } catch (error) {
        throw new Error(`Failed to create config directory at ${dir}`, { cause: error });
      }
    }
  }

  private loadConfig({ parse, strict }: ConfigManagerOptions<T>): T {
    if (!strict && !fs.existsSync(this.configPath)) {
      return structuredClone(this.defaultConfig);
    }

    try {
      const fileContent = this.readConfigFile();
      if (fileContent === undefined) return structuredClone(this.defaultConfig);
      const value: unknown = JSON.parse(fileContent);
      if (Array.isArray(value)) throw new Error("Config must be an object");
      const merged = deepMerge<T>(structuredClone(this.defaultConfig), configSchema(value));

      return parse ? parse(merged) : merged;
    } catch (error) {
      if (strict) {
        const reason = error instanceof Error ? error.message : String(error);
        this.loadFailure = new Error(`Cannot read config at ${this.configPath}: ${reason}`, { cause: error });
        return structuredClone(this.defaultConfig);
      }
      this.loadError = error;
      console.warn(`Config file corrupted at ${this.configPath}. Using defaults.`);
      return structuredClone(this.defaultConfig);
    }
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
