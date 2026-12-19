---
kind: "decision"
scope: ["packages/ariadne/src/services/verify/signatures.ts", "packages/ariadne/src/services/decisions/**"]
sources: ["sign-decisions-with-ssh-keys-and-verify-them"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-18"
---
ari verify --all attests a signature as signed by a signer whom .ari/allowed_signers at HEAD no longer lists only when no line of the file lists that principal; a signature by a key that the file does not list for a principal it still lists is a problem. Comparing the key inside the SSHSIG blob was dropped because it let a forger's key under a listed principal pass as attested; a rotated key keeps its old line with valid-before.
