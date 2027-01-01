# Sourced by the scripts that build or pack stand-in programs.

# write_fake_elf <file> <x64|arm64> <glibc|static>: the ELF header and program headers that pack.sh reads;
# a glibc program has a PT_INTERP program header and a static one has none.
write_fake_elf() {
  case $2 in
    x64) machine='\076\000' ;;
    arm64) machine='\267\000' ;;
  esac
  case $3 in
    glibc) phnum='\001\000' ;;
    static) phnum='\000\000' ;;
  esac
  {
    printf '\177ELF\002\001\001\000\000\000\000\000\000\000\000\000'
    printf '\002\000'
    printf '%b' "$machine"
    printf '\001\000\000\000'
    printf '\000\000\000\000\000\000\000\000'
    printf '\100\000\000\000\000\000\000\000'
    printf '\000\000\000\000\000\000\000\000'
    printf '\000\000\000\000'
    printf '\100\000'
    printf '\070\000'
    printf '%b' "$phnum"
    printf '\000\000\000\000\000\000'
    if [ "$3" = glibc ]; then
      printf '\003\000\000\000'
      printf '\004\000\000\000'
      i=0
      while [ "$i" -lt 48 ]; do printf '\000'; i=$((i + 1)); done
    fi
  } > "$1"
}

# write_stand_in_c <file>: the C source of a stand-in program that prints REPORT for --version and otherwise
# its name and arguments with exit code 7; compile it with -DNAME="..." -DREPORT="...".
write_stand_in_c() {
  cat > "$1" <<'END'
#include <stdio.h>
#include <string.h>

int main(int count, char **words) {
  if (count == 2 && strcmp(words[1], "--version") == 0) return puts(REPORT) < 0;
  fputs(NAME, stdout);
  for (int index = 1; index < count; index++) printf("|%s", words[index]);
  putchar('\n');
  return 7;
}
END
}
