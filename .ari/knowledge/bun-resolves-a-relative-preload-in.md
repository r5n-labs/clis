---
kind: "gotcha"
scope: []
sources: ["run-ari-verify-against-the-base-in-ci"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
Bun resolves a relative preload in a --config file against the working directory, not against the config file's directory, and a --config path that does not exist fails with ENOENT. To start a script from another tree with no bunfig.toml or .env of the working directory, run bun --no-env-file --config=/dev/null <script> (checked with Bun 1.4.5 on macOS and in the Linux oven/bun image); the script's own imports and tsconfig.json still resolve from its own tree. This corrects the entry bun-reads-bunfig-toml-preload-included, which suggested --config=<its own bunfig.toml>.
