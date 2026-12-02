import { CloudflareClient } from "./cloudflare/CloudflareClient";
import type { Evaluator } from "./Evaluator";
import { resolveModel } from "./models";
import type { ClientOptions } from "./systemone/SystemOneClient";
import { resolveEndpoint } from "./typesafe/endpoint";
import { TypeSafeClient } from "./typesafe/TypeSafeClient";

type Environment = Record<string, string | undefined>;

function firstValue(...values: (string | undefined)[]): string {
  return values.map((value) => value?.trim() ?? "").find(Boolean) ?? "";
}

export function endpointIdentity(model: string, env: Environment = process.env): string | undefined {
  return resolveModel(model).provider === "typesafe" ? resolveEndpoint(firstValue(env.TYPESAFE_API_URL)) : undefined;
}

export function createEvaluator(model: string, options: ClientOptions = {}, env: Environment = process.env): Evaluator {
  switch (resolveModel(model).provider) {
    case "typesafe":
      return new TypeSafeClient(firstValue(env.TYPESAFE_API_KEY), fetch, options, firstValue(env.TYPESAFE_API_URL));
    case "cloudflare":
      return new CloudflareClient(
        firstValue(env.CLOUDFLARE_ACCOUNT_ID),
        firstValue(env.CLOUDFLARE_API_TOKEN, env.CLOUDFLARE_AUTH_TOKEN),
        fetch,
        options,
      );
  }
}
