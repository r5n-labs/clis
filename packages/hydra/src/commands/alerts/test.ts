import { hostname } from "node:os";
import { args, color, Exit, log } from "@r5n/cli-core";
import { version } from "../../../package.json";
import {
  type AlertSink,
  createAlertQueue,
  createSinks,
  type Delivery,
  type DeliveryEvent,
  memoryAlertStore,
  renderAlert,
} from "../../alerts";
import { configuredSinks, isSinkName, SINK_NAMES, type SinkName } from "../../config/alerts";
import { defineCommand } from "../../define-command";
import { NO_SINK_HINT } from "./report";

const testArgs = args({
  burst: {
    description: "Raise this many test alerts through the rate limits, then send the held ones as one digest",
    type: "number",
  },
  sink: { description: "Test only this sink: discord or command", type: "string" },
});

const MAX_BURST = 50;

export const alertsTest = defineCommand({
  name: "test",
  description: "Send a test alert to each sink and print what each sink answered",
  args: testArgs,
  run: async (ctx) => {
    const alerts = ctx.config.get("alerts");
    const configured = configuredSinks(alerts);
    if (configured.length === 0) throw new Exit("No alert sink is configured", NO_SINK_HINT);
    const only = selectedSink(ctx.args.sink, configured);
    const burst = burstSize(ctx.args.burst);
    const sinks = createSinks(alerts, { env: process.env, only, version });
    const host = hostname();

    const failures = burst === undefined ? await sendOnce(sinks, host) : await sendBurst(sinks, host, burst);
    if (failures === 0) return;
    throw new Exit(
      `${failures} test ${failures === 1 ? "delivery" : "deliveries"} failed`,
      "Each line above names what the sink answered",
    );
  },
});

function selectedSink(value: string | undefined, configured: readonly SinkName[]): SinkName | undefined {
  if (value === undefined) return undefined;
  if (!isSinkName(value)) throw new Exit(`Unknown alert sink "${value}"`, `Choose one of: ${SINK_NAMES.join(", ")}`);
  if (!configured.includes(value)) throw new Exit(`The ${value} sink is not configured`, NO_SINK_HINT);
  return value;
}

function burstSize(value: number | undefined): number | undefined {
  if (value === undefined) return undefined;
  if (Number.isSafeInteger(value) && value >= 1 && value <= MAX_BURST) return value;
  throw new Exit(`--burst must be a whole number from 1 to ${MAX_BURST}`);
}

async function sendOnce(sinks: readonly AlertSink[], host: string | undefined): Promise<number> {
  const text = renderAlert({ detail: "hydra alerts test", reason: "test" }, { at: Date.now(), count: 1, host });
  let failures = 0;
  for (const sink of sinks) {
    const delivery = await sink.send(text);
    if (delivery.outcome !== "delivered") failures++;
    log.info(deliveryLine(sink.name, "test alert", delivery));
  }
  return failures;
}

async function sendBurst(sinks: readonly AlertSink[], host: string | undefined, burst: number): Promise<number> {
  const events: DeliveryEvent[] = [];
  const queue = createAlertQueue({
    host,
    onDelivery(event) {
      events.push(event);
      log.info(deliveryLine(event.sink, event.kind, event.delivery));
    },
    sinks,
    store: memoryAlertStore(),
  });
  for (let index = 1; index <= burst; index++) {
    queue.raise({ detail: `test alert ${index} of ${burst}`, profile: `burst-${index}`, reason: "test" });
  }
  await queue.deliver({ flush: true });

  for (const sink of sinks) {
    const delivered = events.filter((event) => event.sink === sink.name && event.delivery.outcome === "delivered");
    const digests = delivered.filter((event) => event.kind === "digest").length;
    log.info(
      color.dim(
        `${sink.name} took ${delivered.length - digests} of ${burst} test alerts and ${digests} ${digests === 1 ? "digest" : "digests"}`,
      ),
    );
  }
  return events.filter((event) => event.delivery.outcome !== "delivered").length;
}

function deliveryLine(sink: SinkName, what: string, delivery: Delivery): string {
  const answer = [
    delivery.status === undefined ? "" : `HTTP ${delivery.status}`,
    delivery.outcome === "delivered" && delivery.exitCode !== undefined ? `exit ${delivery.exitCode}` : "",
    delivery.outcome === "delivered" && delivery.messageId ? `message ${delivery.messageId}` : "",
    delivery.outcome === "delivered" ? "" : `${delivery.outcome}: ${delivery.detail}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const mark = delivery.outcome === "delivered" ? color.green("✓") : color.red("✗");
  return `${mark} ${sink}  ${what}  ${answer}`;
}
