/* Included by native/packed/ after a parser, which declares TSLanguage.

   A generated parser finds its next step in a dense table, with a place for every symbol, or by a
   search through a sparse one. sparse-tables.awk keeps all but two states of a large grammar sparse,
   which makes the program small and parsing slow. This puts the first `states` states, those that
   tree-sitter had made dense, back into a dense table in memory. */
#include <stdlib.h>
#include <string.h>

static void argus_widen(TSLanguage *language, uint32_t states) {
  uint32_t dense = language->large_state_count;
  size_t width = language->symbol_count;
  uint16_t *table = calloc((size_t)states * width, sizeof *table);
  if (table == NULL) abort();
  memcpy(table, language->parse_table, dense * width * sizeof *table);
  for (uint32_t state = dense; state < states; state++) {
    const uint16_t *row = language->small_parse_table + language->small_parse_table_map[state - dense];
    for (unsigned group = *row++; group > 0; group--) {
      uint16_t value = *row++;
      for (unsigned symbols = *row++; symbols > 0; symbols--) table[state * width + *row++] = value;
    }
  }
  language->parse_table = table;
  language->small_parse_table_map += states - dense;
  language->large_state_count = states;
}
