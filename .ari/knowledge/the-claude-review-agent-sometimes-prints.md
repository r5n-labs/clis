---
kind: "gotcha"
scope: []
sources: ["give-review-agents-their-own-time-limit"]
status: "active"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
The claude review agent sometimes prints a sentence of prose before its JSON verdict; ari then reads no verdict (the answer is not one JSON object), the stage is unavailable and no attempt is spent. Running ari check again is enough; nothing in the design or code needs to change.
