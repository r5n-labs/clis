---
kind: "gotcha"
scope: ["packages/ariadne/src/services/decisions/**"]
sources: ["sign-decisions-with-ssh-keys-and-verify-them"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
OpenSSH reads a Z (UTC) suffix on ssh-keygen -Overify-time only from 9.1; 8.8 to 9.0 refuse it as an invalid verify-time. ari runs ssh-keygen with TZ=UTC and passes the time without the suffix, which also makes valid-after and valid-before in .ari/allowed_signers UTC.
