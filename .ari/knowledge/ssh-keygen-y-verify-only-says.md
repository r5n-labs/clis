---
kind: "fact"
scope: []
sources: ["sign-decisions-with-ssh-keys-and-verify-them"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-17"
---
ssh-keygen -Y verify only says whether a signature verifies. To tell a key that the allowed signers no longer list from a broken signature, read the public key blob from the SSHSIG armour (magic SSHSIG, uint32 version, then the length-prefixed public key) and compare it with the keys listed for the principal.
