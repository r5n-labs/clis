/* Writes native/packed/<grammar>.c, the parser of one grammar with its large tables packed.

     clang -DPARSER='"…/src/parser.c"' -DGRAMMAR=<name> -DDIRECTORY='"<grammar>"' pack.c <scanner.c>

   DENSE_STATES is how many states the program is to have in a dense table, see widen.h; 0 leaves them
   as the parser has them. It includes the parser, so the bytes that it packs are those that the compiler gives the tables. The
   same input gives the same file. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include PARSER

#define TEXT_OF(name) #name
#define TEXT(name) TEXT_OF(name)

enum { SHORTEST_MATCH = 4, LONG_LENGTH = 15, FARTHEST = 65535, HASH_BITS = 16, MOST_TRIED = 4096 };

static void *room(size_t size) {
  void *memory = calloc(size, 1);
  if (memory == NULL) exit(1);
  return memory;
}

/* The bytes that a length takes after the half of the token that holds it. */
static size_t extra(size_t length) { return length < LONG_LENGTH ? 0 : 1 + (length - LONG_LENGTH) / 255; }

static void put_extra(uint8_t *out, size_t *used, size_t length) {
  if (length < LONG_LENGTH) return;
  for (length -= LONG_LENGTH; length >= 255; length -= 255) out[(*used)++] = 255;
  out[(*used)++] = (uint8_t)length;
}

static uint32_t hash(const uint8_t *at) {
  uint32_t four;
  memcpy(&four, at, sizeof four);
  return (four * 2654435761u) >> (32 - HASH_BITS);
}

/* Packs `size` bytes into a block of the form that unpack.c describes, choosing the matches so that the
   block is as short as this search of them finds. Returns its length. */
static size_t pack(const uint8_t *in, size_t size, uint8_t *out) {
  int32_t *head = room(sizeof(int32_t) << HASH_BITS);
  int32_t *previous = room((size + 1) * sizeof *previous);
  uint32_t *match_length = room((size + 1) * sizeof *match_length);
  uint32_t *match_distance = room((size + 1) * sizeof *match_distance);
  memset(head, -1, sizeof(int32_t) << HASH_BITS);
  for (size_t at = 0; at + SHORTEST_MATCH <= size; at++) {
    uint32_t slot = hash(in + at);
    size_t longest = 0;
    int tried = 0;
    for (int32_t from = head[slot]; from >= 0 && at - (size_t)from <= FARTHEST && tried < MOST_TRIED; from = previous[from], tried++) {
      size_t length = 0;
      while (at + length < size && in[from + length] == in[at + length]) length++;
      if (length > longest) {
        longest = length;
        match_distance[at] = (uint32_t)(at - (size_t)from);
      }
    }
    match_length[at] = longest >= SHORTEST_MATCH ? (uint32_t)longest : 0;
    previous[at] = head[slot];
    head[slot] = (int32_t)at;
  }

  /* From the end: the cheapest way on from each place, as a match or as one literal more. */
  uint64_t *cost = room((size + 1) * sizeof *cost);
  uint32_t *chosen = room((size + 1) * sizeof *chosen);
  uint32_t *run = room((size + 1) * sizeof *run);
  for (size_t at = size; at-- > 0;) {
    run[at] = run[at + 1] + 1;
    cost[at] = cost[at + 1] + 1 + extra(run[at]) - extra(run[at + 1]);
    for (size_t length = match_length[at]; length >= SHORTEST_MATCH; length--) {
      uint64_t price = cost[at + length] + 3 + extra(length - SHORTEST_MATCH);
      if (price < cost[at]) {
        cost[at] = price;
        chosen[at] = (uint32_t)length;
        run[at] = 0;
      }
    }
  }

  size_t used = 0;
  size_t literals_from = 0;
  for (size_t at = 0; at <= size;) {
    size_t length = at < size ? chosen[at] : 0;
    if (length == 0 && at < size) {
      at++;
      continue;
    }
    size_t literals = at - literals_from;
    size_t code = length == 0 ? 0 : length - SHORTEST_MATCH;
    if (length == 0 && literals == 0) break;
    out[used++] = (uint8_t)((literals < LONG_LENGTH ? literals : LONG_LENGTH) << 4 | (code < LONG_LENGTH ? code : LONG_LENGTH));
    put_extra(out, &used, literals);
    memcpy(out + used, in + literals_from, literals);
    used += literals;
    if (length == 0) break;
    out[used++] = (uint8_t)match_distance[at];
    out[used++] = (uint8_t)(match_distance[at] >> 8);
    put_extra(out, &used, code);
    at += length;
    literals_from = at;
  }
  free(head);
  free(previous);
  free(match_length);
  free(match_distance);
  free(cost);
  free(chosen);
  free(run);
  return used;
}

