#include <stdlib.h>
#include <string.h>

#include "unpack.h"

/* A block is LZ4's: a byte with the number of literals in its high half and the length of a match less
   four in its low half, each 15 meaning that bytes follow and add to it until one is below 255; the
   literals; then the distance of the match in two bytes, low first. The last one ends after its
   literals. */
enum { SHORTEST_MATCH = 4, LONG_LENGTH = 15 };

static size_t read_length(const uint8_t **at, const uint8_t *end, size_t length) {
  if (length != LONG_LENGTH) return length;
  uint8_t more;
  do {
    if (*at == end) abort();
    more = *(*at)++;
    length += more;
  } while (more == 255);
  return length;
}

static void unpack_block(const uint8_t *at, const uint8_t *end, uint8_t *out, size_t size) {
  size_t used = 0;
  while (at != end) {
    uint8_t token = *at++;
    size_t literals = read_length(&at, end, token >> 4);
    if (literals > (size_t)(end - at) || literals > size - used) abort();
    memcpy(out + used, at, literals);
    at += literals;
    used += literals;
    if (at == end) break;
    if (end - at < 2) abort();
    size_t distance = (size_t)at[0] | (size_t)at[1] << 8;
    at += 2;
    size_t length = read_length(&at, end, token & LONG_LENGTH) + SHORTEST_MATCH;
    if (distance == 0 || distance > used || length > size - used) abort();
    if (distance >= length) {
      memcpy(out + used, out + used - distance, length);
      used += length;
    } else {
      /* The match overlaps what it writes, so it repeats. */
      for (; length != 0; length--, used++) out[used] = out[used - distance];
    }
  }
  if (used != size) abort();
}

void argus_unpack_tables(const uint8_t *packed, size_t length, const ArgusPackedTable *tables, size_t count) {
  size_t used = 0;
  for (size_t i = 0; i < count; i++) {
    const ArgusPackedTable *table = &tables[i];
    if (table->packed_size > length - used) abort();
    unpack_block(packed + used, packed + used + table->packed_size, table->table, table->size);
    used += table->packed_size;
    if (table->coding == ARGUS_DELTAS_32) {
      uint32_t *numbers = table->table;
      for (size_t n = 1; n < table->size / sizeof *numbers; n++) numbers[n] += numbers[n - 1];
    }
  }
  if (used != length) abort();
}
