#ifndef ARGUS_UNPACK_H
#define ARGUS_UNPACK_H

#include <stddef.h>
#include <stdint.h>

/* How a packed table differs from the bytes of the table that it gives. */
enum ArgusCoding {
  ARGUS_PLAIN,
  /* 32-bit numbers, each but the first as the difference from the one before it. */
  ARGUS_DELTAS_32,
};

typedef struct {
  void *table;
  uint32_t size;
  uint32_t packed_size;
  enum ArgusCoding coding;
} ArgusPackedTable;

/* Fills every table from `packed`, which holds their blocks one after another. The process ends when
   the blocks do not give the tables, which only a damaged program can do. */
void argus_unpack_tables(const uint8_t *packed, size_t length, const ArgusPackedTable *tables, size_t count);

#endif
