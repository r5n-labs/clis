---
title: "Parse the bundled Argus presets once per configuration"
pack: "autonomous"
priority: "low"
labels: ["blood-port", "argus"]
scope:
  - argus/src/domain/presets.blood
  - argus/src/domain/presets_tests.blood
  - argus/src/domain/validation.blood
  - argus/src/domain/validation_tests.blood
  - argus/src/domain/config.blood
  - argus/src/services/config_store.blood
  - argus/src/services/config_store_tests.blood
  - .ari/designs/parse-the-bundled-argus-presets-once-per-configuration.md
lock:
  - packages/argus/**
  - packages/core/**
depends:
  - "port-argus-to-blood-config-and-state"
criteria:
  - id: "AC-1"
    text: "`parse_config` parses and validates each bundled preset text (the eight presets, the version-1 naming, architecture, translations and comments texts, and the replaced comments and tests presets) at most once per call, however many questions the configuration holds, instead of once for every question in `upgrade_bundled_question` and `with_review_queues`; the upgrades and review queues it produces are unchanged"
    checks: [config, blood]
  - id: "AC-2"
    text: "A `config:` test pins AC-1 with a structural counter of bundled-text parses: a configuration of 100 questions spread over the groups is parsed with no more bundled parses than a configuration of one question, and each configuration editor operation (`add_presets`, `add_question`, `edit_question`, `replace_question`, `remove_question`, `set_setting`) stays within a fixed bound per edit that the test names"
    checks: [config]
  - id: "AC-3"
    text: "Every existing `config:` and `state:` test still passes unchanged, including the digests of the default configurations, `sh argus/scripts/check.sh` reports no findings, and every touched file stays under 1000 lines"
    checks: [all, blood]
checks:
  blood:
    run: sh argus/scripts/check.sh
    expect: pass
    timeout: 1800
  state:
    run: "sh argus/scripts/test.sh -k state:"
    expect: pass
    timeout: 1800
  config:
    run: "sh argus/scripts/test.sh -k config:"
    expect: pass
    timeout: 1800
  all:
    run: sh argus/scripts/test.sh
    expect: pass
    timeout: 3000
invariants:
  - bun biome check
  - bun run lint:size
budget:
  attempts: 3
---
Every `parse_config` re-parses and re-validates bundled preset JSON for each question: `upgrade_bundled_question` parses the four version-1 texts and `with_review_queues` up to ten more, where the TypeScript imports each once. A configuration of 100 questions costs about 1,400 JSON parses per load, and an `argus config` edit loads two or three times. This task bounds that cost and pins it with a counter. It comes from the review of the config and state slice and starts only after that slice is done.

Verify with `sh argus/scripts/test.sh -k config:` and by reading the counter the new test asserts.
