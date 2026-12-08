import { CloudflareClient } from "./cloudflare/CloudflareClient";
import type { Evaluator } from "./Evaluator";
import { resolveEndpoint } from "./endpoint";
import { type ReviewModel, resolveModel } from "./models";
import { EndpointClient } from "./systemone/EndpointClient";
import type { ClientOptions } from "./systemone/SystemOneClient";
import { TypeSafeClient } from "./typesafe/TypeSafeClient";

type Environment = Record<string, string | undefined>;

function firstValue(...values: (string | undefined)[]): string {
  return values.map((value) => value?.trim() ?? "").find(Boolean) ?? "";
}

function modelEndpoint(model: ReviewModel, env: Environment): string | undefined {
  return resolveEndpoint(model.urlVariable, firstValue(env[model.urlVariable]), model.defaultUrl);
}

export function endpointIdentity(model: string, env: Environment = process.env): string | undefined {
  return modelEndpoint(resolveModel(model), env);
}

export function createEvaluator(model: string, options: ClientOptions = {}, env: Environment = process.env): Evaluator {
  const resolved = resolveModel(model);
  const endpoint = modelEndpoint(resolved, env);
  const key = firstValue(env[resolved.keyVariable]);
  switch (resolved.provider) {
    case "typesafe":
      return new TypeSafeClient(key, fetch, options, endpoint);
    case "cloudflare":
      return endpoint === undefined
        ? new CloudflareClient(
            firstValue(env.CLOUDFLARE_ACCOUNT_ID),
            firstValue(env.CLOUDFLARE_API_TOKEN, env.CLOUDFLARE_AUTH_TOKEN),
            fetch,
            options,
          )
        : new EndpointClient(resolved, key, endpoint, fetch, options);
  }
}
