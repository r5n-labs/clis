import type { GitHubClient } from "../client";
import { createScaleSetAdmin } from "./admin";
import { guardId, guardName } from "./guards";
import { createServiceHttp, decodeBody, requestFailure, ScaleSetApiError, type ServiceHttpOptions } from "./http";
import {
  jitRunnerSchema,
  listSchema,
  runnerGroupSchema,
  runnerSchema,
  scaleSetSchema,
  secretJitConfig,
} from "./schemas";
import {
  createServiceCaller,
  RUNNER_ENDPOINT,
  RUNNER_GROUP_ENDPOINT,
  SCALE_SET_ENDPOINT,
  type ServiceAnswer,
} from "./service";
import { openScaleSetSession, type ScaleSetSession } from "./session";
import type {
  EnsuredScaleSet,
  JitRunner,
  JitRunnerSetting,
  RunnerRemoval,
  RunnerScaleSet,
  ScaleSetDeletion,
  ScaleSetRunner,
  ScaleSetRunnerGroup,
  ScaleSetSpec,
} from "./types";

export type ScaleSetClientOptions = {
  apiUrl: string;
  github: GitHubClient;
  http?: ServiceHttpOptions;
  now?: () => number;
  url: string;
};

export type ScaleSetClient = {
  createScaleSet(spec: ScaleSetSpec): Promise<RunnerScaleSet>;
  deleteScaleSet(scaleSetId: number): Promise<ScaleSetDeletion>;
  ensureScaleSet(spec: ScaleSetSpec): Promise<EnsuredScaleSet>;
  findRunnerByName(name: string): Promise<ScaleSetRunner | undefined>;
  generateJitConfig(scaleSetId: number, setting: JitRunnerSetting): Promise<JitRunner>;
  getRunner(runnerId: number): Promise<ScaleSetRunner | undefined>;
  getRunnerGroup(name: string): Promise<ScaleSetRunnerGroup>;
  getScaleSet(runnerGroupId: number, name: string): Promise<RunnerScaleSet | undefined>;
  getScaleSetById(scaleSetId: number): Promise<RunnerScaleSet | undefined>;
  listScaleSets(runnerGroupId: number): Promise<RunnerScaleSet[]>;
  openSession(scaleSetId: number, ownerName: string, signal?: AbortSignal): Promise<ScaleSetSession>;
  removeRunner(runnerId: number): Promise<RunnerRemoval>;
};

const HTTP_OK = 200;
const HTTP_NO_CONTENT = 204;
const HTTP_NOT_FOUND = 404;
const SYSTEM_LABEL = "System";
const DEFAULT_WORK_FOLDER = "_work";

export function sameLabels(scaleSet: RunnerScaleSet, labels: readonly string[]): boolean {
  const normalise = (names: readonly string[]): string =>
    [...new Set(names.map((name) => name.toLowerCase()))].sort().join("\n");
  return normalise(scaleSet.labels.map((label) => label.name)) === normalise(labels);
}

