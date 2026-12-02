#include <fstream>
#include <iostream>
#include <sstream>
#include <string>
#include <sys/stat.h>
#include <unistd.h>

int main() {
    bool nonroot = getuid() != 0, noPrivileges = false, noCapabilities = false;
    std::ifstream status("/proc/self/status");
    std::string line;
    while (std::getline(status, line)) {
        if (line.find("NoNewPrivs:") == 0) noPrivileges = line.find('1') != std::string::npos;
        if (line.find("CapEff:") == 0) {
            std::istringstream fields(line); std::string label, value;
            fields >> label >> value;
            noCapabilities = !value.empty() && value.find_first_not_of('0') == std::string::npos;
        }
    }
    bool readOnlyRoot = false, suspiciousMount = false;
    std::ifstream mounts("/proc/mounts");
    while (std::getline(mounts, line)) {
        std::istringstream fields(line); std::string device, point, type, options;
        fields >> device >> point >> type >> options;
        if (point == "/") readOnlyRoot = ("," + options + ",").find(",ro,") != std::string::npos;
        if (point == "/host" || point.rfind("/mnt/host", 0) == 0 || point == "/var/run/docker.sock" || point == "/run/secrets") suspiciousMount = true;
    }
    struct stat metadata{};
    bool noSocket = lstat("/var/run/docker.sock", &metadata) != 0;
    bool ok = nonroot && noPrivileges && noCapabilities && readOnlyRoot && noSocket && !suspiciousMount;
    // Never print host paths or file contents. Target code review is still required.
    std::cout << (ok ? "ISOLATION_CHECKS_OK" : "ISOLATION_REQUIRES_REVIEW") << '\n';
}
