import { array, banditype, object, string, unknown } from "banditypes";
import { AppleContainerError, type ContainerTool } from "./tool";

export type ContainerState = "running" | "stopped" | "stopping" | "unknown";

export type ContainerEntry = {
  id: string;
  labels: Readonly<Record<string, string>>;
  mounts: readonly MountEntry[];
  networks: readonly string[];
  publishedPorts: number;
  publishedSockets: number;
  ssh: boolean;
  started: boolean;
  state: ContainerState;
  unread: readonly string[];
  virtualization: boolean;
};

export type MountEntry = { destination: string; tmpfs: boolean };

export type NetworkEntry = { labels: Readonly<Record<string, string>>; name: string; subnet: string | undefined };

export type ToolVersions = { cli: string | undefined; services: string | undefined };

const STATES: readonly ContainerState[] = ["running", "stopped", "stopping", "unknown"];
const CLI_APP = "container";
const SERVICES_APP = "container-apiserver";
const SERVICES_VERSION = /(?:^|\s)version\s+(\S+)/;
const SAFETY_FIELDS = ["mounts", "networks", "publishedPorts", "publishedSockets", "ssh", "virtualization"] as const;

const text = banditype((value) => (typeof value === "string" ? value : undefined));
const flag = banditype((value) => (typeof value === "boolean" ? value : undefined));
const list = banditype((value) => (Array.isArray(value) ? (value as unknown[]) : undefined));
const labels = banditype((value) => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
});
const attachment = object({ network: text });
const mount = object({
  destination: text,
  type: banditype((value) => typeof value === "object" && value !== null && Object.hasOwn(value, "tmpfs")),
});

const configurationSchema = object({
  id: string(),
  labels,
  mounts: list,
  networks: list,
  publishedPorts: list,
  publishedSockets: list,
  ssh: flag,
  virtualization: flag,
});
const statusSchema = object({ networks: list, startedDate: unknown(), state: text });
const containerSchema = object({ configuration: configurationSchema, networks: list, status: unknown() });
const subnetOf = banditype((value) => safely(() => object({ ipv4Subnet: text })(value))?.ipv4Subnet);
const networkSchema = object({
  configuration: object({ ipv4Subnet: text, labels, name: text }),
  id: text,
  status: subnetOf,
});
const versionSchema = array(object({ appName: text, version: text }));

export async function readContainers(tool: ContainerTool): Promise<ContainerEntry[]> {
  const output = await tool.run("list", "containers", ["list", "--all", "--format", "json"]);
  return parseJson(output.stdout, "list", "containers", (value) => array(containerSchema)(value).map(toContainer));
}

export async function readNetworks(tool: ContainerTool): Promise<NetworkEntry[]> {
  const output = await tool.run("list", "networks", ["network", "list", "--format", "json"]);
  return parseJson(output.stdout, "list", "networks", (value) =>
    array(networkSchema)(value).flatMap((entry) => {
      const name = entry.configuration.name ?? entry.id;
      if (!name) return [];
      return [{ labels: entry.configuration.labels, name, subnet: entry.configuration.ipv4Subnet ?? entry.status }];
    }),
  );
}

export async function readVersions(tool: ContainerTool): Promise<ToolVersions> {
  const output = await tool.run("read the version of", "Apple container", ["system", "version", "--format", "json"]);
  return parseJson(output.stdout, "read the version of", "Apple container", (value) => {
    const entries = versionSchema(value);
    const cli = entries.find((entry) => entry.appName === CLI_APP)?.version;
    const services = entries.find((entry) => entry.appName === SERVICES_APP)?.version;
    return { cli, services: services === undefined ? undefined : (SERVICES_VERSION.exec(services)?.[1] ?? services) };
  });
}

function toContainer(entry: ReturnType<typeof containerSchema>): ContainerEntry {
  const { configuration } = entry;
  const status = statusOf(entry.status, entry.networks ?? []);
  const attached = [...(configuration.networks ?? []), ...status.networks].flatMap((item) => {
    const network = safely(() => attachment(item).network);
    return network ? [network] : [];
  });
  return {
    id: configuration.id,
    labels: configuration.labels,
    mounts: (configuration.mounts ?? []).map((item) => {
      const parsed = safely(() => mount(item));
      return { destination: parsed?.destination ?? "", tmpfs: parsed?.type ?? false };
    }),
    networks: [...new Set(attached)],
    publishedPorts: configuration.publishedPorts?.length ?? 0,
    publishedSockets: configuration.publishedSockets?.length ?? 0,
    ssh: configuration.ssh ?? false,
    started: status.started,
    state: status.state,
    unread: SAFETY_FIELDS.filter((field) => configuration[field] === undefined),
    virtualization: configuration.virtualization ?? false,
  };
}

function statusOf(value: unknown, legacyNetworks: unknown[]) {
  if (typeof value === "string") return { networks: legacyNetworks, started: false, state: containerState(value) };
  const status = safely(() => statusSchema(value));
  return {
    networks: status?.networks ?? [],
    started: status?.startedDate !== undefined && status?.startedDate !== null,
    state: containerState(status?.state),
  };
}

function containerState(value: string | undefined): ContainerState {
  return STATES.find((state) => state === value) ?? "unknown";
}

function safely<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

function parseJson<T>(stdout: string, operation: string, target: string, parse: (value: unknown) => T): T {
  try {
    return parse(JSON.parse(stdout));
  } catch (cause) {
    throw new AppleContainerError("failed", operation, target, "container printed JSON in an unexpected shape", {
      cause,
    });
  }
}
