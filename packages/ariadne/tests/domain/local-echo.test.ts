import { describe, expect, spyOn, test } from "bun:test";
import {
  addedFindings,
  citedLocalIds,
  distinctiveTokens,
  findLocal,
  HIDDEN_LOCAL_TEXT,
  type LocalSource,
  localEchoes,
  localIndex,
  redactLocal,
  wholeCopies,
} from "../../src/domain/local-echo";

const HOST: LocalSource = {
  id: "local:0123456789ab",
  text: "The staging database answers on db7.corp.internal port 6432",
};
const GATEWAY: LocalSource = {
  id: "local:1111aaaa2222",
  text: "The VPN gateway for staging answers on gate.example.corp.",
};
const SENTENCE: LocalSource = {
  id: "local:abcdefabcdef",
  text: "Ask the platform team before you rotate the deploy keys on a Friday afternoon",
};
const SHORT_WORDS: LocalSource = { id: "local:333333333333", text: "Do not let it go on and on in the end" };
const TWENTY_THREE: LocalSource = { id: "local:444444444444", text: "Rotate the keys monthly." };
const ZERO_WIDTH_SPACE = "​";
const SOFT_HYPHEN = "­";

const COMMITTED_LINES = 400;
const LOCAL_ENTRIES = 40;
const CHECKS = 20;
const HEX_RADIX = 16;
const DIGEST_LENGTH = 12;

type Found = [string, string, string | null];

function found(text: string, entries: readonly LocalSource[], committed: readonly string[] = []): Found[] {
  return localEchoes(text, localIndex(entries, committed)).map((echo) => [echo.entry, echo.kind, echo.token]);
}

function tokenEcho(entry: string, candidate: string): Found[] {
  return found(candidate, [{ id: "local:555555555555", text: entry }]);
}

describe("the text rule", () => {
  test("finds a whole entry after a prefix, around backticks, and without or with an extra full stop", () => {
    for (const candidate of [
      `Remember: ${HOST.text}`,
      "The staging database answers on `db7.corp.internal` port 6432.",
      `${HOST.text}.`,
      `${HOST.text.toUpperCase()}!`,
    ]) {
      expect(found(candidate, [HOST])).toEqual([[HOST.id, "text", null]]);
    }
    expect(found("We know that the VPN gateway for staging answers on gate.example.corp", [GATEWAY])).toEqual([
      [GATEWAY.id, "text", null],
    ]);
  });

  test("never reports a whole entry of 23 characters, while wholeCopies still names an exact copy", () => {
    const index = localIndex([TWENTY_THREE], []);
    expect(localEchoes("We rotate the keys monthly, as agreed.", index)).toEqual([]);
    expect(localEchoes(TWENTY_THREE.text, index)).toEqual([]);
    expect(wholeCopies("We rotate the keys monthly, as agreed.", index)).toEqual([]);
    expect(wholeCopies("  rotate THE keys, monthly ", index)).toEqual([TWENTY_THREE.id]);
  });
});

describe("the words rule", () => {
  test("finds a run of 8 words spanning 40 or more characters", () => {
    expect(found("We agreed to ask the platform team before you rotate the deploy keys.", [SENTENCE])).toEqual([
      [SENTENCE.id, "words", null],
    ]);
  });

  test("misses a run of 7 words, and 8 words shorter than 40 characters", () => {
    expect(found("We agreed to ask the platform team before you rotate them.", [SENTENCE])).toEqual([]);
    expect(found("They said do not let it go on and on, then left.", [SHORT_WORDS])).toEqual([]);
  });
});

