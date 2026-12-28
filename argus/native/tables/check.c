/* Proves that native/packed/<grammar>.c gives the tables of the parser as vendored.

     clang -c -Dtree_sitter_<name>=argus_vendored -DPARSER='"…/src/parser.c"' -DGRAMMAR=<name>
       -DDENSE_STATES=<states> check.c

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

static void differ(const char *what) {
  fprintf(stderr, "%s: %s differs\n", TEXT(GRAMMAR), what);
  differences++;
}

static void compare(const char *name, const void *given, const void *vendored, size_t size) {
  if (memcmp(given, vendored, size) != 0) differ(name);
}

/* The next step of `state` at `symbol`, as ts_language_lookup in tree-sitter/lib/src/language.h finds
   it. */
static uint16_t step(const TSLanguage *language, uint32_t state, uint32_t symbol) {
  if (state < language->large_state_count) return language->parse_table[state * language->symbol_count + symbol];
  const uint16_t *row = language->small_parse_table + language->small_parse_table_map[state - language->large_state_count];
  for (unsigned group = *row++; group > 0; group--) {
    uint16_t value = *row++;
    for (unsigned symbols = *row++; symbols > 0; symbols--) {
      if (*row++ == symbol) return value;
    }
  }
  return 0;
}

int main(void) {
  const TSLanguage *given = argus_given();
  const TSLanguage *vendored = argus_vendored();
  uint32_t dense = DENSE_STATES != 0 ? DENSE_STATES : vendored->large_state_count;
  if (given->large_state_count != dense) {
    differ("the number of dense states");
    return 1;
  }
  /* The map of a parser with more dense states starts later in the same numbers. */
  const uint32_t *map = given->small_parse_table_map - (dense - vendored->large_state_count);
  compare("ts_small_parse_table", given->small_parse_table, ts_small_parse_table, sizeof ts_small_parse_table);
  compare("ts_small_parse_table_map", map, ts_small_parse_table_map, sizeof ts_small_parse_table_map);
  compare("ts_parse_actions", given->parse_actions, ts_parse_actions, sizeof ts_parse_actions);
  compare("ts_lex_modes", given->lex_modes, ts_lex_modes, sizeof ts_lex_modes);
  compare("ts_primary_state_ids", given->primary_state_ids, ts_primary_state_ids, sizeof ts_primary_state_ids);
  compare("ts_parse_table", given->parse_table, ts_parse_table, sizeof ts_parse_table);
  for (uint32_t state = 0; state < vendored->state_count; state++) {
    for (uint32_t symbol = 0; symbol < vendored->symbol_count; symbol++) {
      if (step(given, state, symbol) == step(vendored, state, symbol)) continue;
      differ("a step");
      return 1;
    }
  }
  return differences != 0;
}
