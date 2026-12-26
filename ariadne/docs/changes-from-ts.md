# Changes from the TypeScript Ariadne

Every deliberate difference between the Blood Ariadne and `packages/ariadne`, with its reason. A difference that is not listed here is a bug.

## Command line

| TypeScript | Blood | Reason |
|------------|-------|--------|
| A failure is drawn with a frame and colours | `error:`, `hint:` and `caused by:` lines on stderr | the house style of the CLIs written in Blood; the JSON document is the same |
| Every command | `ari` answers `--version` and `--help` and refuses all other words with exit 1 | the commands arrive with later slices; a refusal is better than an answer that is not true |
