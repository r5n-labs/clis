---
kind: "gotcha"
scope: []
sources: ["run-ari-verify-against-the-base-in-ci"]
status: "archived"
supersedes: []
supersededBy: "bun-resolves-a-relative-preload-in"
created: "2026-12-20"
---
Bun reads bunfig.toml (preload included) and the .env files from its working directory even when the script lives elsewhere, so a tool started from another tree with cwd in a checkout runs that checkout's preload. Start it as bun --no-env-file --config=<its own bunfig.toml> <script>; the flag needs '=', because Bun 1.4.5 takes a space-separated --config value as the script to run.
