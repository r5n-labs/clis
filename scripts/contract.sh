#!/bin/sh
# Writes or compares pkg/<cli>/contract.json, the command-line contract of one CLI.
#
#   sh scripts/contract.sh <cli>                    writes pkg/<cli>/contract.json
#   sh scripts/contract.sh <cli> --check            compares and prints each difference
#   sh scripts/contract.sh <cli> --against <ref>    classifies the change since <ref>
#
# The contract comes from the --help --json of the built program, and from the _tag values that its sources
# and clikit's can emit. It needs jq, awk and git.
set -eu

repository=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)

usage() {
  echo "usage: sh scripts/contract.sh <cli> [--check | --against <git-ref>]" >&2
  exit 2
}

[ $# -gt 0 ] || usage
cli=$1
shift
mode=write
ref=
case $# in
  0) ;;
  1) [ "$1" = --check ] || usage; mode=check ;;
  2) [ "$1" = --against ] || usage; mode=against; ref=$2 ;;
  *) usage ;;
esac

home_pkg=$repository/pkg/$cli
[ -d "$home_pkg/src" ] || { echo "error: there is no pkg/$cli/src in $repository" >&2; exit 2; }

program=$home_pkg/.build/$cli
[ "$cli" != ariadne ] || program=$home_pkg/.build/ari
if [ ! -x "$program" ]; then
  echo "error: no built program for $cli; build it with 'sh scripts/test.sh $cli'" >&2
  exit 1
fi

tmp=$(mktemp -d "${TMPDIR:-/tmp}/r5n-contract.XXXXXX")
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
mkdir "$tmp/home"

if ! HOME="$tmp/home" XDG_CONFIG_HOME="$tmp/home/.config" XDG_STATE_HOME="$tmp/home/.state" \
  XDG_DATA_HOME="$tmp/home/.data" "$program" --help --json > "$tmp/root.json" 2> "$tmp/root.err"; then
  echo "error: $program --help --json failed" >&2
  cat "$tmp/root.err" >&2
  exit 1
fi
if ! jq -e 'type == "object" and (.commands | type == "array")' "$tmp/root.json" > /dev/null 2>&1; then
  echo "error: $program --help --json did not write a help document" >&2
  exit 1
fi

bin=$(jq -r '.bin // .name' "$tmp/root.json")
[ -n "$bin" ] || { echo "error: $program --help --json names no program" >&2; exit 1; }