describe("the token rule", () => {
  test("finds each kind of distinctive token", () => {
    const cases: [string, string, string][] = [
      ["The NAS is nas.lan for backups", "mount nas.lan now", "host"],
      ["Grafana lives at grafana.acme.io today", "see grafana.acme.io.", "host"],
      ["Builds run on ci-runner.acme.build", "ssh ci-runner.acme.build", "host"],
      ["Builds run on build2.acme.works", "ssh build2.acme.works", "host"],
      ["Mirror at github.com/acme-corp/private-tools", "clone github.com/acme-corp/private-tools", "url"],
      ["Issues at https://git.acme.io/ops/infra", "open https://git.acme.io/ops/infra.", "url"],
      ["The router is 10.20.30.40 here", "ping 10.20.30.40.", "ip-address"],
      ["The router is fe80::1a2b here", "ping fe80::1a2b", "ip-address"],
      ["Commit deadbeefcafe01234567 broke it", "revert deadbeefcafe01234567", "key"],
      ["Its key is aGVsbG8gV29ybGQ2MDIx in the vault", "use AGVSBG8GV29YBGQ2MDIX", "key"],
      ["Write to ops-team@acme.io for access", "mail ops-team@acme.io", "email"],
    ];
    for (const [entry, candidate, kind] of cases) {
      expect(tokenEcho(entry, candidate), `${entry} -> ${candidate}`).toEqual([["local:555555555555", "token", kind]]);
    }
  });

  test("a key after an assignment, in JSON, inside a path or after a prefix is a token, with or without its padding", () => {
    const cases: [string, string][] = [
      ["Staging uses API_KEY=AbCdEf1234567890GhIjKl for the vendor", "Use AbCdEf1234567890GhIjKl in CI"],
      ["Staging uses API_KEY=AbCdEf1234567890GhIjKl for the vendor", "set API_KEY=AbCdEf1234567890GhIjKl"],
      ["export STRIPE_TOKEN=Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2", "the token is Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2"],
      ['The vendor config holds {"apiKey":"Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2"}', "apiKey: Zx9Yw8Vu7Ts6Rq5Po4Nm3Lk2"],
      ["Alerts post to https://hooks.slack.com/services/T0AB/B0CD/Xy12Ab34Cd56Ef78Gh90", "secret Xy12Ab34Cd56Ef78Gh90"],
      ["The bucket key is backups/Prod2026/Xy12Ab34Cd56Ef78Gh90QwErTy", "use Xy12Ab34Cd56Ef78Gh90QwErTy"],
      ["The live key is sk_live_Xy12Ab34Cd56Ef78Gh90QwErTy", "try sk_test_Xy12Ab34Cd56Ef78Gh90QwErTy"],
      ["Deploy key: AbCdEfGhIjKlMnOpQrStUvWxYz0123456789+/AB==", "key AbCdEfGhIjKlMnOpQrStUvWxYz0123456789+/AB"],
    ];
    for (const [entry, candidate] of cases) {
      expect(tokenEcho(entry, candidate), `${entry} -> ${candidate}`).toEqual([["local:555555555555", "token", "key"]]);
    }
  });

  test("a URL with a path is found without its scheme, with another scheme, after www. or without its query", () => {
    const entry = "Salaries live at https://acme-corp.com/finance/pay?tab=2";
    for (const candidate of [
      "see acme-corp.com/finance/pay",
      "see http://acme-corp.com/finance/pay/",
      "see https://www.acme-corp.com/finance/pay",
      "see https://acme-corp.com/finance/pay?tab=3",
    ]) {
      expect(tokenEcho(entry, candidate), candidate).toEqual([["local:555555555555", "token", "url"]]);
    }
    expect(tokenEcho("Docs at www.acme-corp.com/internal", "see acme-corp.com/internal")).toEqual([
      ["local:555555555555", "token", "url"],
    ]);
    expect(tokenEcho(entry, "see acme-corp.com/finance and acme-corp.com/finance/payroll")).toEqual([]);
  });

  test("a code member chain is no host even when its last part is a public suffix, unless a URL or address holds it", () => {
    const text =
      "Never call this.logger.info or ctx.log.info, check window.navigator.online, read config.server.app and config.server.dev, set window.app.me and user.profile.co, and halve items.length/2";
    expect(distinctiveTokens(text)).toEqual([]);
    expect(distinctiveTokens("Open https://config.acme.io and write to ops@user.acme.io")).toEqual([
      { kind: "email", value: "ops@user.acme.io" },
      { kind: "host", value: "config.acme.io" },
      { kind: "host", value: "user.acme.io" },
    ]);
  });

  test("a host under an internal suffix is a token even when its first label is a code receiver, apart from .local", () => {
    const cases: [string, string, string][] = [
      ["The settings service is config.corp.internal", "ask config.corp.internal", "host"],
      ["The settings service is config.internal", "ask config.internal", "host"],
      ["The roster lives on user.corp.internal", "ask user.corp.internal", "host"],
      ["Staging flags come from env.prod.lan", "read env.prod.lan", "host"],
      ["The admin page is config.corp.internal/admin/users", "open config.corp.internal/admin/users", "url"],
    ];
    for (const [entry, candidate, kind] of cases) {
      expect(tokenEcho(entry, candidate), `${entry} -> ${candidate}`).toEqual([["local:555555555555", "token", kind]]);
    }
    expect(distinctiveTokens("Read env.local, config.local and this.state.local before the build")).toEqual([]);
  });

  test("a scheme and host alone count as the host, so a front-page link makes no other link private", () => {
    expect(tokenEcho("Our wiki lives at https://acme-corp.com", "see https://acme-corp.com/docs")).toEqual([]);
    expect(tokenEcho("Our wiki lives at https://wiki.acme-corp.com", "see https://wiki.acme-corp.com/docs")).toEqual([
      ["local:555555555555", "token", "host"],
    ]);
    expect(tokenEcho("Docs at https://acme-corp.com/internal", "see https://acme-corp.com/internal/wiki")).toEqual([
      ["local:555555555555", "token", "url"],
    ]);
  });

  test("a preceding full stop is a boundary, so a subdomain and a service record still match", () => {
    for (const candidate of ["api.db7.corp.internal", "_pg._tcp.db7.corp.internal", "ops@db7.corp.internal"]) {
      expect(tokenEcho("Reach db7.corp.internal", candidate)).toEqual([["local:555555555555", "token", "host"]]);
    }
    expect(tokenEcho("Reach db7.corp.internal", "xdb7.corp.internal and db7.corp.internal5")).toEqual([]);
  });

  test("a zero-width space or a soft hyphen inside a copied host name does not hide it", () => {
    for (const hidden of [ZERO_WIDTH_SPACE, SOFT_HYPHEN]) {
      expect(tokenEcho("Reach db7.corp.internal", `try db7${hidden}.corp.inter${hidden}nal`)).toEqual([
        ["local:555555555555", "token", "host"],
      ]);
    }
  });

  test("loopback, file names, member chains, two-label public hosts and example hosts are not tokens", () => {
    const text =
      "Bind 127.0.0.1 and 0.0.0.0, run local-knowledge.test.ts, read tsconfig.base.json, call task.record.status and os.path.join, publish to npmjs.com, read docs.example.com and www.example.org, try db.test";
    expect(distinctiveTokens(text)).toEqual([]);
    expect(tokenEcho(text, "task.record.status, npmjs.com, docs.example.com, local-knowledge.test.ts")).toEqual([]);
  });
});

