---
title: "Port sisyphus to Blood: npm artifacts and the registry"
pack: "autonomous"
scope:
  - sisyphus/**
  - .ari/designs/port-sisyphus-to-blood-npm-artifacts-and-the.md
lock:
  - packages/sisyphus/**
  - packages/core/**
  - tools/**
depends: [port-sisyphus-to-blood-the-durable-release-ledger]
criteria:
  - id: "AC-1"
    text: "A publish manifest is rendered as `renderPublishManifest` in `tools/scripts/publish-manifest.ts` with `packages/sisyphus/src/services/PublishManifest.ts` does it: `catalog:` and `workspace:` specifiers resolved in `dependencies`, `optionalDependencies` and `peerDependencies`, `devDependencies` dropped, the key order and the indentation of the original kept, and each refusal (missing catalog entry, unknown, private or versionless workspace package, invalid workspace specifier) failing with the TypeScript message and hint; the output equals the TypeScript output for the same inputs, checked with `bun`"
    checks: [npm]
  - id: "AC-2"
    text: "npm dist-tags, registries and published metadata are resolved as `packages/sisyphus/src/services/release/npm-registry.ts` does it: `getNpmTag` and `resolveReleaseNpmTag` with the TypeScript messages and hints; the registry from `npm config get @scope:registry`, `publishConfig.registry`, `NPM_CONFIG_REGISTRY` or `npm_config_registry`, then `npm config get registry`, each credential-free; the scope registry arguments; `readPublishedPackage` for the npm 11 object and npm 12 single-element array; and the publishable packages read from each manifest's `private`"
    checks: [npm]
  - id: "AC-3"
    text: "Pack inputs and build outputs are checked as `npm-pack.ts`, `build-outputs.ts` and `build-output-matcher.ts` in `packages/sisyphus/src/services/release/` do it: the file list from `npm pack --dry-run --ignore-scripts --json`, files outside the package refused, staging into a fresh private directory with the publish manifest, untracked or ignored pre-build files refused, ignored build inputs outside `node_modules` refused with at most 20 named, nested gitlinks followed, unresolved index entries refused, `release.build` resolved and validated with the TypeScript messages, declared outputs matched as Bun globs, tracked outputs refused, outputs cleaned, and a failed build reported with its command, exit code, directory and the last 50 lines of its output"
    checks: [npm]
  - id: "AC-4"
    text: "An npm artifact is packed and inspected as `tools/scripts/npm-pack-artifact.ts` does it (`npm pack --ignore-scripts --json --pack-destination`, its identity checked, the packed `package/package.json` read from the gzip tar, JSON documents compared with sorted keys), and registry visibility is awaited as `npm-visibility.ts` does it (`npm view` with the scope registry arguments and a deadline, `E404` and a timeout as pending, other failures as errors, an integrity mismatch reported, `release.npmVisibilityTimeout` validated, and the TypeScript warnings), checked against a fake registry served on localhost"
    checks: [npm]
  - id: "AC-5"
    text: "`sisyphus/docs/changes-from-ts.md` lists every deliberate difference this slice makes, `sisyphus/AGENTS.md` lists the new files and the `npm:` test area, every file stays under 1000 lines, and `blood check` and `blood lint` report nothing in Sisyphus's own files"
    checks: [blood, all]
checks:
  blood:
    run: cd sisyphus && ~/.blood/bin/blood check && ~/.blood/bin/blood lint *.blood 2>&1 | tail -n 1 | grep -qx 'ok. 0 lint findings'
    expect: pass
    timeout: 1200
  npm:
    run: "sh sisyphus/scripts/test.sh -k npm:"
    expect: pass
    timeout: 3000
  all:
    run: sh sisyphus/scripts/test.sh
    expect: pass
    timeout: 3600
invariants:
  - bun check
  - bun biome check
  - bun run lint:size
budget:
  attempts: 5
---
The sixth slice of the Blood rewrite of sisyphus, second part: the npm building blocks the publish path uses (publish manifests, dist-tags, registries, pack inputs, build outputs, packed artifacts and registry visibility). The release session, publishing and reconciliation that use them come in the next task. `packages/sisyphus` and `tools` are not touched.

Constraints. npm and git run as the real binaries in temporary directories, with an isolated npm user config and cache; npm only ever reaches a fake registry that the tests serve on localhost, never the network or the real registry, and no test publishes. Tokens are never printed.

A reviewer verifies it by running the checks.
