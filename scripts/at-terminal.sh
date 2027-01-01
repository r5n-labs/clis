#!/bin/sh
# Runs a command at a terminal of its own, types an answer once the screen shows a text, and ends as the
# command does.
#
#   sh scripts/at-terminal.sh <file for the screen> <text> <answer> <command> [<argument>...]
#
# The answer is a format of printf, so that \003 is Ctrl-C. With AT_TERMINAL_AFTER it also waits for that
# file. When the text does not show within two minutes, the terminal gets the end of its input instead.
set -eu

[ $# -ge 4 ] || { echo "usage: at-terminal.sh <file for the screen> <text> <answer> <command> [<argument>...]" >&2; exit 2; }
screen=$1
text=$2
answer=$3
shift 3
: > "$screen"
rm -f "$screen.ended"

type_answer() {
  tries=0
  until [ -e "${AT_TERMINAL_AFTER:-/}" ] && grep -qF -- "$text" "$screen"; do
    tries=$((tries + 1))
    if [ -e "$screen.ended" ] || [ "$tries" -gt 1200 ]; then return; fi
    sleep 0.1
  done
  printf "$answer"
  tries=0
  until [ -e "$screen.ended" ]; do
    tries=$((tries + 1))
    if [ "$tries" -gt 1200 ]; then echo "at-terminal.sh: the command did not end within 120 seconds" >&2; return; fi
    sleep 0.1
  done
}

quoted() {
  for word in "$@"; do printf " '%s'" "$(printf '%s' "$word" | sed "s/'/'\\\\''/g")"; done
}

# The two forms of `script`: that of macOS and that of util-linux.
at_terminal() {
  if [ "$(uname -s)" = Darwin ]; then
    script -q /dev/null "$@"
  else
    script -q -e -c "exec$(quoted "$@")" /dev/null
  fi
}

type_answer | {
  status=0
  at_terminal /bin/sh -c 'stty cols 120 rows 40; exec "$@"' sh "$@" > "$screen" || status=$?
  : > "$screen.ended"
  exit "$status"
}