export function createScaleSetClient({ apiUrl, github, http, now, url }: ScaleSetClientOptions): ScaleSetClient {
  const transport = createServiceHttp(http);
  const service = createServiceCaller(createScaleSetAdmin({ apiUrl, github, http: transport, now, url }), transport);

  function only<T>(answer: ServiceAnswer, items: T[], what: string): T | undefined {
    if (items.length <= 1) return items[0];
    throw requestFailure(answer.request, answer.response.status, "response", `found ${items.length} ${what}`);
  }

  function guardSpec({ labels, name, runnerGroupId }: ScaleSetSpec): void {
    guardId(runnerGroupId, "The runner group id");
    guardName(name, "The scale set name");
    for (const label of labels) guardName(label, "A scale set label");
  }

  async function createScaleSet(spec: ScaleSetSpec) {
    guardSpec(spec);
    const { disableUpdate = true, labels, name, runnerGroupId } = spec;
    const names = labels.length > 0 ? labels : [name];
    const answer = await service.call({
      body: {
        labels: names.map((label) => ({ name: label, type: SYSTEM_LABEL })),
        name,
        RunnerSetting: disableUpdate ? { disableUpdate } : {},
        runnerGroupId,
      },
      expect: [HTTP_OK],
      method: "POST",
      operation: `Create the scale set ${name} in runner group ${runnerGroupId}`,
      path: SCALE_SET_ENDPOINT,
    });
    return decodeBody(answer.request, answer.response, scaleSetSchema);
  }

  async function getScaleSet(runnerGroupId: number, name: string): Promise<RunnerScaleSet | undefined> {
    guardId(runnerGroupId, "The runner group id");
    guardName(name, "The scale set name");
    const answer = await service.call({
      expect: [HTTP_OK],
      method: "GET",
      operation: `Read the scale set ${name} in runner group ${runnerGroupId}`,
      path: SCALE_SET_ENDPOINT,
      query: { name, runnerGroupId: String(runnerGroupId) },
    });
    return only(answer, decodeBody(answer.request, answer.response, listSchema(scaleSetSchema)), "scale sets");
  }

  return {
    createScaleSet,

    async deleteScaleSet(scaleSetId: number): Promise<ScaleSetDeletion> {
      guardId(scaleSetId, "The scale set id");
      const { response } = await service.call({
        expect: [HTTP_NO_CONTENT, HTTP_NOT_FOUND],
        method: "DELETE",
        operation: `Delete scale set ${scaleSetId}`,
        path: `${SCALE_SET_ENDPOINT}/${scaleSetId}`,
      });
      return response.status === HTTP_NOT_FOUND ? "gone" : "deleted";
    },

    async ensureScaleSet(spec: ScaleSetSpec): Promise<EnsuredScaleSet> {
      guardSpec(spec);
      const existing = await getScaleSet(spec.runnerGroupId, spec.name);
      const scaleSet = existing ?? (await createScaleSet(spec));
      const labels = spec.labels.length > 0 ? spec.labels : [spec.name];
      return { created: existing === undefined, labelsMatch: sameLabels(scaleSet, labels), scaleSet };
    },

    async findRunnerByName(name: string): Promise<ScaleSetRunner | undefined> {
      guardName(name, "The runner name");
      const answer = await service.call({
        expect: [HTTP_OK],
        method: "GET",
        operation: `Find the runner ${name}`,
        path: RUNNER_ENDPOINT,
        query: { agentName: name },
      });
      return only(answer, decodeBody(answer.request, answer.response, listSchema(runnerSchema)), "runners");
    },

    async generateJitConfig(scaleSetId: number, { name, workFolder = DEFAULT_WORK_FOLDER }: JitRunnerSetting) {
      guardId(scaleSetId, "The scale set id");
      guardName(name, "The runner name");
      guardName(workFolder, "The work folder");
      const answer = await service.call({
        body: { name, workFolder },
        expect: [HTTP_OK],
        method: "POST",
        operation: `Generate a just-in-time configuration for runner ${name} in scale set ${scaleSetId}`,
        path: `${SCALE_SET_ENDPOINT}/${scaleSetId}/generatejitconfig`,
      });
      const jit = decodeBody(answer.request, answer.response, jitRunnerSchema);
      return { jitConfig: secretJitConfig(jit.encodedJITConfig), runner: jit.runner } satisfies JitRunner;
    },

    async getRunner(runnerId: number): Promise<ScaleSetRunner | undefined> {
      guardId(runnerId, "The runner id");
      const answer = await service.call({
        expect: [HTTP_OK, HTTP_NOT_FOUND],
        method: "GET",
        operation: `Read runner ${runnerId}`,
        path: `${RUNNER_ENDPOINT}/${runnerId}`,
      });
      return answer.response.status === HTTP_NOT_FOUND
        ? undefined
        : decodeBody(answer.request, answer.response, runnerSchema);
    },

    async getRunnerGroup(name: string): Promise<ScaleSetRunnerGroup> {
      guardName(name, "The runner group name");
      const answer = await service.call({
        expect: [HTTP_OK],
        method: "GET",
        operation: `Read the runner group ${name}`,
        path: RUNNER_GROUP_ENDPOINT,
        query: { groupName: name },
      });
      const group = only(answer, decodeBody(answer.request, answer.response, listSchema(runnerGroupSchema)), "groups");
      if (group) return group;
      throw requestFailure(answer.request, answer.response.status, "not-found", `no runner group is named ${name}`);
    },

    getScaleSet,

    async getScaleSetById(scaleSetId: number): Promise<RunnerScaleSet | undefined> {
      guardId(scaleSetId, "The scale set id");
      const answer = await service.call({
        expect: [HTTP_OK, HTTP_NOT_FOUND],
        method: "GET",
        operation: `Read scale set ${scaleSetId}`,
        path: `${SCALE_SET_ENDPOINT}/${scaleSetId}`,
      });
      return answer.response.status === HTTP_NOT_FOUND
        ? undefined
        : decodeBody(answer.request, answer.response, scaleSetSchema);
    },

    async listScaleSets(runnerGroupId: number): Promise<RunnerScaleSet[]> {
      guardId(runnerGroupId, "The runner group id");
      const answer = await service.call({
        expect: [HTTP_OK],
        method: "GET",
        operation: `List the scale sets in runner group ${runnerGroupId}`,
        path: SCALE_SET_ENDPOINT,
        query: { runnerGroupId: String(runnerGroupId) },
      });
      return decodeBody(answer.request, answer.response, listSchema(scaleSetSchema));
    },

    async openSession(scaleSetId: number, ownerName: string, signal?: AbortSignal): Promise<ScaleSetSession> {
      return openScaleSetSession(service, scaleSetId, ownerName, signal);
    },

    async removeRunner(runnerId: number): Promise<RunnerRemoval> {
      guardId(runnerId, "The runner id");
      try {
        const { response } = await service.call({
          expect: [HTTP_NO_CONTENT, HTTP_NOT_FOUND],
          method: "DELETE",
          operation: `Remove runner ${runnerId}`,
          path: `${RUNNER_ENDPOINT}/${runnerId}`,
        });
        return response.status === HTTP_NOT_FOUND ? "gone" : "removed";
      } catch (error) {
        if (error instanceof ScaleSetApiError && error.failure === "job-still-running") return "busy";
        throw error;
      }
    },
  };
}
