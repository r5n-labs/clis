import { hostname } from "node:os";
import { color, Exit, UsageError } from "@r5n/cli-core";
import { version } from "../../../package.json";
import { createSinks, type Delivery, renderAlert } from "../../alerts";
import { type AlertsConfig, configuredSinks, isSinkName, SINK_NAMES, type SinkName } from "../../config/alerts";
import { NO_SINK_HINT } from "./report";

export type DeliveryReport = {
  detail?: string;
  exitCode?: number;
  messageId?: string;
  outcome: Delivery["outcome"];
  sink: SinkName;
  status?: number;
};

export type TestResult = { deliveries: DeliveryReport[] };

export async function sendTestAlerts(alerts: AlertsConfig | undefined, only: string | undefined): Promise<TestResult> {
  if (only !== undefined && !isSinkName(only)) {
    throw new UsageError(`Unknown alert sink "${only}"`, `Choose one of: ${SINK_NAMES.join(", ")}`);
  }
  const configured = configuredSinks(alerts);
  if (configured.length === 0) throw new Exit("No alert sink is configured", NO_SINK_HINT);
  if (only !== undefined && !configured.includes(only)) {
    throw new Exit(`The ${only} sink is not configured`, NO_SINK_HINT);
  }
  const sinks = createSinks(alerts, { env: process.env, only, version });
  const text = renderAlert(
    { detail: "hydra alerts --test", reason: "test" },
    { at: Date.now(), count: 1, host: hostname() },
  );
  const deliveries: DeliveryReport[] = [];
  for (const sink of sinks) deliveries.push(deliveryReport(sink.name, await sink.send(text)));
  return { deliveries };
}

export function testFailure({ deliveries }: TestResult): Exit | undefined {
  const failures = deliveries.filter((delivery) => delivery.outcome !== "delivered").length;
  if (failures === 0) return undefined;
  return new Exit(
    `${failures} test ${failures === 1 ? "delivery" : "deliveries"} failed`,
    "Each line names what the sink answered",
    undefined,
    { tag: "AlertTestFailed" },
  );
}

export function deliveryLines({ deliveries }: TestResult): string {
  return deliveries.map(deliveryLine).join("\n");
}

function deliveryReport(sink: SinkName, delivery: Delivery): DeliveryReport {
  const { outcome, status } = delivery;
  const optional = {
    ...(status === undefined ? {} : { status }),
    ...("detail" in delivery ? { detail: delivery.detail } : {}),
    ...("exitCode" in delivery && delivery.exitCode !== undefined ? { exitCode: delivery.exitCode } : {}),
    ...("messageId" in delivery && delivery.messageId ? { messageId: delivery.messageId } : {}),
  };
  return { outcome, sink, ...optional };
}

function deliveryLine(delivery: DeliveryReport): string {
  const delivered = delivery.outcome === "delivered";
  const answer = [
    delivery.status === undefined ? "" : `HTTP ${delivery.status}`,
    delivered && delivery.exitCode !== undefined ? `exit ${delivery.exitCode}` : "",
    delivered && delivery.messageId ? `message ${delivery.messageId}` : "",
    delivered ? "" : `${delivery.outcome}: ${delivery.detail}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return `${delivered ? color.green("✓") : color.red("✗")} ${delivery.sink}  test alert  ${answer}`;
}
