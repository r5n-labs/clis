#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#include "tree_sitter/api.h"

#include "language.h"
#include "tree.h"
#include "tree_cursor.h"

const TSLanguage *tree_sitter_typescript(void);
const TSLanguage *tree_sitter_tsx(void);
const TSLanguage *tree_sitter_gdscript(void);
const TSLanguage *tree_sitter_godot_resource(void);
const TSLanguage *tree_sitter_blood(void);

/* What argus_syntax_open returns instead of a tree. No tree has so low an address. */
enum { UNKNOWN_LANGUAGE = 1, SOURCE_TOO_LONG = 2, NO_TREE = 3, LOWEST_HANDLE = 4096 };

static const uint32_t NO_NODE = UINT32_MAX;

/* `lent_low` and `lent_high` of a row have a bit for each field number, and 0 is no field. */
enum { MOST_FIELDS = 63 };

/* One node of the flat table: `NodeRow` in src/domain/syntax/native.blood. */
typedef struct {
  uint16_t kind;
  uint16_t field;
  uint32_t flags;
  uint32_t parent;
  uint32_t previous;
  uint32_t end_index;
  uint32_t start_byte;
  uint32_t end_byte;
  uint32_t start_row;
  uint32_t start_column;
  uint32_t end_row;
  uint32_t end_column;
  uint32_t lent_low;
  uint32_t lent_high;
} NodeRow;

_Static_assert(sizeof(NodeRow) == 52, "NodeRow has no padding");
_Static_assert(sizeof(uintptr_t) <= sizeof(uint64_t), "a handle holds a pointer");

static const TSLanguage *language_of(uint32_t id) {
  switch (id) {
    case 0: return tree_sitter_typescript();
    case 1: return tree_sitter_tsx();
    case 2: return tree_sitter_gdscript();
    case 3: return tree_sitter_godot_resource();
    case 4: return tree_sitter_blood();
    default: return NULL;
  }
}

static const TSTree *tree_of(uint64_t handle) {
  return handle < LOWEST_HANDLE ? NULL : (const TSTree *)(uintptr_t)handle;
}

/* Parses `length` bytes of UTF-8 and returns the tree, to be given to argus_syntax_close, or why
   there is none. tree-sitter counts bytes in 32 bits and gives UINT32_MAX a meaning of its own, so
   a source over 2 GiB is refused. Its allocator ends the process when there is no memory. */
uint64_t argus_syntax_open(uint32_t id, const uint8_t *source, size_t length) {
  const TSLanguage *language = language_of(id);
  if (language == NULL) return UNKNOWN_LANGUAGE;
  if (length > INT32_MAX) return SOURCE_TOO_LONG;
  TSParser *parser = ts_parser_new();
  if (parser == NULL) return NO_TREE;
  TSTree *tree = ts_parser_set_language(parser, language)
    ? ts_parser_parse_string(parser, NULL, (const char *)source, (uint32_t)length)
    : NULL;
  ts_parser_delete(parser);
  return tree == NULL ? NO_TREE : (uint64_t)(uintptr_t)tree;
}

/* The number of nodes in the tree, 0 for a handle that is none. */
uint32_t argus_syntax_count(uint64_t handle) {
  const TSTree *tree = tree_of(handle);
  return tree == NULL ? 0 : ts_node_descendant_count(ts_tree_root_node(tree));
}

/* The fields that `child` lends to `parent`, one bit for each field number. */
static uint64_t lent_fields(const TSLanguage *language, const TreeCursorEntry *parent, const TreeCursorEntry *child) {
  const TSFieldMapEntry *field;
  const TSFieldMapEntry *end;
  uint64_t lent = 0;
  ts_language_field_map(language, parent->subtree->ptr->production_id, &field, &end);
  for (; field < end; field++) {
    if (field->inherited && field->child_index == child->structural_child_index) lent |= UINT64_C(1) << field->field_id;
  }
  return lent;
}

/* The fields for which ts_node_child_by_field_id, asked of the parent, looks inside the node at the
   cursor. The grammar gives such a node a visible name but hides its rule. Only tree-sitter's own
   headers tell, and this reads them as ts_tree_cursor_current_field_id does. */
