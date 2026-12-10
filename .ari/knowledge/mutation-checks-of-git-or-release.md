---
kind: "gotcha"
scope: []
sources: ["claude-memory:fd0462712d8482ba22b9258a146d0ff387b246027737531cd2dec0e22bad5001"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-10"
---
Mutation checks of git or release code run only in a throwaway clone without a remote. Release tests stay inside their fixtures through process.chdir; one mutation that removed it made real release commits and pushed an unfinished branch.
