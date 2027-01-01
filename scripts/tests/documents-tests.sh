#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

cd "$repository"
links=scripts/tests/links.pl
documents=$(git ls-files -- '*.md' ':(exclude,glob)**/fixtures/**' ':(exclude,glob)**/CHANGELOG.md' ':(exclude).ari/' ':(exclude).sisyphus/' ':(exclude)scripts/BLOOD_NOTICES.md')
clis="argus ariadne atlas hydra sisyphus"
# names <document> <text>...: the document holds each text.
names() {
  document=$1
  shift
  text=$(cat "$document")
  for wanted in "$@"; do case $text in *"$wanted"*) ;; *) wrong "$document does not say [$wanted]" ;; esac; done
}
section() { awk -v heading="$2" '$0 == heading { inside = 1; next } inside && (/^## / || /^<!-- ari:begin/) { exit } inside' "$1"; }

it "links only to files and headings that exist"
run perl "$links" $documents
same "broken links" "$status$told$said" 0

it "finds a missing file and a missing heading, and names anchors as GitHub does"
printf '# One\n\n## One\n\n[a](#one-1) [b](#two) [c](gone.md) `[d](gone.md)` [e](https://example.com/x#y)\n\n```\n[f](gone.md)\n```\n' | place "$scratch/links/README.md"
run sh -c 'cd "$1" && exec perl "$2" README.md' sh "$scratch/links" "$repository/$links"
same "lines" "$said" "README.md:5 #two: no heading #two in README.md
README.md:5 gone.md: gone.md does not exist"
for case in "Upgrading from 0.12 or earlier|upgrading-from-012-or-earlier" "start / stop|start--stop" "Tokens and config.sh|tokens-and-configsh" "The \`com.apple/hydra\` anchor|the-comapplehydra-anchor"; do
  same "a heading" "$(perl "$links" --slug "${case%%|*}")" "${case#*|}"
done

it "has no relative link in a README that npm shows without the repository"
for cli in $clis; do
  perl "$links" --list "pkg/$cli/README.md" > "$scratch/targets"
  [ -s "$scratch/targets" ] || wrong "pkg/$cli/README.md has no links"
  same "$cli" "$(grep -vE '^(#|[a-z][a-z0-9+.-]*:)' "$scratch/targets" || :)" ""
done

it "names no command that hydra retired but in the upgrade guide, which names its replacement"
while IFS='|' read -r command replacement; do
  for document in pkg/hydra/README.md docs/hydra/reference.md pkg/hydra/schema.json; do
    ! grep -qE "hydra $command\\b" "$document" || wrong "$document names hydra $command"
  done
  row=$(grep "^| \`hydra $command" docs/hydra/upgrading.md || :)
  has "hydra $command" "$(printf '%s' "$row" | sed 's/\\|/,/g')" "$replacement"
done <<'COMMANDS'
alerts set|hydra alerts <discord,command>
alerts test|hydra alerts --test
create|hydra start --create
profile default|hydra profile <name> --default
profile list|hydra profile
profile remove|hydra profile <name> --remove
reconcile|hydra cleanup --registrations
service print|hydra service install --dry-run
service status|hydra service
COMMANDS

it "names no command that argus retired but in the upgrade guide"
grep -oE 'clikit\.Retired \{ path: "[^"]+"' pkg/argus/src/cli/commands.blood | sed 's/.*"\(.*\)"/\1/' > "$scratch/retired"
[ -s "$scratch/retired" ] || wrong "argus lists no retired command"
while IFS= read -r command; do
  grep -q "^| \`argus $command" docs/argus/upgrading.md || wrong "docs/argus/upgrading.md does not say what replaces argus $command"
  for document in pkg/argus/README.md docs/argus/ariadne.md docs/argus/configuration.md docs/argus/execution.md docs/argus/models.md docs/argus/review.md docs/argus/source-and-context.md; do
    ! grep -qE "\\bargus $command\\b" "$document" || wrong "$document names argus $command"
  done
