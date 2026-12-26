---
title: "Port argus to Blood: HTML viewer"
pack: "basic"
priority: "high"
labels: ["blood-port", "argus"]
scope:
  - argus/**
  - package.json
  - tsconfig.json
  - bun.lock
  - .gitattributes
lock:
  - packages/**
  - clikit/**
  - atlas/**
  - sisyphus/**
  - argus/native/**
  - argus/src/domain/syntax/**
depends: [port-argus-to-blood-handoff-for-agents-and]
criteria:
  - id: "AC-1"
    text: "The page of a report is byte for byte that of TypeScript for the same report, nonce, script and style, and report text such as </script>, <!--, U+2028 and U+2029 adds no element to it and is read back unchanged"
    checks: [viewer, components, recordings]
  - id: "AC-2"
    text: "A page is written once, to a new file with mode 0600 in directories with mode 0700, has a nonce of its own, and an existing file, a path through a file and a directory without write permission give TypeScript's message and hint and keep what is there"
    checks: [viewer, recordings]
  - id: "AC-3"
    text: "The React components live in argus/viewer with their tests, and the binary holds their bundle without a file beside it"
    checks: [components, viewer]
  - id: "AC-4"
    text: "The bundle in the Blood sources comes from the pinned Bun release of CI: on every Bun release a test fails when a viewer source, a bundled package version or the generated file changed without a new bundle, and with the pinned release it also bundles again and compares the bytes"
    checks: [components]
  - id: "AC-5"
    text: "packages/argus keeps its viewer unchanged until the switch, and a test fails when the two copies drift apart"
    checks: [components]
  - id: "AC-6"
    text: "The workspace installs from the committed lockfile, type checks, and everything ported before still passes"
    checks: [workspace, tools, all, blood]
checks:
  blood:
    run: ~/.blood/bin/blood check && ~/.blood/bin/blood lint
    expect: pass
    timeout: 900
  viewer:
    run: "sh argus/scripts/test.sh -k viewer:"
    expect: pass
    timeout: 900
  components:
    run: bun test argus/viewer --timeout 30000
    expect: pass
    timeout: 300
  recordings:
    run: "for name in report-html report-html-files; do test -s argus/fixtures/typescript/$name.txt || exit 1; done; ! grep -rn 'packages/argus' argus/src --include=*_tests.blood"
    expect: pass
    timeout: 30
  workspace:
    run: bun install --frozen-lockfile && bun check
    expect: pass
    timeout: 600
  tools:
    run: bun test tools --timeout 60000
    expect: pass
    timeout: 600
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 1800
invariants:
  - bun run lint:size
  - bun biome check
budget:
  attempts: 4
---
`argus report export --html` writes one HTML file that shows a report in a browser without network access or files beside it. This task ports `reports/html.ts` and `writeHtml` to Blood and moves the React sources of `reports/ui/` to `argus/viewer/`.

Decisions:

- The viewer stays TypeScript, because a browser runs it, and becomes the private workspace package `@r5n/argus-viewer`. `packages/argus` keeps its copy until the switch.
- The bundle is a generated Blood source, `argus/src/domain/reports/viewer_assets.blood`, with the script and the style as raw strings. A Blood source needs no C file, no build step before `blood build`, and no Bun on a machine that only builds argus. The compiler takes the 330 KB string in under two seconds.
- The bundle is not compressed. It adds 346 KB to a binary whose three grammars already take more than 3 MB; compression would save about 240 KB of that, cost a decoder at run time, and save nothing in the npm tarball, which is compressed anyway.
- Bundles differ between Bun releases, so one release makes them: the one that CI pins. `argus/viewer/bundle.ts` refuses any other. The generated file names a digest of its inputs and of its content, which a test compares under every Bun release; with the pinned release the test bundles again and compares the bytes, and CI runs that on macOS and Linux.
- The page goes to its file in pieces, because a report holds the sources of everything it asked about.

Out of scope: the command line, which chooses the path and prints it, and the npm package of argus.

Verify with `sh argus/scripts/test.sh -k viewer:` and `bun test argus/viewer`; `sh argus/scripts/record.sh <checkout> -k viewer:` compares with TypeScript again.
