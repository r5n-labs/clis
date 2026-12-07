import { describe, expect, test } from "bun:test";
import {
  daemonPath,
  LABEL_PREFIX,
  render,
  renderLaunchd,
  renderSystemd,
  type ServiceDefinition,
  serviceEnvironment,
  serviceKind,
  serviceLabel,
  servicePlacement,
  supervisorLogPath,
} from "../src/service/definition";

const DEFINITION: ServiceDefinition = {
  arguments: ["/opt/bun/bin/bun", "/opt/hydra/cli.js", "supervise", "--home", "/Users/ci/my fleet/.hydra"],
  environment: { HOME: "/Users/ci", PATH: "/opt/bun/bin:/usr/bin" },
  label: LABEL_PREFIX,
  logPath: "/Users/ci/.hydra/supervisor/supervisor.log",
  userName: "ci",
};

describe("service labels and places", () => {
  test("gives the default home the plain label and every other home its own", () => {
    const first = serviceLabel("/srv/one/.hydra", "/Users/ci/.hydra");
    const second = serviceLabel("/srv/two/.hydra", "/Users/ci/.hydra");

    expect(serviceLabel("/Users/ci/.hydra", "/Users/ci/.hydra")).toBe(LABEL_PREFIX);
    expect(first).toMatch(new RegExp(`^${LABEL_PREFIX}\\.[0-9a-f]{8}$`));
    expect(first).not.toBe(second);
    expect(serviceLabel("/srv/one/.hydra", "/Users/ci/.hydra")).toBe(first);
  });

  test("puts a launchd agent under LaunchAgents and a systemd unit under the user's unit directory", () => {
    expect(servicePlacement("launchd", LABEL_PREFIX, "/Users/ci").path).toBe(
      `/Users/ci/Library/LaunchAgents/${LABEL_PREFIX}.plist`,
    );
    expect(servicePlacement("systemd", LABEL_PREFIX, "/home/ci").path).toBe(
      `/home/ci/.config/systemd/user/${LABEL_PREFIX}.service`,
    );
    expect(daemonPath(LABEL_PREFIX)).toBe(`/Library/LaunchDaemons/${LABEL_PREFIX}.plist`);
  });

  test("supports macOS and Linux only", () => {
    expect([serviceKind("darwin"), serviceKind("linux"), serviceKind("win32")]).toEqual([
      "launchd",
      "systemd",
      undefined,
    ]);
  });

  test("logs inside the home it supervises", () => {
    expect(supervisorLogPath("/srv/fleet")).toBe("/srv/fleet/supervisor/supervisor.log");
  });
});

describe("service environment", () => {
  test("keeps HOME and PATH and forwards only the variables hydra reads", () => {
    const environment = serviceEnvironment(
      { HYDRA_GITHUB_API_URL: "http://127.0.0.1:1", LANG: "en_GB.UTF-8", PATH: "/a:/b", SECRET_TOKEN: "do-not-copy" },
      "/Users/ci",
    );

    expect(environment).toEqual({
      HOME: "/Users/ci",
      HYDRA_GITHUB_API_URL: "http://127.0.0.1:1",
      LANG: "en_GB.UTF-8",
      PATH: "/a:/b",
    });
  });

  test("falls back to a system PATH when none is set", () => {
    expect(serviceEnvironment({}, "/Users/ci").PATH).toBe("/usr/bin:/bin:/usr/sbin:/sbin");
  });
});

describe("launchd definition", () => {
  const plist = renderLaunchd(DEFINITION);

  test("starts at load, restarts when it exits and leaves the runners alive when it stops", () => {
    expect(plist).toContain("<key>RunAtLoad</key>\n  <true/>");
    expect(plist).toContain("<key>KeepAlive</key>\n  <true/>");
    expect(plist).toContain("<key>AbandonProcessGroup</key>\n  <true/>");
  });

  test("passes each argument as its own string, spaces intact", () => {
    expect(plist).toContain("<string>/Users/ci/my fleet/.hydra</string>");
    expect(plist).toContain("<string>supervise</string>");
  });

  test("escapes XML in values", () => {
    const tricky = renderLaunchd({ ...DEFINITION, environment: { PATH: "/a&b:<c>" } });

    expect(tricky).toContain("<string>/a&amp;b:&lt;c&gt;</string>");
    expect(tricky).not.toContain("/a&b");
  });

  test("names the account only in a daemon", () => {
    expect(plist).not.toContain("<key>UserName</key>");
    expect(renderLaunchd(DEFINITION, { daemon: true })).toContain("<key>UserName</key>\n  <string>ci</string>");
  });

  test("is the same for the same input", () => {
    expect(renderLaunchd({ ...DEFINITION, environment: { B: "2", A: "1" } })).toBe(
      renderLaunchd({ ...DEFINITION, environment: { A: "1", B: "2" } }),
    );
  });
});

describe("systemd definition", () => {
  const unit = renderSystemd(DEFINITION);

  test("restarts the supervisor and leaves the runners alone when it stops", () => {
    expect(unit).toContain("Restart=always");
    expect(unit).toContain("KillMode=process");
    expect(unit).toContain("WantedBy=default.target");
  });

  test("quotes every argument so a path with spaces stays one word", () => {
    expect(unit).toContain(
      'ExecStart="/opt/bun/bin/bun" "/opt/hydra/cli.js" "supervise" "--home" "/Users/ci/my fleet/.hydra"',
    );
  });

  test("escapes what systemd expands: specifiers everywhere, variables only in the command line", () => {
    const tricky = renderSystemd({
      ...DEFINITION,
      arguments: ['/x/"y"', "$HOME/%h"],
      environment: { PATH: "/a%b:$HOME" },
    });

    expect(tricky).toContain('Environment="PATH=/a%%b:$HOME"');
    expect(tricky).toContain('ExecStart="/x/\\"y\\"" "$$HOME/%%h"');
  });

  test("render picks the format of the platform", () => {
    expect(render("launchd", DEFINITION)).toBe(renderLaunchd(DEFINITION));
    expect(render("systemd", DEFINITION)).toBe(unit);
  });
});