describe("local ids", () => {
  const index = localIndex([HOST, { id: "local:0123456789ab-2", text: "A second entry with the same hash." }], []);

  test("are found in any letter case, and bare digests of existing entries at hex boundaries", () => {
    expect(citedLocalIds("See LOCAL:0123456789AB and local:fedcba987654.", index)).toEqual([
      "local:0123456789ab",
      "local:fedcba987654",
    ]);
    expect(citedLocalIds("Hash 0123456789AB-2 then 0123456789ab.", index)).toEqual([
      "local:0123456789ab-2",
      "local:0123456789ab",
    ]);
  });

  test("a 12-hex run that is no entry's digest, or that touches more hex digits, is not cited", () => {
    expect(citedLocalIds("Commit 0123456789ac and f0123456789ab and 0123456789abc.", index)).toEqual([]);
  });
});

describe("the exemption", () => {
  const committed = "Always ask the platform team before you rotate the deploy keys.";

  test("a text or words run already in a committed entry or an instruction file is not reported", () => {
    for (const source of [committed, `# AGENTS.md\n\n- ${committed}\n`]) {
      expect(found("We ask the platform team before you rotate the deploy keys.", [SENTENCE], [source])).toEqual([]);
    }
  });

  test("a token of the same entry is still reported, and so is a cited id", () => {
    const entry = { id: SENTENCE.id, text: `${SENTENCE.text} on vault7.corp.internal` };
    const index = localIndex([entry], [committed]);
    expect(
      found("Ask the platform team before you rotate the deploy keys; see vault7.corp.internal", [entry], [committed]),
    ).toEqual([[entry.id, "token", "host"]]);
    expect(citedLocalIds(`Per ${entry.id}`, index)).toEqual([entry.id]);
  });
});

