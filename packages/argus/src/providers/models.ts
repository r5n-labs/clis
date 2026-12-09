import { Exit } from "@r5n/cli-core";
import { API_ENDPOINT } from "../constants";

const CLOUDFLARE_MODELS = ["clef", "clef-flash"] as const;
const CLOUDFLARE_PREFIX = "@cf/cloudflare/";
const CLOUDFLARE_MAX_QUESTIONS = 64;
const CLOUDFLARE_MAX_CHOICES = 255;
const CLOUDFLARE_MAX_REQUEST_BYTES = 13 * 1024 * 1024;
const TYPESAFE_VARIABLE_PREFIX = "TYPESAFE";
const TYPESAFE_NAME = "TypeSafe";

type CloudflareModel = (typeof CLOUDFLARE_MODELS)[number];

const CLEF_ENDPOINTS: Record<CloudflareModel, { prefix: string; name: string }> = {
  clef: { prefix: "CLEF", name: "Clef endpoint" },
  "clef-flash": { prefix: "CLEF_FLASH", name: "Clef Flash endpoint" },
};

export type ReviewModel = {
  id: string;
  provider: "typesafe" | "cloudflare";
  requestModel: string;
  maxQuestions: number;
  maxChoices: number;
  maxRequestBytes: number;
  endpointName: string;
  urlVariable: string;
  keyVariable: string;
  defaultUrl?: string;
};

function isCloudflareModel(name: string): name is CloudflareModel {
  return CLOUDFLARE_MODELS.some((candidate) => candidate === name);
}

function urlVariable(prefix: string): string {
  return `${prefix}_API_URL`;
}

function keyVariable(prefix: string): string {
  return `${prefix}_API_KEY`;
}

export function resolveModel(model: string): ReviewModel {
  const name = model.startsWith(CLOUDFLARE_PREFIX) ? model.slice(CLOUDFLARE_PREFIX.length) : model;
  if (isCloudflareModel(name)) {
    const endpoint = CLEF_ENDPOINTS[name];
    return {
      id: `${CLOUDFLARE_PREFIX}${name}`,
      provider: "cloudflare",
      requestModel: name,
      maxQuestions: CLOUDFLARE_MAX_QUESTIONS,
      maxChoices: CLOUDFLARE_MAX_CHOICES,
      maxRequestBytes: CLOUDFLARE_MAX_REQUEST_BYTES,
      endpointName: endpoint.name,
      urlVariable: urlVariable(endpoint.prefix),
      keyVariable: keyVariable(endpoint.prefix),
    };
  }
  if (model.startsWith("@cf/"))
    throw new Exit(`Unsupported Cloudflare review model: ${model}`, "Choose clef or clef-flash");
  return {
    id: model,
    provider: "typesafe",
    requestModel: model,
    maxQuestions: Number.POSITIVE_INFINITY,
    maxChoices: Number.POSITIVE_INFINITY,
    maxRequestBytes: Number.POSITIVE_INFINITY,
    endpointName: TYPESAFE_NAME,
    urlVariable: urlVariable(TYPESAFE_VARIABLE_PREFIX),
    keyVariable: keyVariable(TYPESAFE_VARIABLE_PREFIX),
    defaultUrl: API_ENDPOINT,
  };
}

export function modelLabel(model: ReviewModel, endpoint?: string): string {
  return model.provider === "cloudflare" && endpoint !== undefined
    ? `${model.requestModel} (${model.urlVariable})`
    : model.id;
}
