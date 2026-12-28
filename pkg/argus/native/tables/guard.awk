# Lets native/packed/ take the large tables out of a parser that tree-sitter generated.
#
#   awk -f guard.awk <parser.c>              puts the guards in
#   awk -v undo=1 -f guard.awk <parser.c>    takes them out again, byte for byte
#
# Before each large table it adds, under ARGUS_PACKED_TABLES, a declaration of the same name that the
# program fills when it starts to use the grammar.

undo {
  if ($0 == "#ifdef ARGUS_PACKED_TABLES") skipping = 1
  else if (skipping && $0 == "#else") skipping = 0
  else if (!skipping && $0 != "#endif /* ARGUS_PACKED_TABLES */") print
  next
}

/^static const [A-Za-z0-9_]+ ts_(parse_table|small_parse_table|small_parse_table_map|parse_actions|lex_modes|primary_state_ids)\[/ {
  name = substr($4, 1, index($4, "[") - 1)
  declaration = "static " $3 " " name "[ARGUS_ELEMENTS_" name "]"
  if (name == "ts_parse_table") declaration = declaration "[SYMBOL_COUNT]"
  print "#ifdef ARGUS_PACKED_TABLES"
  print declaration ";"
  print "#else"
  inside = 1
  found++
}

{ print }

inside && /^};/ {
  print "#endif /* ARGUS_PACKED_TABLES */"
  inside = 0
}

END {
  if (!undo && (found != 6 || inside)) {
    print "guard.awk: the parser does not have the six tables" > "/dev/stderr"
    exit 1
  }
}
