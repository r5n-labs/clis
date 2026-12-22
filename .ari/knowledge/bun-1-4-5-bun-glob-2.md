---
kind: "fact"
scope: ["packages/ariadne/src/domain/**"]
sources: ["surface-the-rules-that-apply-to-a-task"]
status: "archived"
supersedes: []
supersededBy: null
created: "2026-12-16"
---
Bun 1.4.5 Bun.Glob also crosses path segments without a written slash: an extglob holding ** (src/@(a|**)/x.ts, src/*(**)/x.ts and src/?(**)/x.ts match src/a/b/x.ts, and *(**) can match no segment at all), a negated class ([!x] or [^x]) and a range that spans the slash ([.-0]) both match a slash. Inside a class, a ] right after [ or after a negating ! or ^ is a member, an escaped character is literal, and a [ without a closing ] is literal. A pattern that starts with ! is negated as a whole, but a ! that starts a later segment is literal (src/!*.ts matches src/!a.ts), so a lone segment must be matched under a parent directory. domain/scope-overlap.ts reads every crossing segment as a ** segment.
