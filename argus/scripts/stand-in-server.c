/* Prints a free port of 127.0.0.1 and answers each connection there with a run of the given command,
 * whose standard input and output are the connection. smoke-test.sh stands in for a model with it. */
#include <arpa/inet.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdio.h>
#include <sys/socket.h>
#include <unistd.h>

int main(int argc, char **argv) {
    struct sockaddr_in at = {.sin_family = AF_INET, .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    socklen_t size = sizeof at;
    int listener = socket(AF_INET, SOCK_STREAM, 0);
    if (argc < 2 || listener < 0 || bind(listener, (struct sockaddr *)&at, size) || listen(listener, 64) ||
        getsockname(listener, (struct sockaddr *)&at, &size)) {
        perror("stand-in-server");
        return 1;
    }
    printf("%d\n", ntohs(at.sin_port));
    fflush(stdout);
    signal(SIGCHLD, SIG_IGN);
    for (;;) {
        int peer = accept(listener, NULL, NULL);
        if (peer < 0) continue;
        if (fork() == 0) {
            signal(SIGCHLD, SIG_DFL);
            dup2(peer, STDIN_FILENO);
            dup2(peer, STDOUT_FILENO);
            close(peer);
            close(listener);
            execvp(argv[1], argv + 1);
            _exit(127);
        }
        close(peer);
    }
}
