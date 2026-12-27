#include <stdio.h>
#include <wctype.h>

enum { LAST_CODE_POINT = 0x10FFFF };

static const struct {
  const char *name;
  int (*holds)(uint32_t);
} CLASSES[] = {{"iswspace", iswspace}, {"iswalpha", iswalpha}, {"iswalnum", iswalnum}, {"iswdigit", iswdigit}};

/* Prints the first and the last code point of each range of characters that a class holds. */
int main(void) {
  for (size_t i = 0; i < sizeof CLASSES / sizeof CLASSES[0]; i++) {
    int before = 0;
    printf("%s", CLASSES[i].name);
    for (uint32_t c = 0; c <= LAST_CODE_POINT + 1; c++) {
      int now = c <= LAST_CODE_POINT && CLASSES[i].holds(c);
      if (now && !before) printf(" %x", c);
      if (before && !now) printf("-%x", c - 1);
      before = now;
    }
    printf("\n");
  }
  return 0;
}
