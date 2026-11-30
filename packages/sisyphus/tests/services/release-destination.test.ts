import { describe, expect, test } from "bun:test";
import { getDestinationProvider, resolveRemoteDestination } from "../../src/services/release/remote-url";
import type { ProviderConfig } from "../../src/types";

const SELF_HOSTED_URL = "git@ghe.example.com:acme/app.git";
const API_URL = "https://ghe.example.com/api/v3";
const repositoryRoot = async () => "/repository";

describe("release push destination", () => {
  test("recognises a self-hosted provider from the provider setting and keeps its host", async () => {
    const settings: ProviderConfig = { apiUrl: API_URL, type: "github" };

    const destination = await resolveRemoteDestination(SELF_HOSTED_URL, repositoryRoot, settings);

    expect(destination).toEqual({
      canonicalUrl: "ssh://git@ghe.example.com/acme/app.git",
      owner: "acme",
      provider: "github",
      repo: "app",
    });
    expect(getDestinationProvider(destination, settings)).toEqual({
      apiUrl: API_URL,
      host: "ghe.example.com",
      owner: "acme",
      provider: "github",
      repo: "app",
    });
  });

  test("leaves an unknown host without a provider when no setting names one", async () => {
    const destination = await resolveRemoteDestination(SELF_HOSTED_URL, repositoryRoot);

    expect(destination).toEqual({ canonicalUrl: "ssh://git@ghe.example.com/acme/app.git" });
    expect(getDestinationProvider(destination)).toBeUndefined();
  });

  test("falls back to the recorded repository when the URL no longer parses to it", () => {
    const destination = {
      canonicalUrl: "ssh://git@github.com/other/repo.git",
      owner: "acme",
      provider: "github" as const,
      repo: "app",
    };

    expect(getDestinationProvider(destination)).toEqual({ owner: "acme", provider: "github", repo: "app" });
  });
});
