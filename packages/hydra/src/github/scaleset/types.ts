export type ScaleSetStatistics = {
  totalAcquiredJobs: number;
  totalAssignedJobs: number;
  totalAvailableJobs: number;
  totalBusyRunners: number;
  totalIdleRunners: number;
  totalRegisteredRunners: number;
  totalRunningJobs: number;
};

export type ScaleSetLabel = { name: string; type: string };

export type RunnerScaleSet = {
  createdOn: string;
  disableUpdate: boolean;
  id: number;
  labels: ScaleSetLabel[];
  name: string;
  runnerGroupId: number;
  runnerGroupName: string;
  statistics?: ScaleSetStatistics;
};

export type ScaleSetSpec = { disableUpdate?: boolean; labels: readonly string[]; name: string; runnerGroupId: number };

export type EnsuredScaleSet = { created: boolean; labelsMatch: boolean; scaleSet: RunnerScaleSet };

export type ScaleSetRunnerGroup = { id: number; isDefault: boolean; name: string; size: number };

export type ScaleSetRunner = { id: number; name: string; scaleSetId?: number };

export type RunnerRemoval = "busy" | "gone" | "removed";

export type ScaleSetDeletion = "deleted" | "gone";

export type JitConfig = { reveal(): string; toJSON(): string; toString(): string };

export type JitRunner = { jitConfig: JitConfig; runner: ScaleSetRunner };

export type JitRunnerSetting = { name: string; workFolder?: string };

export type JobMessageBase = {
  eventName: string;
  finishTime: string;
  jobDisplayName: string;
  jobId: string;
  jobWorkflowRef: string;
  ownerName: string;
  queueTime: string;
  repositoryName: string;
  requestLabels: string[];
  runnerAssignTime: string;
  runnerRequestId: number;
  scaleSetAssignTime: string;
  workflowRunId: number;
};

export type JobAvailable = JobMessageBase & { acquireJobUrl: string };

export type JobAssigned = JobMessageBase;

export type JobStarted = JobMessageBase & { runnerId: number; runnerName: string };

export type JobCompleted = JobMessageBase & { result: string; runnerId: number; runnerName: string };

export type ScaleSetMessage = {
  id: number;
  jobsAssigned: JobAssigned[];
  jobsAvailable: JobAvailable[];
  jobsCompleted: JobCompleted[];
  jobsStarted: JobStarted[];
  statistics: ScaleSetStatistics;
};

export type ScaleSetSessionInfo = { id: string; ownerName: string; scaleSetId: number; statistics: ScaleSetStatistics };
