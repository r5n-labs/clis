/*
 * The <wctype.h> of the vendored sources, found before the system's because `include_dirs` in
 * package.blood names this directory first.
 *
 * The grammars must read a source as their WebAssembly builds do. Those ask musl, which answers from
 * Unicode tables in every locale. The libc of macOS and glibc know only ASCII in the C locale, and a
 * locale that knows more is not installed everywhere. So these are the rules of musl 1.2.5, with its
 * table. The tests of Argus compare them with what web-tree-sitter makes of such characters.
 *
 * Only the functions that the sources call are here: another one fails to compile.
 */
#ifndef ARGUS_WCTYPE_H
#define ARGUS_WCTYPE_H

#include <stdint.h>

/* White_Space of Unicode without the non-breaking spaces and the spaces with a glyph of their own. */
static inline int iswspace(uint32_t c) {
  return (c >= 0x09 && c <= 0x0d) || c == 0x20 || c == 0x85 ||
    (c >= 0x2000 && c <= 0x200a && c != 0x2007) ||
    c == 0x2028 || c == 0x2029 || c == 0x205f || c == 0x3000;
}

static inline int iswdigit(uint32_t c) {
  return c >= '0' && c <= '9';
}

/* The first 512 bytes of the table name the block of 32 bytes for each 256 characters. */
static inline int iswalpha(uint32_t c) {
  static const unsigned char table[] = {
#include "../musl/src/ctype/alpha.h"
  };
  if (c < 0x20000) return (table[table[c >> 8] * 32 + ((c & 255) >> 3)] >> (c & 7)) & 1;
  return c < 0x2fffe;
}

static inline int iswalnum(uint32_t c) {
  return iswdigit(c) || iswalpha(c);
}

#endif
