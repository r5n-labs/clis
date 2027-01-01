#!/bin/sh
. "$(dirname -- "$0")/testing.sh"

project=$scratch/project
state=$project/pkg/tool/.build/state.json
contract=$project/pkg/tool/contract.json
place "$project/scripts/contract.sh" < "$repository/scripts/contract.sh"
place "$project/pkg/tool/.build/tool" 755 <<'STUB'
#!/bin/sh
[ "$*" = "--help --json" ] || exit 2
exec jq -c . "$(dirname -- "$0")/state.json"
STUB
place "$state" <<'JSON'
{
  "name": "Tool",
  "bin": "tool",
  "version": "0.1.0",
  "exitCodes": {"0": "success", "1": "failure", "2": "usage error"},
  "options": [
    {"name": "help", "flag": "--help", "alias": "-h", "type": "boolean", "description": "Show help"},
    {"name": "json", "flag": "--json", "alias": "-j", "type": "boolean", "description": "Write one JSON document"}
  ],
  "commands": [
    {
      "name": "keep", "path": "tool keep", "description": "Keep something", "tier": "primary",
      "json": true, "prompts": false, "passthrough": false, "positionals": [],
      "options": [{"name": "quiet", "flag": "--quiet", "alias": "-q", "type": "boolean", "description": "Quiet"}],
      "examples": [], "commands": []
    },
    {
      "name": "old", "path": "tool old", "description": "Old command", "tier": "primary",
      "json": true, "prompts": false, "passthrough": false,
      "positionals": [{"name": "file", "required": true, "variadic": false, "description": "A file"}],
      "options": [
        {"name": "force", "flag": "--force", "alias": "-f", "type": "boolean", "description": "Force it"},
        {"name": "out", "flag": "--out", "alias": "-o", "type": "string", "description": "Output path"}
      ],
      "examples": [], "commands": []
    }
  ],
  "retired": [],
  "suggestions": []
}
JSON
place "$project/pkg/tool/src/main.blood" <<'BLOOD'
namespace tool

pub const TOOL_BAD_TAG: str = "ToolBad"

priv fn fail_literal() fails { clikit.Fault } {
    fail clikit.fault("ToolLiteral", "a message", "a hint")
}

priv fn fail_constant() fails { clikit.Fault } {
    fail clikit.Fault { tag: TOOL_BAD_TAG, message: "a message" }
}

priv fn renamed(mut f: clikit.Fault) {
    if f.tag == "ToolCompared" { f.tag = "ToolAssigned" }
}
BLOOD
place "$project/pkg/tool/src/extra.blood" <<'BLOOD'
namespace tool

priv fn fail_extra() fails { clikit.Fault } {
    fail clikit.fault("ToolExtra", "a message", "a hint")
}
BLOOD
place "$project/pkg/clikit/src/fault.blood" <<'BLOOD'
namespace clikit

pub const USAGE_TAG: str = "UsageError"

pub fn usage_error(message: str, hint: str) -> Fault {
    Fault { tag: USAGE_TAG, message: message.clone(), hint: hint.clone() }
}
BLOOD
commit_all "$project" base
cp "$state" "$scratch/state.base.json"
cp "$project/pkg/tool/src/extra.blood" "$scratch/extra.base.blood"
reset_fixture() {
  cp "$scratch/state.base.json" "$state"
  cp "$scratch/extra.base.blood" "$project/pkg/tool/src/extra.blood"
}
contract_run() { run sh "$project/scripts/contract.sh" "$@"; }
state_change() { jq "$1" "$state" > "$scratch/state.json"; cp "$scratch/state.json" "$state"; }

it "writes the contract from the program and the sources, without descriptions or prose"
contract_run tool
same "write status" "$status" 0
has "the write line" "$said" "wrote"
holds "the contract" "$contract" '
  (.options | map(.name) == ["--help", "--json"])
  and (.commands | map(.path) == ["tool keep", "tool old"])
  and (.commands[] | select(.path == "tool old") | .options | map({ name, alias, takesValue, type }) == [
    { name: "--force", alias: "-f", takesValue: false, type: "boolean" },
    { name: "--out", alias: "-o", takesValue: true, type: "string" }
  ])
  and (.commands[] | select(.path == "tool old") | .positionals == [{ "name": "file", "required": true, "variadic": false }])
  and (.exitCodes == ["0", "1", "2"])
  and (.tags == ["ToolAssigned", "ToolBad", "ToolExtra", "ToolLiteral", "UsageError"])
  and ([.. | objects | has("description") or has("hint") or has("usage") or has("examples")] | any | not)
