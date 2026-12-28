/* Proves that native/packed/<grammar>.c gives the tables of the parser as vendored.

     clang -c -Dtree_sitter_<name>=argus_vendored -DPARSER='"…/src/parser.c"' -DGRAMMAR=<name> check.c

   Linked with the compiled packed/<grammar>.c, unpack.c and the scanner. This file holds the tables as
   the compiler gives them without packing, the packed one as argus unpacks them. */
#include <stdio.h>
#include <string.h>

#include PARSER

#define TEXT_OF(name) #name
#define TEXT(name) TEXT_OF(name)

/* The entry that argus calls, under its symbol, since its name here means the vendored one. */
const TSLanguage *argus_given(void) __asm__(TEXT(__USER_LABEL_PREFIX__) "tree_sitter_" TEXT(GRAMMAR));

static int differences;

static void compare(const char *name, const void *given, const void *vendored, size_t size) {
  if (memcmp(given, vendored, size) == 0) return;
  fprintf(stderr, "%s: %s differs\n", TEXT(GRAMMAR), name);
  differences++;
}

int main(void) {
  const TSLanguage *given = argus_given();
  compare("ts_parse_table", given->parse_table, ts_parse_table, sizeof ts_parse_table);
  compare("ts_small_parse_table", given->small_parse_table, ts_small_parse_table, sizeof ts_small_parse_table);
  compare("ts_small_parse_table_map", given->small_parse_table_map, ts_small_parse_table_map, sizeof ts_small_parse_table_map);
  compare("ts_parse_actions", given->parse_actions, ts_parse_actions, sizeof ts_parse_actions);
  compare("ts_lex_modes", given->lex_modes, ts_lex_modes, sizeof ts_lex_modes);
  compare("ts_primary_state_ids", given->primary_state_ids, ts_primary_state_ids, sizeof ts_primary_state_ids);
  return differences != 0;
}
