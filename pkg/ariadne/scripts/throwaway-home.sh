# Sourced by test.sh: gives the tests a home of their own, so that a test that forgets its fixture meets no
# file of a person, and no commit gets an author that the fixture did not name. Sets `tool`, the toolchain
# itself, because the launcher in ~/.blood/bin looks for toolchains below HOME.
real_home=$HOME
if [ -n "${BLOOD:-}" ]; then
  tool=$BLOOD
else
  version=${BLOOD_TOOLCHAIN:-$(sed -n 's/^ *toolchain: *"\([^"]*\)".*/\1/p' "$here/../../workspace.blood")}
  tool=$real_home/.blood/toolchains/v$version/blood
  [ -x "$tool" ] || { echo "No Blood toolchain at $tool; the tests never run with your own home directory" >&2; exit 1; }
fi

BLOOD_CACHE_DIR=${BLOOD_CACHE_DIR:-${XDG_CACHE_HOME:-$real_home/.cache}/blood}
export BLOOD_CACHE_DIR
if command -v ccache >/dev/null 2>&1; then
  CCACHE_DIR=${CCACHE_DIR:-$(ccache --get-config cache_dir)}
  export CCACHE_DIR
fi

throwaway=$(mktemp -d "${TMPDIR:-/tmp}/ariadne-home.XXXXXX")
trap 'rm -rf -- "$throwaway"' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

# macOS lets git make up an author from the name of the user and of the machine, the Linux runners do not.
printf '[user]\n\tuseConfigOnly = true\n' >"$throwaway/.gitconfig"
HOME=$throwaway
BLOOD_TOOLCHAIN=local
export HOME BLOOD_TOOLCHAIN
unset CLAUDE_CONFIG_DIR CODEX_HOME COPILOT_HOME GEMINI_CLI_HOME GIT_CONFIG_GLOBAL
unset XDG_CONFIG_HOME XDG_STATE_HOME XDG_DATA_HOME
