---
kind: "fact"
scope: []
sources: []
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-21"
---
ssh-keygen -Y verify (Apple OpenSSH 10.5p1) accepts sk-ssh-ed25519 and sk-ecdsa signatures whose user-presence flag is clear, and allowed_signers cannot require a touch, so a presence check must parse the flags with services/decisions/sshsig.ts after verification. tests/helpers/sk-signature.ts builds sk keys and signatures with node:crypto that the real ssh-keygen verifies; no authenticator is needed.