# The help of the program describes every command in full, so no command is ever started.
jq -c --arg bin "$bin" '
  .. | objects | select(has("json") and has("name"))
  | { path: (.path // "\($bin) \(.name)"), doc: . }
' "$tmp/root.json" > "$tmp/commands.jsonl"
if ! jq -e -s 'length > 0 and all(.doc | has("options") and has("positionals"))' "$tmp/commands.jsonl" > /dev/null; then
  echo "error: $program --help --json does not describe every command" >&2
  exit 1
fi

: > "$tmp/sources"
for dir in "$home_pkg/src" "$repository/pkg/clikit/src"; do
  [ -d "$dir" ] || continue
  find "$dir" -type f -name '*.blood' ! -name '*_tests.blood' ! -path '*/src/testing/*' >> "$tmp/sources"
done
LC_ALL=C sort -o "$tmp/sources" "$tmp/sources"

cat > "$tmp/tags.awk" <<'AWK'
function add_tag(value) {
  if (value ~ /^[A-Z][A-Za-z0-9]*$/) tags[value] = 1
}

function resolve_ident(ident,   key) {
  key = ident
  sub(/^clikit\./, "", key)
  if (key in constants) add_tag(constants[key])
}

function candidate(expr,   value, q, ident, after, c) {
  sub(/^[ \t]+/, "", expr)
  if (substr(expr, 1, 1) == "\"") {
    value = substr(expr, 2)
    q = index(value, "\"")
    if (q > 0) add_tag(substr(value, 1, q - 1))
    return
  }
  if (match(expr, /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?/)) {
    ident = substr(expr, RSTART, RLENGTH)
    after = substr(expr, RLENGTH + 1)
    sub(/^[ \t]+/, "", after)
    c = substr(after, 1, 1)
    if (c == "," || c == ")" || c == "}" || c == "") resolve_ident(ident)
  }
}

function scan_tag_fields(line,   work, tail) {
  work = line
  while (match(work, /(^|[^A-Za-z0-9_])tag(:|[ \t]*=)[ \t]*/)) {
    tail = substr(work, RSTART + RLENGTH)
    candidate(tail)
    work = tail
  }
}

function scan_calls(line, allow_plain,   work, rest) {
  work = line
  while (match(work, /clikit\.(io_)?fault\(/)) {
    rest = substr(work, RSTART + RLENGTH)
    candidate(rest)
    work = rest
  }
  if (!allow_plain) return
  work = line
  while (match(work, /(^|[^A-Za-z0-9_.])(io_)?fault\(/)) {
    rest = substr(work, RSTART + RLENGTH)
    candidate(rest)
    work = rest
  }
}

function split_args(text, args,   depth, quoted, escaped, i, c, cur, n, len) {
  n = 0
  cur = ""
  depth = 0
  quoted = 0
  escaped = 0
  len = length(text)
  for (i = 1; i <= len; i++) {
    c = substr(text, i, 1)
    if (quoted) {
      cur = cur c
      if (escaped) escaped = 0
      else if (c == "\\") escaped = 1
      else if (c == "\"") quoted = 0
      continue
    }
    if (c == "\"") { quoted = 1; cur = cur c; continue }
    if (c == "(" || c == "[" || c == "{") depth++
    if (c == ")" || c == "]" || c == "}") depth--
    if (c == "," && depth == 0) {
      n++
      args[n] = cur
      cur = ""
      continue
    }
    cur = cur c
  }
  n++
  args[n] = cur
  return n
}

function call_args(line, name,   pos, rest, depth, quoted, escaped, i, c, text, len, start) {
  pos = 1
  while (1) {
    start = index(substr(line, pos), name "(")
    if (start == 0) return 0
    start = pos + start - 1
    if (start > 1) {
      c = substr(line, start - 1, 1)
      if (c ~ /[A-Za-z0-9_.]/) { pos = start + length(name) + 1; continue }
    }
    rest = substr(line, start + length(name) + 1)
    depth = 1
    quoted = 0
    escaped = 0
    text = ""
    len = length(rest)
    for (i = 1; i <= len; i++) {
      c = substr(rest, i, 1)
      if (quoted) {
        text = text c
        if (escaped) escaped = 0
        else if (c == "\\") escaped = 1
        else if (c == "\"") quoted = 0
        continue
      }
      if (c == "\"") { quoted = 1; text = text c; continue }
      if (c == "(") depth++
      if (c == ")") {
        depth--
        if (depth == 0) break
      }
      text = text c
    }
    if (depth == 0) {
      calls[++call_count] = text
      pos = start + length(name) + 1 + i
      continue
    }
    return 0
  }
}

function scan_helpers(line,   h, idx, args, n, arg, name) {
  for (h = 1; h <= helper_count; h++) {
    name = helper_names[h]
    if (index(line, name) == 0) continue
    call_count = 0
    call_args(line, name)
    for (idx = 1; idx <= call_count; idx++) {
      n = split_args(calls[idx], args)
      if (helpers[name] < n) {
        arg = args[helpers[name] + 1]
        sub(/^[ \t]+/, "", arg)
        sub(/[ \t]+$/, "", arg)
        candidate(arg)
      }
    }
  }
}

function read_sources(pass,   file, line, t, name, value, open, rest, close_at, params, n, parts, i, p) {
  while ((getline file < list) > 0) {
    if (file == "") continue
    is_clikit = (index(file, "/pkg/clikit/src/") > 0)
    while ((getline line < file) > 0) {
      if (line ~ /^[ \t]*\/\//) continue
      if (pass == 1) {
        t = line
        sub(/^[ \t]+/, "", t)
        if (t ~ /^(pub |priv )?const [A-Za-z_][A-Za-z0-9_]*[ \t]*:[ \t]*str[ \t]*=[ \t]*"/) {
          sub(/^(pub |priv )?const /, "", t)
          name = t
          sub(/[ \t]*:.*$/, "", name)
          value = t
          sub(/^[^=]*=[ \t]*"/, "", value)
          sub(/".*$/, "", value)
          if (value != "" && value !~ /\$/) {
            print "C\t" name "\t" value
            if (name ~ /_TAG$/ && value ~ /^[A-Z][A-Za-z0-9]*$/) print "T\t" value
          }
        }
        if (t ~ /^(pub |priv )?fn [A-Za-z_][A-Za-z0-9_]*\(/ && t ~ /tag: str/ && t ~ /Fault/) {
          name = t
          sub(/^(pub |priv )?fn /, "", name)
          sub(/\(.*/, "", name)
          if (name != "fault" && name != "io_fault") {
            open = index(t, "(")
            rest = substr(t, open + 1)
            close_at = index(rest, ")")
            params = substr(rest, 1, close_at - 1)
            n = split(params, parts, ",")
            for (i = 1; i <= n; i++) {
              p = parts[i]
              sub(/^[ \t]+/, "", p)
              sub(/[ \t]+$/, "", p)
              if (p ~ /^tag[ \t]*:[ \t]*str/) {
                print "F\t" name "\t" (i - 1)
                break
              }
            }
          }
        }
        continue
      }
      if (pending != "") {
        line = pending " " line
        pending = ""
      }
      if (line ~ /clikit\.(io_)?fault\([ \t]*$/ || (is_clikit && line ~ /(^|[^A-Za-z0-9_.])(io_)?fault\([ \t]*$/)) {
        pending = line
        continue
      }
      scan_tag_fields(line)
      scan_calls(line, is_clikit)
      scan_helpers(line)
    }
    close(file)
  }
}

BEGIN {
  if (mode == 1) {
    read_sources(1)
    exit 0
  }
  if (mode == 2) {
    while ((getline d < defs) > 0) {
      split(d, p, "\t")
      if (p[1] == "C") constants[p[2]] = p[3]
      else if (p[1] == "T") tags[p[2]] = 1
      else if (p[1] == "F") {
        if (!(p[2] in helpers)) helper_names[++helper_count] = p[2]
        helpers[p[2]] = p[3] + 0
      }
    }
    close(defs)
    read_sources(2)
    for (tag in tags) print tag
    exit 0
  }
}
AWK

awk -v mode=1 -v list="$tmp/sources" -f "$tmp/tags.awk" > "$tmp/defs"
awk -v mode=2 -v list="$tmp/sources" -v defs="$tmp/defs" -f "$tmp/tags.awk" | LC_ALL=C sort -u > "$tmp/tags"

jq -S -n \
  --slurpfile root "$tmp/root.json" \
  --slurpfile commands "$tmp/commands.jsonl" \
  --rawfile tags "$tmp/tags" '
  def opt:
    {
      name: .flag,
      alias: (.alias // .short // null),
      takesValue: (if has("type") then (.type != "boolean") else (.value != null) end),
      type: (if has("type") then .type else (if .value == null then "boolean" else "string" end) end)
    };
  def pos($usage):
    . as $p |
    {
      name: $p.name,
      required: (if ($p | has("required")) then $p.required
        else (($usage | contains("<" + $p.name + ">")) or ($usage | contains("<" + $p.name + ">..."))) end),
      variadic: (if ($p | has("variadic")) then $p.variadic
        else (($usage | contains($p.name + "]...")) or ($usage | contains("<" + $p.name + ">..."))) end)
    };
  def command_entry:
    . as $e | $e.doc as $d |
    {
      path: $e.path,
      json: $d.json,
      options: (($d.options // []) | map(opt) | sort_by(.name)),
      positionals: (($d.positionals // []) | map(pos($d.usage // "")))
    };
  {
    options: (($root[0].options // []) | map(opt) | sort_by(.name)),
    commands: ($commands | map(command_entry) | sort_by(.path)),
    retired: (($root[0].retired // []) | map({ path: .path, replacement: .replacement }) | sort_by(.path)),
    exitCodes: (($root[0].exitCodes // {}) | keys | sort_by(if test("^[0-9]+$") then [0, tonumber] else [1, .] end)),
    tags: ($tags | split("\n") | map(select(length > 0)) | unique | sort)
  }
' > "$tmp/normalized.json"

jq -S -r '
  def block($items):
    if ($items | length) == 0 then "[]"
    else "[\n" + ($items | map("    " + tojson) | join(",\n")) + "\n  ]" end;
  "{\n"
  + "  \"commands\": " + block(.commands) + ",\n"
  + "  \"exitCodes\": " + (.exitCodes | tojson) + ",\n"
  + "  \"options\": " + block(.options) + ",\n"
  + "  \"retired\": " + block(.retired) + ",\n"
  + "  \"tags\": " + block(.tags) + "\n"
  + "}"
' "$tmp/normalized.json" > "$tmp/contract.json"

cat > "$tmp/diff.jq" <<'JQ'
def flatten:
  . as $c |
  ([
    ($c.options[]? | { key: ("global-option " + .name), kind: "global-option", subject: .name, data: . }),
    ($c.commands[]? | { key: ("command " + .path), kind: "command", subject: .path, data: { json: .json } }),
    ($c.commands[]? as $cmd | $cmd.options[]? | { key: ("command-option " + $cmd.path + " " + .name), kind: "command-option", subject: ($cmd.path + " " + .name), command: $cmd.path, data: . }),
    ($c.commands[]? as $cmd | $cmd.positionals | to_entries[]? | { key: ("positional " + $cmd.path + " " + (.key | tostring) + " " + .value.name), kind: "positional", subject: ($cmd.path + " " + .value.name), command: $cmd.path, data: (.value + { index: .key }) }),
    ($c.retired[]? | { key: ("retired " + .path), kind: "retired", subject: .path, data: . }),
    ($c.exitCodes[]? | { key: ("exit-code " + .), kind: "exit-code", subject: ., data: {} }),
    ($c.tags[]? | { key: ("tag " + .), kind: "tag", subject: ., data: {} })
  ]) | reduce .[] as $e ({}; .[$e.key] = $e);

def classify($old; $new; $d):
  if $d.change == "added" then
    if $d.kind == "positional" and ($d.new.data.required == true)
      and (($old.commands | map(.path) | index($d.new.command)) != null) then "breaking"
    else "compatible" end
  elif $d.change == "removed" then
    if $d.kind == "command" and (($new.retired | map(.path) | index($d.subject)) != null) then "compatible"
    elif ($d.kind == "command-option" or $d.kind == "positional")
      and (($new.retired | map(.path) | index($d.old.command)) != null) then "compatible"
    else "breaking" end
  else "breaking" end;

def detail:
  if .change == "changed" then
    "changed \(.kind) \(.subject): \(.old.data | tojson) -> \(.new.data | tojson)"
  else "\(.change) \(.kind) \(.subject)" end;

($old[0] | flatten) as $o |
($new[0] | flatten) as $n |
[
  (($n | keys[]) as $k | select($o | has($k) | not)
    | { change: "added", key: $k, kind: $n[$k].kind, subject: $n[$k].subject, old: null, new: $n[$k] }),
  (($o | keys[]) as $k | select($n | has($k) | not)
    | { change: "removed", key: $k, kind: $o[$k].kind, subject: $o[$k].subject, old: $o[$k], new: null }),
  (($o | keys[]) as $k | select(($n | has($k)) and ($o[$k].data != $n[$k].data))
    | { change: "changed", key: $k, kind: $o[$k].kind, subject: $o[$k].subject, old: $o[$k], new: $n[$k] })
] | map(. + { class: classify($old[0]; $new[0]; .) }) | sort_by(.key) as $diffs |
if ($diffs | length) == 0 then
  if $mode == "against" then "compatible" else empty end
else
  ($diffs[] | if $mode == "against" then "\(detail) (\(.class))" else detail end),
  (if $mode == "against" then
    (if ($diffs | all(.[]; .class == "compatible")) then "compatible" else "breaking" end)
  else empty end)
end
JQ

empty='{"options":[],"commands":[],"retired":[],"exitCodes":[],"tags":[]}'
contract=$home_pkg/contract.json

if [ "$mode" = write ]; then
  cat "$tmp/contract.json" > "$contract"
  echo "wrote $contract"
  exit 0
fi

if [ "$mode" = check ]; then
  old=$tmp/old.json
  if [ -f "$contract" ]; then old=$contract; else printf '%s\n' "$empty" > "$tmp/old.json"; fi
  if cmp -s "$tmp/contract.json" "$contract"; then
    echo "ok: $contract is up to date"
    exit 0
  fi
  jq -n -r --arg mode check --slurpfile old "$old" --slurpfile new "$tmp/contract.json" -f "$tmp/diff.jq" > "$tmp/diff.txt"
  if [ -s "$tmp/diff.txt" ]; then
    cat "$tmp/diff.txt"
  else
    echo "changed contract.json: formatting differs"
  fi
  exit 1
fi

if ! git -C "$repository" show "$ref^{commit}" > /dev/null 2>&1; then
  echo "error: git ref '$ref' does not name a commit" >&2
  exit 2
fi
if git -C "$repository" show "$ref:pkg/$cli/contract.json" > "$tmp/old.json" 2> /dev/null; then
  :
else
  printf '%s\n' "$empty" > "$tmp/old.json"
fi
jq -n -r --arg mode against --slurpfile old "$tmp/old.json" --slurpfile new "$tmp/contract.json" -f "$tmp/diff.jq" > "$tmp/diff.txt"
cat "$tmp/diff.txt"
[ "$(tail -n 1 "$tmp/diff.txt")" = breaking ] && exit 1
exit 0
