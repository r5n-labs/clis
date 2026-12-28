# Moves rows between the dense and the sparse table of a parser that tree-sitter generated.
#
#   awk -v dense=<states> -f sparse-tables.awk <parser.c>
#
# Prints the parser with its first <states> states in the dense table and all others in the sparse one,
# written as tree-sitter writes them. So `dense=2` makes the tables as sparse as the runtime allows, and
# the number of states that were dense before gives back the parser as it was, byte for byte.

function number(text) {
  gsub(/[^0-9]/, "", text)
  return text + 0
}

# The places in the sparse table move by `shift` when rows come before them or leave it.
function shifted(text) {
  return number(text) + shift
}

# Keeps the row of the dense table that was read as a row of the sparse one: a group for every action,
# the shortest first.
function keep_sparse_row(    i, j, key) {
  for (i = 2; i <= groups; i++) {
    key = keys[i]
    for (j = i - 1; j > 0 && is_before(key, keys[j]); j--) keys[j + 1] = keys[j]
    keys[j + 1] = key
  }
  starts[state] = length_kept
  kept[state] = "  [" length_kept "] = " groups ",\n"
  length_kept++
  for (i = 1; i <= groups; i++) {
    key = keys[i]
    kept[state] = kept[state] "    " key ", " size[key] ",\n" symbols[key]
    length_kept += 2 + size[key]
    delete size[key]
    delete symbols[key]
  }
  groups = 0
}

function is_before(a, b) {
  if (size[a] != size[b]) return size[a] < size[b]
  if (substr(a, 1, 1) != substr(b, 1, 1)) return a < b
  return number(a) < number(b)
}

# Prints the row of the sparse table that was read as a row of the dense one: rules before tokens.
function print_dense_row(    i) {
  print "  [STATE(" state ")] = {"
  for (i = 0; i < count["SYMBOL_COUNT"] + count["TOKEN_COUNT"]; i++) {
    if (!(i in entry)) continue
    print entry[i]
    delete entry[i]
  }
  print "  },"
}

BEGIN {
  order["ts_builtin_sym_end"] = 0
  length_kept = 0
}

/^#define / { count[$2] = $3 }
/^#define LARGE_STATE_COUNT / { $3 = dense }

/^enum ts_symbol_identifiers / { table = "symbols" }
/^static const uint16_t ts_parse_table\[/ { table = "dense" }
/^static const uint16_t ts_small_parse_table\[/ {
  table = "sparse"
  state = count["LARGE_STATE_COUNT"] - 1
  if (held) waiting = waiting $0 "\n"
  else {
    print
    for (i = dense; i <= state; i++) printf "%s", kept[i]
    shift = length_kept
  }
  next
}
/^static const uint32_t ts_small_parse_table_map\[/ {
  table = "places"
  print
  for (i = dense; i < count["LARGE_STATE_COUNT"]; i++) print "  [SMALL_STATE(" i ")] = " starts[i] ","
  next
}
/^};/ {
  if (table == "dense" && dense > count["LARGE_STATE_COUNT"]) held = 1
  table = ""
}

table == "symbols" && $2 == "=" { order[$1] = number($3) }

table == "dense" && /^  \[/ { state = number($1) }
table == "dense" && state >= dense {
  if (/^    /) {
    key = substr($3, 1, length($3) - 1)
    if (!(key in size)) keys[++groups] = key
    size[key]++
    symbols[key] = symbols[key] "      " substr($1, 2, length($1) - 2) ",\n"
  } else if (/^  }/) keep_sparse_row()
  next
}

table == "sparse" && /^  \[/ {
  if (state >= count["LARGE_STATE_COUNT"] && state < dense) print_dense_row()
  state++
  if (state == dense && held) {
    printf "%s", waiting
    held = 0
    shift = -number($1)
  }
  if (state >= dense) print "  [" shifted($1) "] = " $3
  next
}
table == "sparse" && state < dense {
  if (/^    [A-Z]/) key = substr($1, 1, length($1) - 1)
  else {
    symbol = substr($1, 1, length($1) - 1)
    place = order[symbol]
    if (place < count["TOKEN_COUNT"]) place += count["SYMBOL_COUNT"]
    entry[place] = "    [" symbol "] = " key ","
  }
  next
}

table == "places" && /^  \[/ {
  if (number($1) >= dense) print "  " $1 " = " shifted($3) ","
  next
}

held { waiting = waiting $0 "\n"; next }
{ print }
