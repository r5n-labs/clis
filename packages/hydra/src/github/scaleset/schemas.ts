import {
  array,
  type Banditype,
  boolean,
  type Cast,
  fail,
  nullable,
  number,
  object,
  optional,
  string,
} from "banditypes";
import type {
  JitConfig,
  JobAvailable,
  JobCompleted,
  JobMessageBase,
  JobStarted,
  RunnerScaleSet,
  ScaleSetMessage,
  ScaleSetRunner,
  ScaleSetRunnerGroup,
  ScaleSetStatistics,
} from "./types";

export type ParsedMessage =
  | { kind: "message"; message: ScaleSetMessage }
  | { kind: "unsupported"; messageType: string };

export const JOB_MESSAGES_TYPE = "RunnerScaleSetJobMessages";

const REDACTED = "[redacted]";

const text = string()
  .or(optional())
  .or(nullable())
  .map((value) => value ?? "");
const count = number()
  .or(optional())
  .or(nullable())
  .map((value) => (value == null ? 0 : Number.isSafeInteger(value) && value >= 0 ? value : fail()));
const positiveId = number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail()));
const optionalId = count.map((value) => (value > 0 ? value : undefined));
const required = string().map((value) => (value.trim() === "" ? fail() : value));
const flag = boolean()
  .or(optional())
  .or(nullable())
  .map((value) => value ?? false);
const labelNames = array(string())
  .or(optional())
  .or(nullable())
  .map((value) => value ?? []);

export const statisticsSchema: Banditype<ScaleSetStatistics> = object({
  totalAcquiredJobs: count,
  totalAssignedJobs: count,
  totalAvailableJobs: count,
  totalBusyRunners: count,
  totalIdleRunners: count,
  totalRegisteredRunners: count,
  totalRunningJobs: count,
}).map((stats) => ({
  totalAcquiredJobs: stats.totalAcquiredJobs,
  totalAssignedJobs: stats.totalAssignedJobs,
  totalAvailableJobs: stats.totalAvailableJobs,
  totalBusyRunners: stats.totalBusyRunners,
  totalIdleRunners: stats.totalIdleRunners,
  totalRegisteredRunners: stats.totalRegisteredRunners,
  totalRunningJobs: stats.totalRunningJobs,
}));

const labelSchema = object({ name: required, type: text });

export const scaleSetSchema: Cast<RunnerScaleSet> = object({
  createdOn: text,
  id: positiveId,
  labels: array(labelSchema)
    .or(optional())
    .or(nullable())
    .map((value) => value ?? []),
  name: required,
  RunnerSetting: object({ disableUpdate: flag })
    .or(optional())
    .or(nullable())
    .map((value) => value ?? { disableUpdate: false }),
  runnerGroupId: count,
  runnerGroupName: text,
  statistics: statisticsSchema.or(optional()).or(nullable()),
}).map(
  (set): RunnerScaleSet => ({
    createdOn: set.createdOn,
    disableUpdate: set.RunnerSetting.disableUpdate,
    id: set.id,
    labels: set.labels.map((label) => ({ name: label.name, type: label.type })),
    name: set.name,
    runnerGroupId: set.runnerGroupId,
    runnerGroupName: set.runnerGroupName,
    ...(set.statistics ? { statistics: set.statistics } : {}),
  }),
);

export const runnerGroupSchema: Cast<ScaleSetRunnerGroup> = object({
  id: positiveId,
  isDefaultGroup: flag,
  name: required,
  size: count,
}).map((group) => ({ id: group.id, isDefault: group.isDefaultGroup, name: group.name, size: group.size }));

export const runnerSchema: Cast<ScaleSetRunner> = object({
  id: positiveId,
  name: required,
  runnerScaleSetId: optionalId,
}).map((runner) => ({
  id: runner.id,
  name: runner.name,
  ...(runner.runnerScaleSetId === undefined ? {} : { scaleSetId: runner.runnerScaleSetId }),
}));