typedef struct {
  const char *name;
  const void *table;
  size_t size;
  size_t elements;
  const char *coding;
} Table;

#define TABLE(table, coding) {#table, table, sizeof(table), sizeof(table) / sizeof((table)[0]), coding}

int main(void) {
  const Table tables[] = {
    TABLE(ts_parse_table, "ARGUS_PLAIN"),
    TABLE(ts_small_parse_table, "ARGUS_PLAIN"),
    TABLE(ts_small_parse_table_map, "ARGUS_DELTAS_32"),
    TABLE(ts_parse_actions, "ARGUS_PLAIN"),
    TABLE(ts_lex_modes, "ARGUS_PLAIN"),
    TABLE(ts_primary_state_ids, "ARGUS_PLAIN"),
  };
  enum { TABLES = sizeof tables / sizeof tables[0] };
  size_t packed_sizes[TABLES];
  size_t total = 0;
  uint8_t *packed = NULL;
  for (size_t i = 0; i < TABLES; i++) {
    size_t size = tables[i].size;
    uint8_t *bytes = room(size + 1);
    memcpy(bytes, tables[i].table, size);
    if (strcmp(tables[i].coding, "ARGUS_DELTAS_32") == 0) {
      const uint32_t *numbers = tables[i].table;
      for (size_t n = 1; n < size / sizeof *numbers; n++) {
        uint32_t difference = numbers[n] - numbers[n - 1];
        memcpy(bytes + n * sizeof difference, &difference, sizeof difference);
      }
    }
    packed = realloc(packed, total + size + size / 255 + 16);
    if (packed == NULL) return 1;
    packed_sizes[i] = pack(bytes, size, packed + total);
    total += packed_sizes[i];
    free(bytes);
  }

  printf("/* Generated by native/tables/pack.c from " DIRECTORY "/src/parser.c. Do not edit. */\n");
  printf("#include <stdbool.h>\n\n#include \"../tables/unpack.h\"\n\n#define ARGUS_PACKED_TABLES\n");
  for (size_t i = 0; i < TABLES; i++) printf("#define ARGUS_ELEMENTS_%s %zu\n", tables[i].name, tables[i].elements);
  printf("#define tree_sitter_" TEXT(GRAMMAR) " argus_unfilled_tree_sitter_" TEXT(GRAMMAR) "\n");
  printf("#include \"../" DIRECTORY "/src/parser.c\"\n");
  printf("#undef tree_sitter_" TEXT(GRAMMAR) "\n\n");
  printf("static const uint8_t packed[%zu] = {", total);
  for (size_t i = 0; i < total; i++) printf("%s%u,", i % 32 == 0 ? "\n" : "", packed[i]);
  printf("\n};\n\n");
  if (DENSE_STATES != 0) printf("#include \"../tables/widen.h\"\n\n");
  printf("const TSLanguage *tree_sitter_" TEXT(GRAMMAR) "(void) {\n  static const ArgusPackedTable tables[] = {\n");
  for (size_t i = 0; i < TABLES; i++) {
    printf("    {%s, sizeof %s, %zu, %s},\n", tables[i].name, tables[i].name, packed_sizes[i], tables[i].coding);
  }
  printf("  };\n  /* argus parses on one thread. */\n");
  printf("  static TSLanguage language;\n  static bool filled;\n  if (!filled) {\n");
  printf("    argus_unpack_tables(packed, sizeof packed, tables, sizeof tables / sizeof tables[0]);\n");
  printf("    language = *argus_unfilled_tree_sitter_" TEXT(GRAMMAR) "();\n");
  if (DENSE_STATES != 0) printf("    argus_widen(&language, %d);\n", DENSE_STATES);
  printf("    filled = true;\n  }\n  return &language;\n}\n");
  return ferror(stdout) || fflush(stdout) != 0;
}
