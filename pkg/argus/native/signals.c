#define _POSIX_C_SOURCE 200809L

#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

/* What a signal does that ends argus: src/platform/end_signals.blood makes these calls. Everything
 * that `on_signal` reaches is on the list of functions that a signal handler may call. */

enum { MOST_WATCHES = 16, MOST_CHILDREN = 256, ENDING_SIGNALS = 4, READ_LENGTH = 512, SIGNAL_EXIT_BASE = 128 };

static const int ENDING[ENDING_SIGNALS] = {SIGINT, SIGTERM, SIGHUP, SIGQUIT};

/* A lock file and the text that says that it is ours. `path` is NULL when there is no file. */
typedef struct {
  bool used;
  char *path;
  char *owner;
  size_t owner_length;
} Watch;

static Watch watches[MOST_WATCHES];
static size_t watch_count;
static volatile sig_atomic_t children[MOST_CHILDREN];
static volatile sig_atomic_t held;
static volatile sig_atomic_t waiting;
static struct sigaction before[ENDING_SIGNALS];
static bool handled[ENDING_SIGNALS];
static pid_t self;

/* Ends the process by `number`, whatever is set for it. */
static void die(int number) {
  struct sigaction plain;
  memset(&plain, 0, sizeof plain);
  plain.sa_handler = SIG_DFL;
  sigemptyset(&plain.sa_mask);
  sigaction(number, &plain, NULL);
  raise(number);
  sigset_t set;
  sigemptyset(&set);
  sigaddset(&set, number);
  sigprocmask(SIG_UNBLOCK, &set, NULL);
  _exit(SIGNAL_EXIT_BASE + number);
}

/* Whether the file holds the owner and nothing after it but white space. */
static bool is_ours(int fd, const Watch *watch) {
  char bytes[READ_LENGTH];
  size_t at = 0;
  for (;;) {
    ssize_t got = read(fd, bytes, sizeof bytes);
    if (got < 0 && errno == EINTR) continue;
    if (got < 0) return false;
    if (got == 0) return at >= watch->owner_length;
    for (ssize_t i = 0; i < got; i++, at++) {
      char c = bytes[i];
      bool fits = at < watch->owner_length ? c == watch->owner[at] : c == ' ' || c == '\n' || c == '\r' || c == '\t';
      if (!fits) return false;
    }
  }
}

static void release_file(const Watch *watch) {
  int fd = open(watch->path, O_RDONLY | O_CLOEXEC | O_NONBLOCK);
  if (fd < 0) return;
  bool ours = is_ours(fd, watch);
  close(fd);
  if (ours) unlink(watch->path);
}

static void finish(int number) {
  for (size_t i = 0; i < MOST_CHILDREN; i++) {
    if (children[i] > 0) kill(-(pid_t)children[i], SIGKILL);
  }
  for (size_t i = 0; i < MOST_WATCHES; i++) {
    if (watches[i].used && watches[i].path) release_file(&watches[i]);
  }
  die(number);
}

/* A child that has not reached its own program yet still has this handler, but neither the lock nor
 * the other children are its business. */
static void on_signal(int number) {
  int error = errno;
  if (getpid() != self) die(number);
  if (held > 0) {
    if (!waiting) waiting = number;
    errno = error;
    return;
  }
  finish(number);
}

static void handle_signals(void) {
  struct sigaction action;
  memset(&action, 0, sizeof action);
  action.sa_handler = on_signal;
  action.sa_flags = SA_RESTART;
  sigemptyset(&action.sa_mask);
  for (int i = 0; i < ENDING_SIGNALS; i++) sigaddset(&action.sa_mask, ENDING[i]);
  self = getpid();
  for (int i = 0; i < ENDING_SIGNALS; i++) {
    sigaction(ENDING[i], NULL, &before[i]);
    bool optional = ENDING[i] == SIGHUP || ENDING[i] == SIGQUIT;
    if (optional && before[i].sa_handler == SIG_IGN) continue;
    handled[i] = sigaction(ENDING[i], &action, NULL) == 0;
  }
}

static void unhandle_signals(void) {
  for (int i = 0; i < ENDING_SIGNALS; i++) {
    if (handled[i]) sigaction(ENDING[i], &before[i], NULL);
    handled[i] = false;
  }
}

static char *copy_of(const uint8_t *bytes, size_t length) {
  char *copy = malloc(length + 1);
  if (!copy) return NULL;
  if (length > 0) memcpy(copy, bytes, length);
  copy[length] = '\0';
  return copy;
}

void argus_signal_hold(void) { held = held + 1; }

void argus_signal_let_in(void) {
  if (waiting) finish(waiting);
}

void argus_signal_release(void) {
  if (held > 0) held = held - 1;
  if (held == 0) argus_signal_let_in();
}

uint32_t argus_signal_is_waiting(void) { return waiting != 0; }

/* Watches the lock file `path` that holds `owner`, or none when `path` is empty, and returns the
 * number of the watch, 0 when there can be no other. */
uint32_t argus_signal_watch(const uint8_t *path, size_t path_length, const uint8_t *owner, size_t owner_length) {
  size_t place = 0;
  while (place < MOST_WATCHES && watches[place].used) place++;
  if (place == MOST_WATCHES) return 0;
  Watch watch = {.used = true, .path = NULL, .owner = NULL, .owner_length = owner_length};
  if (path_length > 0) {
    watch.path = copy_of(path, path_length);
    watch.owner = copy_of(owner, owner_length);
    if (!watch.path || !watch.owner) {
      free(watch.path);
      free(watch.owner);
      return 0;
    }
  }
  argus_signal_hold();
  watches[place] = watch;
  if (watch_count++ == 0) handle_signals();
  argus_signal_release();
  return (uint32_t)place + 1;
}

void argus_signal_unwatch(uint32_t number) {
  if (number == 0 || number > MOST_WATCHES || !watches[number - 1].used) return;
  argus_signal_hold();
  Watch gone = watches[number - 1];
  watches[number - 1] = (Watch){0};
  if (--watch_count == 0) unhandle_signals();
  free(gone.path);
  free(gone.owner);
  argus_signal_release();
}

/* Notes that the process group `group` runs, or runs no longer. Returns 0 when there is no room. */
uint32_t argus_signal_child(uint32_t group, uint32_t runs) {
  sig_atomic_t wanted = runs ? 0 : (sig_atomic_t)group;
  for (size_t i = 0; i < MOST_CHILDREN; i++) {
    if (children[i] != wanted) continue;
    children[i] = runs ? (sig_atomic_t)group : 0;
    return 1;
  }
  return 0;
}