export function listSchema<T>(item: Cast<T>): Cast<T[]> {
  return object({ value: array(item).or(optional()).or(nullable()) }).map((list) => list.value ?? []);
}

export const acquiredJobsSchema: Cast<number[]> = object({
  value: array(count)
    .or(optional())
    .or(nullable())
    .map((value) => value ?? []),
}).map((result) => result.value);

export const jitRunnerSchema = object({ encodedJITConfig: required, runner: runnerSchema });

export const sessionSchema = object({
  messageQueueAccessToken: required,
  messageQueueUrl: required,
  ownerName: text,
  sessionId: required,
  statistics: statisticsSchema.or(optional()).or(nullable()),
});

export const adminConnectionSchema = object({ token: required, url: required });

export const registrationTokenSchema = object({ expires_at: text, token: required });

export const exceptionSchema = object({ message: text, typeName: text });

const baseSchema: Cast<JobMessageBase> = object({
  eventName: text,
  finishTime: text,
  jobDisplayName: text,
  jobId: text,
  jobWorkflowRef: text,
  ownerName: text,
  queueTime: text,
  repositoryName: text,
  requestLabels: labelNames,
  runnerAssignTime: text,
  runnerRequestId: count,
  scaleSetAssignTime: text,
  workflowRunId: count,
}).map((job) => ({
  eventName: job.eventName,
  finishTime: job.finishTime,
  jobDisplayName: job.jobDisplayName,
  jobId: job.jobId,
  jobWorkflowRef: job.jobWorkflowRef,
  ownerName: job.ownerName,
  queueTime: job.queueTime,
  repositoryName: job.repositoryName,
  requestLabels: job.requestLabels,
  runnerAssignTime: job.runnerAssignTime,
  runnerRequestId: job.runnerRequestId,
  scaleSetAssignTime: job.scaleSetAssignTime,
  workflowRunId: job.workflowRunId,
}));

const availableExtra = object({ acquireJobUrl: text });
const runnerExtra = object({ runnerId: count, runnerName: text });
const completedExtra = object({ result: text, runnerId: count, runnerName: text });
const messageTypeSchema = object({ messageType: text });
const envelopeSchema = object({ body: text, messageId: count, messageType: text, statistics: statisticsSchema });

export function secretJitConfig(value: string): JitConfig {
  return Object.freeze({ reveal: () => value, toJSON: () => REDACTED, toString: () => REDACTED });
}

export function parseScaleSetMessage(data: unknown): ParsedMessage {
  const envelope = envelopeSchema(data);
  if (envelope.messageType !== JOB_MESSAGES_TYPE) return { kind: "unsupported", messageType: envelope.messageType };

  const message: ScaleSetMessage = {
    id: envelope.messageId,
    jobsAssigned: [],
    jobsAvailable: [],
    jobsCompleted: [],
    jobsStarted: [],
    statistics: envelope.statistics,
  };
  const batch: unknown = envelope.body === "" ? [] : JSON.parse(envelope.body);
  if (!Array.isArray(batch)) throw new TypeError("the message body is not a list");

  for (const entry of batch) {
    const { messageType } = messageTypeSchema(entry);
    switch (messageType) {
      case "JobAvailable":
        message.jobsAvailable.push({ ...baseSchema(entry), ...availableExtra(entry) } satisfies JobAvailable);
        break;
      case "JobAssigned":
        message.jobsAssigned.push(baseSchema(entry));
        break;
      case "JobStarted":
        message.jobsStarted.push({ ...baseSchema(entry), ...runnerExtra(entry) } satisfies JobStarted);
        break;
      case "JobCompleted":
        message.jobsCompleted.push({ ...baseSchema(entry), ...completedExtra(entry) } satisfies JobCompleted);
        break;
      default:
        break;
    }
  }
  return { kind: "message", message };
}