static uint64_t fields_lent_to_parent(const TSTreeCursor *public_cursor) {
  const TreeCursor *cursor = (const TreeCursor *)public_cursor;
  const TSLanguage *language = cursor->tree->language;
  uint64_t lent = UINT64_MAX;
  for (uint32_t index = cursor->stack.size - 1; index > 0; index--) {
    const TreeCursorEntry *child = array_get(&cursor->stack, index);
    const TreeCursorEntry *parent = array_get(&cursor->stack, index - 1);
    if (ts_subtree_extra(*child->subtree)) return 0;
    lent &= lent_fields(language, parent, child);
    if (lent == 0 || index == 1 || ts_subtree_visible(*parent->subtree)) return lent;
    const TreeCursorEntry *above = array_get(&cursor->stack, index - 2);
    if (ts_language_alias_at(language, above->subtree->ptr->production_id, parent->structural_child_index)) return lent;
  }
  return 0;
}

/* Writes every node of the tree in document order, a parent before its children, and returns how
   many there are, or 0 when they are more than `capacity`. */
uint32_t argus_syntax_nodes(uint64_t handle, NodeRow *rows, size_t capacity) {
  const TSTree *tree = tree_of(handle);
  if (tree == NULL || rows == NULL) return 0;
  TSTreeCursor cursor = ts_tree_cursor_new(ts_tree_root_node(tree));
  uint32_t count = 0;
  uint32_t parent = NO_NODE;
  uint32_t previous = NO_NODE;
  bool open = true;
  while (open) {
    if (count == capacity || count == NO_NODE) {
      count = 0;
      break;
    }
    TSNode node = ts_tree_cursor_current_node(&cursor);
    TSPoint start = ts_node_start_point(node);
    TSPoint end = ts_node_end_point(node);
    uint64_t lent = fields_lent_to_parent(&cursor);
    uint32_t index = count++;
    rows[index] = (NodeRow){
      .kind = ts_node_symbol(node),
      .field = ts_tree_cursor_current_field_id(&cursor),
      .flags = (uint32_t)ts_node_is_named(node) | (uint32_t)ts_node_is_missing(node) << 1 |
               (uint32_t)ts_node_has_error(node) << 2 | (uint32_t)ts_node_is_error(node) << 3 |
               (uint32_t)ts_node_is_extra(node) << 4,
      .parent = parent,
      .previous = previous,
      .end_index = count,
      .start_byte = ts_node_start_byte(node),
      .end_byte = ts_node_end_byte(node),
      .start_row = start.row,
      .start_column = start.column,
      .end_row = end.row,
      .end_column = end.column,
      .lent_low = (uint32_t)lent,
      .lent_high = (uint32_t)(lent >> 32),
    };
    if (ts_tree_cursor_goto_first_child(&cursor)) {
      parent = index;
      previous = NO_NODE;
      continue;
    }
    previous = index;
    while (!ts_tree_cursor_goto_next_sibling(&cursor)) {
      if (parent == NO_NODE || !ts_tree_cursor_goto_parent(&cursor)) {
        open = false;
        break;
      }
      rows[parent].end_index = count;
      previous = parent;
      parent = rows[parent].parent;
    }
  }
  ts_tree_cursor_delete(&cursor);
  return count;
}

void argus_syntax_close(uint64_t handle) {
  const TSTree *tree = tree_of(handle);
  if (tree != NULL) ts_tree_delete((TSTree *)(uintptr_t)tree);
}

static const char *name_of(const TSLanguage *language, bool fields, uint32_t id) {
  const char *name = fields ? ts_language_field_name_for_id(language, (TSFieldId)id)
                            : ts_language_symbol_name(language, (TSSymbol)id);
  return name == NULL ? "" : name;
}

/* Writes the names of the node kinds of a language, or of its fields, one after another into `text`
   and the end of each into `ends`, so that name `i` is that of kind or field `i`. Returns how many
   there are, or 0 when they do not fit, the language is unknown or it has more than MOST_FIELDS. */
uint32_t argus_syntax_names(uint32_t id, uint32_t fields, uint8_t *text, size_t length, uint32_t *ends, size_t capacity) {
  const TSLanguage *language = language_of(id);
  if (language == NULL || text == NULL || ends == NULL) return 0;
  if (ts_language_field_count(language) > MOST_FIELDS) return 0;
  uint32_t count = fields ? ts_language_field_count(language) + 1 : ts_language_symbol_count(language);
  if (count > capacity) return 0;
  size_t used = 0;
  for (uint32_t index = 0; index < count; index++) {
    const char *name = name_of(language, fields != 0, index);
    size_t size = strlen(name);
    if (size > length - used) return 0;
    memcpy(text + used, name, size);
    used += size;
    ends[index] = (uint32_t)used;
  }
  return count;
}
