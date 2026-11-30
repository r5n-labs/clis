import { describe, expect, test } from "bun:test";
import { parseSisyphusConfig } from "../../src/commands/config";
import { SISYPHUS_DEFAULT_CONFIG } from "../../src/constants";
import type { SisyphusConfig } from "../../src/types";

function parseProvider(provider: unknown): SisyphusConfig["provider"] {
  return parseSisyphusConfig({ ...SISYPHUS_DEFAULT_CONFIG, provider } as SisyphusConfig).provider;
}

describe("provider config", () => {
  test("is optional", () => {
    expect(parseSisyphusConfig(structuredClone(SISYPHUS_DEFAULT_CONFIG)).provider).toBeUndefined();
  });

  test("normalises the host and the API URL", () => {
    expect(
      parseProvider({ apiUrl: "https://Git.Example.com/api/v4/", host: " Git.Example.com:8443 ", type: "gitlab" }),
    ).toEqual({ apiUrl: "https://git.example.com/api/v4", host: "git.example.com:8443", type: "gitlab" });
  });

  test.each<[unknown, string]>([
    [{ type: "bitbucket" }, 'provider.type must be "github" or "gitlab"'],
    [{ host: "https://git.example.com", type: "github" }, "provider.host must be a host name"],
    [{ host: "git.example.com/path", type: "gitlab" }, "provider.host must be a host name"],
    [{ apiUrl: "ftp://git.example.com/api", type: "gitlab" }, "provider.apiUrl must be an http(s) URL"],
    [{ apiUrl: "https://user:secret@git.example.com/api", type: "gitlab" }, "provider.apiUrl must be an http(s) URL"],
    [{ apiUrl: "https://api.example.com", type: "github" }, "provider.apiUrl is only used with GitLab"],
    ["github", "provider must be an object"],
  ])("refuses %j", (provider, message) => {
    expect(() => parseProvider(provider)).toThrow(message);
  });
});