describe("a text checked against its own committed version", () => {
  test("a committed text exempts its runs everywhere except in itself", () => {
    const committed = [`- ${SENTENCE.text}.`, "Unrelated rules about formatting."];
    const index = localIndex([SENTENCE], committed);
    const kinds = (own?: number): Found[] =>
      localEchoes(committed[0] ?? "", index, own).map((echo) => [echo.entry, echo.kind, echo.token]);
    expect(kinds()).toEqual([]);
    expect(kinds(1)).toEqual([]);
    expect(kinds(0)).toEqual([[SENTENCE.id, "text", null]]);
    expect(wholeCopies(SENTENCE.text, index, 0)).toEqual([SENTENCE.id]);
    expect(wholeCopies(SENTENCE.text, index)).toEqual([]);
  });

  test("addedFindings keeps only the echoes and ids that the text adds to its earlier version", () => {
    const vault = { id: SENTENCE.id, text: `${SENTENCE.text} on vault7.corp.internal` };
    const index = localIndex([HOST, vault], []);
    const before = findLocal(`Tests run against db7.corp.internal; see ${HOST.id}.`, index);
    const added = (text: string): Found[] =>
      addedFindings(findLocal(text, index), before).echoes.map((echo) => [echo.entry, echo.kind, echo.token]);

    const repeated = findLocal(`Tests run against db7.corp.internal; see ${HOST.id}. Again db7.corp.internal.`, index);
    expect(addedFindings(repeated, before)).toMatchObject({ cited: [], copies: [], echoes: [] });
    expect(added("Tests run against db7.corp.internal. Use two spaces.")).toEqual([]);
    expect(added("Tests run against db7.corp.internal and db7.corp.internal port 6432.")).toEqual([]);
    expect(added("We ask the platform team before you rotate the deploy keys, then db7.corp.internal.")).toEqual([
      [vault.id, "words", null],
    ]);
    const words = findLocal("We ask the platform team before you rotate the deploy keys.", index);
    const host = findLocal(
      "We ask the platform team before you rotate the deploy keys. Check vault7.corp.internal.",
      index,
    );
    expect(addedFindings(host, words).echoes.map((echo) => [echo.entry, echo.kind, echo.token])).toEqual([
      [vault.id, "token", "host"],
    ]);
    expect(addedFindings(findLocal(`Now see ${vault.id}`, index), before).cited.map((cited) => cited.id)).toEqual([
      vault.id,
    ]);
  });
});

describe("redactLocal", () => {
  test("hides a whole copy after letters that join their accent only once a hidden character is gone", () => {
    const entry = "the zephyr gateway keeps ledger copies beneath warehouse seventeen";
    const index = localIndex([{ id: "local:aaaaaaaaaaaa", text: entry }], []);
    const accents = "e\u200b\u0301 ".repeat(8);
    expect(redactLocal(`${accents}note: ${entry} end`, index)).toBe(`${"é ".repeat(8)}note: ${HIDDEN_LOCAL_TEXT} end`);
  });

  test("finds a copy whose accent a hidden character keeps apart", () => {
    const entry = "the zéphyr gateway keeps ledger copies beneath warehouse seventeen";
    const index = localIndex([{ id: "local:aaaaaaaaaaaa", text: entry }], []);
    const copy = entry.replace("é", "e\u200b\u0301");
    expect(redactLocal(`note: ${copy} end`, index)).toBe(`note: ${HIDDEN_LOCAL_TEXT} end`);
  });

  test("hides ids, digests, word runs and host names and keeps everything else", () => {
    const index = localIndex([HOST, SENTENCE], []);
    const text =
      "Per local:0123456789ab (also abcdefabcdef): ask the platform team before you rotate the deploy keys; db7.corp.internal is slow.";
    expect(redactLocal(text, index)).toBe(
      `Per <local id> (also <local id>): ${HIDDEN_LOCAL_TEXT}; ${HIDDEN_LOCAL_TEXT} is slow.`,
    );
  });

  test("hides the whole path of a URL copied without its scheme", () => {
    const index = localIndex(
      [{ id: "local:555555555555", text: "Grafana lives at https://grafana.acme.io/d/xyz12" }],
      [],
    );
    expect(redactLocal("see grafana.acme.io/d/xyz12 now", index)).toBe(`see ${HIDDEN_LOCAL_TEXT} now`);
  });

  test("returns an untouched text unchanged, and an exact copy of a short entry as one placeholder", () => {
    const index = localIndex([HOST, TWENTY_THREE], []);
    const plain = "Nothing private here, only ﬁne words.";
    expect(redactLocal(plain, index)).toBe(plain);
    expect(redactLocal("Rotate the keys monthly", index)).toBe(HIDDEN_LOCAL_TEXT);
  });
});

describe("the cost of a check", () => {
  test("the exemption is settled once per index, so checking a text never scans the committed text", () => {
    const committed = Array.from(
      { length: COMMITTED_LINES },
      (_, line) => `Line ${line} of the committed rules says to keep the module number ${line} small and tidy.`,
    ).join("\n");
    const entries = Array.from({ length: LOCAL_ENTRIES }, (_, entry) => ({
      id: `local:${entry.toString(HEX_RADIX).padStart(DIGEST_LENGTH, "0")}`,
      text: `Private note ${entry} says the staging cluster number ${entry} restarts every night at three.`,
    }));
    const index = localIndex(entries, [committed]);
    const includes = spyOn(String.prototype, "includes");
    try {
      for (let check = 0; check < CHECKS; check++) {
        redactLocal(`Check ${check}: private note 7 says the staging cluster number 7 restarts every night.`, index);
      }
      const scans = includes.mock.contexts.filter((context) => String(context).length >= committed.length / 2);
      expect(scans).toHaveLength(0);
    } finally {
      includes.mockRestore();
    }
  });
});