'
commit_all "$project" contract
contract_run tool --check
same "check after write" "$status" 0
has "the check line" "$said" "ok:"

it "reports an added option as added and compatible, and ignores rewording of help"
reset_fixture
state_change '.description = "Reworded" | .commands[0].description = "Reworded" | .commands[0].options[0].description = "Reworded"'
contract_run tool --check
same "a rewording is no contract change" "$status" 0
state_change '.commands[0].options += [{"name": "new", "flag": "--new", "alias": "-n", "type": "string", "description": "New option"}]'
contract_run tool --check
same "check status" "$status" 1
has "the added line" "$said" "added command-option tool keep --new"
contract_run tool --against HEAD
same "against status" "$status" 0
has "the classification" "$said" "added command-option tool keep --new (compatible)"
same "the last line" "$(printf '%s\n' "$said" | tail -n 1)" "compatible"

it "reports a removed option as removed and breaking"
reset_fixture
state_change '.commands[1].options |= map(select(.flag != "--out"))'
contract_run tool --check
same "check status" "$status" 1
has "the removed line" "$said" "removed command-option tool old --out"
contract_run tool --against HEAD
same "against status" "$status" 1
has "the classification" "$said" "removed command-option tool old --out (breaking)"
same "the last line" "$(printf '%s\n' "$said" | tail -n 1)" "breaking"

it "accepts a removed command that became a retired path"
reset_fixture
state_change '.commands |= map(select(.path != "tool old")) | .retired = [{"path": "tool old", "replacement": "tool keep"}]'
contract_run tool --against HEAD
same "against status" "$status" 0
has "the removed command" "$said" "removed command tool old (compatible)"
has "the retired path" "$said" "added retired tool old (compatible)"
same "the last line" "$(printf '%s\n' "$said" | tail -n 1)" "compatible"

it "reports a changed alias as changed and breaking"
reset_fixture
state_change '.commands[1].options |= map(if .flag == "--force" then .alias = "-g" else . end)'
contract_run tool --check
same "check status" "$status" 1
has "the changed line" "$said" "changed command-option tool old --force"
contract_run tool --against HEAD
same "against status" "$status" 1
has "the classification" "$said" "changed command-option tool old --force"
has "breaking" "$said" "(breaking)"
same "the last line" "$(printf '%s\n' "$said" | tail -n 1)" "breaking"

it "reports a removed tag as removed and breaking"
reset_fixture
rm "$project/pkg/tool/src/extra.blood"
contract_run tool --check
same "check status" "$status" 1
has "the removed line" "$said" "removed tag ToolExtra"
contract_run tool --against HEAD
same "against status" "$status" 1
has "the classification" "$said" "removed tag ToolExtra (breaking)"
same "the last line" "$(printf '%s\n' "$said" | tail -n 1)" "breaking"

it "treats a changed type and a new required positional as breaking, and a new optional one as compatible"
reset_fixture
state_change '.commands[1].options |= map(if .flag == "--out" then .type = "number" else . end)'
contract_run tool --against HEAD
same "changed type status" "$status" 1
has "changed type line" "$said" "changed command-option tool old --out"
same "changed type last line" "$(printf '%s\n' "$said" | tail -n 1)" "breaking"
reset_fixture
state_change '.commands[0].positionals = [{"name": "extra", "required": true, "variadic": false, "description": "Required"}]'
contract_run tool --against HEAD
same "required positional status" "$status" 1
has "required positional line" "$said" "added positional tool keep extra (breaking)"
reset_fixture
state_change '.commands[0].positionals = [{"name": "extra", "required": false, "variadic": false, "description": "Optional"}]'
contract_run tool --against HEAD
same "optional positional status" "$status" 0
same "optional positional last line" "$(printf '%s\n' "$said" | tail -n 1)" "compatible"

finish