done < "$scratch/retired"
for guide in docs/argus/*.md; do names pkg/argus/README.md "/$guide)"; done

it "tells people without a native program which version still runs"
for document in pkg/argus/README.md docs/argus/upgrading.md; do names "$document" @r5n/argus@0.7 Windows "Intel Macs" Alpine; done
names docs/ariadne/upgrading.md Windows "Intel Macs" Alpine
for document in pkg/ariadne/npm/ariadne/bin/ariadne docs/ariadne/upgrading.md; do
  same "$document" "$(grep -oE '@r5n/ariadne@[0-9][0-9A-Za-z.-]*' "$document" | sort -u)" @r5n/ariadne@0.18
done

it "says that the static Linux program is slower and that an older glibc is not supported"
for document in README.md pkg/argus/README.md pkg/ariadne/README.md pkg/atlas/README.md pkg/hydra/README.md pkg/sisyphus/README.md \
  docs/argus/upgrading.md docs/ariadne/upgrading.md docs/hydra/upgrading.md docs/atlas/reference.md docs/hydra/reference.md; do
  names "$document" "On Alpine, and on any Linux without glibc, a static program starts instead, which is slower at heavy work. A glibc older than 2.36 is not supported."
done
names docs/atlas/release.md "PT_INTERP" "musl 1.2.4" "glibc 2.36"
names scripts/BLOOD_NOTICES.md "musl 1.2.4" "COPYRIGHT" "musl.libc.org"

it "does not claim a released version runs on Alpine before the static program"
names docs/argus/upgrading.md "after 0.11.0"
names docs/ariadne/upgrading.md "after 0.23.1"
names docs/hydra/upgrading.md "after 3.2.0"

it "keeps the root guide short, with the commands and the hooks that a change needs"
[ "$(wc -l < AGENTS.md)" -lt 150 ] || wrong "AGENTS.md has 150 lines or more"
section AGENTS.md "## Quick Reference" > "$scratch/quick"
names "$scratch/quick" '| `npm ci` |' '`sh scripts/test.sh <package>`' '| `sh scripts/test.sh repository` |' '| `sh scripts/file-size.sh` |' '| `npx argus run --dry-run --base <rev>` |'
[ "$(grep -n '^## Git Hooks and Custom Checks$' AGENTS.md | cut -d : -f 1)" -lt "$(grep -n '^<!-- ari:begin' AGENTS.md | cut -d : -f 1)" ] || wrong "the hooks are not described before the ari block"
section AGENTS.md "## Git Hooks and Custom Checks" > "$scratch/hooks"
names "$scratch/hooks" .argus/config.json scripts/file-size.sh scripts/AGENTS.md 'the pre-push `ari verify` re-runs no command' \
  "CI's \`Ariadne Verify\` job re-runs the checks" 'it is a required check on `develop`'

it "describes in the guide of the scripts the programs that stand there"
programs=$(git ls-files scripts | grep -E '[.](sh|js|pl)$' | grep -v -e '-tests[.]sh$')
[ "$(printf '%s\n' "$programs" | wc -l)" -gt 10 ] || wrong "git lists no programs"
for program in $programs; do names scripts/AGENTS.md "$(basename "$program")"; done
names scripts/AGENTS.md .argus/config.json 'npx argus run --dry-run --base <rev>'

it "describes in the guide of CI and releases what a reader cannot see in the workflows"
section .github/AGENTS.md "## CI" > "$scratch/ci"
names "$scratch/ci" 'is a required check on `develop`' "never on pushes" 'the verifier is the released ari that `package-lock.json` pins at the base commit' \
  '`ARI_TRUST_CONFIG=1` on its last step only' "the last 60 lines of each failing command" "A running \`Release\` run is never cancelled"
section .github/AGENTS.md "## Releases" > "$scratch/releases"
names "$scratch/releases" '`ReleaseSourceChanged`' '`planned` or `blocked`' "gh workflow run release-pr.yml --ref develop" "gh workflow run ci.yml --ref sisyphus/release" \
  '"Prepared from"' '`actions: write`' "never with an admin bypass" "30 days" '`latest`' 'publish a package of that name' '`.argus/`' "Re-run failed jobs"

finish
