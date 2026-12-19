import { reviewSummaryAgent } from "../../domain/outcomes";
import type { AriConfig, GateResult, StageEvidence, TaskRecord } from "../../domain/types";
import type { Findings } from "./context";
import { shortCommit } from "./record-history";
import type { References } from "./reference";
import type { DecisionReview } from "./signatures";

export type Reviewer = { kind: "agent"; name: string } | { kind: "command"; command: string } | { kind: "person" };
export type PeopleInput = { findings: Findings; record: TaskRecord; references: References; review: DecisionReview };

type PersonGate = Extract<GateResult["gate"], "approval" | "review">;
type Passed = Pick<StageEvidence, "stage" | "at">;

const REVIEW_CHECK = "review";
const PERSON: Reviewer = { kind: "person" };

export function peopleGateFindings(input: PeopleInput, passed: Passed, gate: GateResult): void {
  if (gate.gate === "approval") personFindings(input, passed, "approval");
  if (gate.gate === "review") reviewFindings(input, passed, gate);
}

export function eventProblems(record: TaskRecord): string[] {
  return record.approvals
    .filter(
      (approval) =>
        !record.history.some(
          (event) =>
            event.type === "approved" &&
            event.stage === approval.stage &&
            event.at === approval.at &&
            event.by === approval.by,
        ),
    )
    .map(
      ({ at, by, stage }) => `the approval of stage "${stage}" by ${by} at ${at} has no approved event in the history`,
    );
}

export function reviewVerdict(reviewer: Reviewer): string {
  return `the verdict of ${describe(reviewer)} is not recomputed`;
}

export function commandReviewer(command: string): Reviewer {
  return { command, kind: "command" };
}

function reviewFindings(input: PeopleInput, passed: Passed, gate: GateResult): void {
  const { findings, references } = input;
  const { stage } = passed;
  const { exact } = references;
  const machine = exact === null ? matchingReviewer(gate, references) : reviewerOf(exact.config);
  if (machine.kind === "person") {
    personFindings(input, passed, "review");
    return;
  }
  if (exact !== null && !matches(gate, machine)) {
    findings.problems.push(
      `the evidence of stage "${stage}" records a review by ${describe(recordedReviewer(gate))}, but the configuration at ${shortCommit(exact.commit)} reviews with ${describe(machine)}`,
    );
    return;
  }
  findings.attested.push({ gate: "review", reason: reviewVerdict(machine), stage });
}

function personFindings({ findings, record, review }: PeopleInput, passed: Passed, gate: PersonGate): void {
  const { stage } = passed;
  review.personGate(stage, passed.at);
  const approvals = record.approvals.filter((approval) => approval.stage === stage);
  if (approvals.length === 0) {
    const claim = gate === "approval" ? "a passed approval gate" : "a review that a person approved";
    findings.problems.push(
      `the evidence of stage "${stage}" records ${claim}, but the record holds no approval of that stage`,
    );
    return;
  }
  for (const approval of approvals) findings.attested.push({ gate, reason: review.approvalReason(approval), stage });
}

function reviewerOf(config: AriConfig): Reviewer {
  const { agent, command } = config.review;
  if (agent !== undefined) return { kind: "agent", name: agent };
  return command === null ? PERSON : commandReviewer(command);
}

function matchingReviewer(gate: GateResult, { fork, pairs }: References): Reviewer {
  const configs = fork === null ? pairs.map((pair) => pair.config) : [fork];
  const reviewers = configs.map(reviewerOf);
  return reviewers.find((reviewer) => reviewer.kind !== "person" && matches(gate, reviewer)) ?? PERSON;
}

function matches(gate: GateResult, reviewer: Reviewer): boolean {
  switch (reviewer.kind) {
    case "agent":
      return reviewSummaryAgent(gate.summary) === reviewer.name;
    case "command":
      return gate.checks.some((check) => check.name === REVIEW_CHECK && check.command === reviewer.command);
    case "person":
      return false;
  }
}

function recordedReviewer(gate: GateResult): Reviewer {
  const agent = reviewSummaryAgent(gate.summary);
  if (agent !== null) return { kind: "agent", name: agent };
  const [check] = gate.checks;
  return check === undefined ? PERSON : commandReviewer(check.command);
}

function describe(reviewer: Reviewer): string {
  switch (reviewer.kind) {
    case "agent":
      return `the review agent "${reviewer.name}"`;
    case "command":
      return `the review command "${reviewer.command}"`;
    case "person":
      return "a person";
  }
}
