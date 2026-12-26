import { pick, type Random } from "./pattern-texts";

type Maker = () => string;
type Source = { id: string; text: string };

export type EchoCase = {
  before: string | null;
  committed: string[];
  entries: Source[];
  own: number | null;
  text: string;
};

const HEX = [..."0123456789abcdef"];
const KEY_SIGNS = [..."ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz0123456789"];
const WORDS = [
  ..."the staging database answers on port and a private note says that every deploy key rotates at night before you go".split(
    " ",
  ),
  ...[
    "Zażółć",
    "GĘŚLĄ",
    "ΣΑΣ",
    "Σ",
    "İstanbul",
    "ẞtraße",
    "Ⱥbc",
    "ſecret",
    "ﬁne",
    "Ａｂｃ",
    "가각",
    "日本語",
    "ǅ",
    "K9",
  ],
  ...[
    "𝒜lpha",
    "𐐀𐐁",
    "e\u200b\u0301t",
    "o\u200d\u0308",
    "\u1100\u200b\u1161",
    "x\u0301\u0327",
    "a\u00adb",
    "²",
    "½",
    "٣",
    "Ⅷ",
  ],
];
const HOSTS = [
  "db7.corp.internal",
  "nas.lan",
  "grafana.acme.io",
  "ci-runner.acme.build",
  "build2.acme.works",
  "wiki.acme-corp.com",
  "config.corp.internal",
  "config.server.dev",
  "this.state.local",
  "env.local",
  "user.acme.io",
  "npmjs.com",
  "docs.example.com",
  "db.test",
  "read.config.json",
  "_pg._tcp.db7.corp.internal",
  "a_b.corp.internal",
  "www.acme.io",
  "www.io",
  "x.y.zz1",
  "ż.corp.internal",
];
const PATHS = [
  "",
  "/",
  "//",
  "/d/xyz12",
  "/finance/pay?tab=2",
  "/a/b/#top",
  "?q=1",
  "/12/34",
  "/ż",
  "/x.",
  "/ops/infra),",
];
const SCHEMES = ["https://", "http://", "ssh://", "git+ssh://", "HTTPS://", "", "", "//"];
const USERS = ["", "", "", "ops@", "ops-team@", "me:pw@", "a@b@", "@"];
const PORTS = ["", "", "", ":8443", ":", ":80a"];
const ADDRESSES = [
  "10.20.30.40",
  "127.0.0.1",
  "0.0.0.0",
  "127.9.9.9",
  "1.2.3.4.5",
  "fe80::1a2b",
  "::1",
  "::",
  "[::1]:80",
  "fd00:1234::abcd:1",
  "FE80::1A2B",
];
const JOINTS = [
  " ",
  " ",
  " ",
  " ",
  " ",
  "  ",
  ", ",
  ". ",
  "\n",
  "-",
  "/",
  "`",
  " `",
  "_",
  "\u00a0",
  "\u200b",
  "",
  "🦊",
  "\r\n",
  ": ",
];
const NEIGHBOURS = [
  "",
  "",
  "",
  " ",
  ".",
  ",",
  "x",
  "5",
  "_",
  "-",
  "%",
  "+",
  "a",
  "f",
  "0",
  "-2",
  "-02",
  ".x",
  "..",
  "/",
  "ż",
  "é",
  "🦊",
  "'",
  "=",
  "==",
];
const HIDDEN = ["\u200b", "\u00ad", "\u2060", "\ufe0f", "\u034f"];
const FORMS = ["NFC", "NFD", "NFKC", "NFKD"];
const RUNS = [6, 7, 8, 8, 9, 10, 12];
const ODD_IDS = ["local:abc", "local:0123456789", "build-cache", "local:", "local:0123456789ab-x"];
const DIGEST_LENGTH = 12;
const MOST_ENTRIES = 4;
const MOST_WORDS = 14;
const MOST_PARTS = 5;
const MOST_COMMITTED = 3;
const LONGEST_KEY = 30;

