import { existsSync } from "node:fs";
import { join } from "node:path";
import { readJson } from "../config/loader";
import { record } from "../config/validation";
import type { RequestBatch } from "../domain/review-plan";
import { type ApiResponse, parseResponse } from "../providers/systemone/schemas";
import { writeJson } from "./EvaluationStore";

export type AnsweredRequest = {
  response: ApiResponse;
  startedAt: string;
  durationMs: number | null;
  recovered: boolean;
};

export class RequestReceipts {
  constructor(
    private readonly directory: string,
    private readonly keepPayloads = false,
  ) {}

  path(batch: RequestBatch): string {
    return join(this.directory, "requests", `${batch.id}.json`);
  }

  recover(batch: RequestBatch): AnsweredRequest | undefined {
    const path = this.path(batch);
    if (!existsSync(path)) return undefined;
    const saved = record(readJson(path), "saved request");
    if (saved.requestId !== batch.id || saved.response === undefined) return undefined;
    return {
      response: parseResponse(saved.response, batch.payload),
      startedAt: typeof saved.startedAt === "string" && saved.startedAt ? saved.startedAt : new Date().toISOString(),
      durationMs: null,
      recovered: true,
    };
  }

  started(batch: RequestBatch, startedAt: string): void {
    writeJson(this.path(batch), { requestId: batch.id, status: "pending", startedAt, ...this.payload(batch) });
  }

  answered(batch: RequestBatch, request: AnsweredRequest): void {
    writeJson(this.path(batch), {
      requestId: batch.id,
      status: "answered",
      startedAt: request.startedAt,
      durationMs: request.durationMs,
      response: request.response,
      ...this.payload(batch),
    });
  }

  saved(batch: RequestBatch, request: AnsweredRequest): void {
    writeJson(this.path(batch), {
      requestId: batch.id,
      status: "saved",
      model: request.response.model,
      questions: batch.items.length,
      startedAt: request.startedAt,
      savedAt: new Date().toISOString(),
      durationMs: request.durationMs,
      recovered: request.recovered,
      usage: request.response.usage,
      ...(this.keepPayloads ? { ...this.payload(batch), response: request.response } : {}),
    });
  }

  private payload(batch: RequestBatch): { payload?: RequestBatch["payload"] } {
    return this.keepPayloads ? { payload: batch.payload } : {};
  }
}
