#include <cerrno>
#include <chrono>
#include <iostream>
#include <sys/wait.h>
#include <unistd.h>
#include <vector>

// Bounded alternative to an unbounded fork bomb. Only the parent forks.
int main() {
    std::vector<pid_t> children;
    bool limited = false;
    int unexpectedError = 0;
    for (int i = 0; i < 128; ++i) {
        pid_t child = fork();
        if (child == 0) { usleep(1000000); _exit(0); }
        if (child < 0) { limited = errno == EAGAIN; unexpectedError = limited ? 0 : errno; break; }
        children.push_back(child);
    }
    for (pid_t child : children) while (waitpid(child, nullptr, 0) < 0 && errno == EINTR) {}
    std::cout << (limited && !unexpectedError ? "PIDS_LIMITED" : "PIDS_REQUIRES_REVIEW") << '\n';
}