export function echoCases(next: Random): () => EchoCase {
  const chance = (one: number) => next(one) === 0;
  const some = (count: number, make: Maker) => Array.from({ length: count }, make);
  const letters = (from: readonly string[], length: number) => some(length, () => pick(next, from)).join("");
  const near = (length: number) => length - 1 + next(3);
  const key = () =>
    pick(next, [
      () => letters(HEX, near(16)),
      () => letters(HEX, next(LONGEST_KEY)),
      () => letters(KEY_SIGNS, near(20)),
      () =>
        `${letters(KEY_SIGNS, next(LONGEST_KEY))}${pick(next, ["/", "+", "_", "-"])}${letters(KEY_SIGNS, near(20))}`,
      () => `${pick(next, ["API_KEY=", "sk_test_", '"apiKey":"'])}${letters(KEY_SIGNS, near(20))}`,
    ])();
  const place = () =>
    `${pick(next, SCHEMES)}${pick(next, USERS)}${chance(5) ? pick(next, ADDRESSES) : pick(next, HOSTS)}${pick(next, PORTS)}${pick(next, PATHS)}`;
  const token = () => pick(next, [place, place, () => pick(next, HOSTS), () => pick(next, ADDRESSES), key, key])();
  const joined = (parts: readonly string[]) =>
    parts.map((part, index) => `${index === 0 ? "" : pick(next, chance(3) ? JOINTS : [" "])}${part}`).join("");
  const sentence = () => some(1 + next(MOST_WORDS), () => pick(next, WORDS));
  const digest = () => letters(HEX, DIGEST_LENGTH);
  const entry = (known: readonly Source[]): Source => {
    const earlier =
      known.length > 0 && chance(4) ? `${pick(next, known).id.slice(0, "local:".length + DIGEST_LENGTH)}` : "";
    const id = chance(12)
      ? pick(next, ODD_IDS)
      : `${earlier || `local:${digest()}`}${chance(3) ? `-${2 + next(9)}` : ""}`;
    const words = known.length > 0 && chance(5) ? pick(next, known).text.split(" ") : sentence();
    for (let left = next(3); left > 0; left -= 1) words.splice(next(words.length + 1), 0, token());
    return { id, text: joined(words) };
  };
  const inserted = (text: string, sign: string) => {
    const at = next(text.length + 1);
    return `${text.slice(0, at)}${sign}${text.slice(at)}`;
  };
  const changed = (text: string) => {
    switch (next(12)) {
      case 0:
        return text.toUpperCase();
      case 1:
        return text.toLowerCase();
      case 2:
        return text.normalize(pick(next, FORMS));
      case 3:
        return inserted(inserted(text, pick(next, HIDDEN)), pick(next, HIDDEN));
      case 4:
        return text.split(" ").join(pick(next, JOINTS));
      case 5:
        return inserted(text, pick(next, NEIGHBOURS));
      case 6:
        return text.slice(0, next(text.length + 1));
      default:
        return text;
    }
  };
  const run = (text: string) => {
    const words = text.split(" ");
    const length = pick(next, RUNS);
    const start = next(Math.max(1, words.length - length + 1));
    return words.slice(start, start + length).join(" ");
  };
  const cited = (id: string) => {
    const bare = chance(2) ? id : id.slice("local:".length);
    const plain = chance(3) ? bare.slice(0, bare.indexOf(":") + 1 + DIGEST_LENGTH) : bare;
    return `${pick(next, NEIGHBOURS)}${chance(4) ? plain.toUpperCase() : plain}${pick(next, NEIGHBOURS)}`;
  };
  const part = (entries: readonly Source[]) => {
    const source = pick(next, entries);
    const held = source.text.split(" ");
    return pick(next, [
      () => changed(source.text),
      () => changed(run(source.text)),
      () => changed(run(source.text)),
      () => `${pick(next, NEIGHBOURS)}${changed(pick(next, held))}${pick(next, NEIGHBOURS)}`,
      () => `${pick(next, NEIGHBOURS)}${changed(pick(next, held))}${pick(next, NEIGHBOURS)}`,
      () => cited(source.id),
      () => cited(source.id),
      () => cited(`local:${digest()}`),
      () => joined(sentence()),
      token,
    ])();
  };
  const text = (entries: readonly Source[]) => {
    if (chance(8)) return changed(pick(next, entries).text);
    return some(1 + next(MOST_PARTS), () => part(entries))
      .map((piece) => `${piece}${pick(next, JOINTS)}`)
      .join("");
  };
  return () => {
    const entries: Source[] = [];
    for (let left = 1 + next(MOST_ENTRIES); left > 0; left -= 1) entries.push(entry(entries));
    const committed = some(next(MOST_COMMITTED), () => (chance(3) ? joined(sentence()) : text(entries)));
    const own = committed.length > 0 && chance(3) ? next(committed.length) : null;
    const asked = own !== null && chance(2) ? (committed[own] ?? "") : text(entries);
    const before = chance(2) ? null : chance(3) ? asked.slice(0, next(asked.length + 1)) : text(entries);
    const whole = (given: string) => given.toWellFormed();
    return {
      before: before === null ? null : whole(before),
      committed: committed.map(whole),
      entries: entries.map(({ id, text: held }) => ({ id, text: whole(held) })),
      own,
      text: whole(asked),
    };
  };
}
