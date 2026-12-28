#!/bin/sh
# Writes the script and the style of the HTML report into the Blood sources.
#
#   sh pkg/argus/viewer/embed.sh [<file>]
#
# The page has one script, so the modules are joined in the order in which they need each other, each
# without its `import` statements and without the word `export`. All of them share one block, in which
# a name that two modules declare is a syntax error. Run this after a change to a module or to the
# style; test.sh fails while the embedded text is older.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
output=${1:-$here/../src/domain/reports/viewer_assets.blood}
scratch=$(mktemp -d "${TMPDIR:-/tmp}/argus-viewer.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM

# Prints the file $1 as a raw string, with more # than follow any quotation mark in it.
raw_string() {
  hashes=$(grep -o '"##*' "$1" | tr -d '"' | sort | tail -n 1)
  printf 'r#%s"' "$hashes"
  cat "$1"
  printf '"#%s\n' "$hashes"
}

{
  printf '"use strict";\n{\n'
  for module in prism results handoff source page main; do
    awk '
      /^import / { skipping = 1 }
      !skipping { sub(/^export /, ""); print }
      /;$/ { skipping = 0 }
    ' "$here/$module.mjs"
  done
  echo '}'
} > "$scratch/script"

{
  cat <<'HEAD'
namespace argus

/// The script and the style of the HTML report, which `pkg/argus/viewer/embed.sh` makes from the modules
/// and the style beside it. Do not edit.
HEAD
  printf 'priv const VIEWER_SCRIPT: str = '
  raw_string "$scratch/script"
  printf '\npriv const VIEWER_STYLE: str = '
  raw_string "$here/style.css"
} > "$scratch/assets"
cat "$scratch/assets" > "$output"
