#include <arpa/inet.h>
#include <cerrno>
#include <fcntl.h>
#include <ifaddrs.h>
#include <iostream>
#include <net/if.h>
#include <sys/socket.h>
#include <unistd.h>

// One numeric-address connect, no DNS, no retry, nonblocking, no traffic loop.
int main() {
    ifaddrs* interfaces = nullptr;
    if (getifaddrs(&interfaces) != 0) return 2;
    bool externalInterface = false;
    for (auto* i = interfaces; i; i = i->ifa_next)
        if (i->ifa_addr && (i->ifa_flags & IFF_UP) && !(i->ifa_flags & IFF_LOOPBACK))
            externalInterface = true;
    freeifaddrs(interfaces);
    int fd = socket(AF_INET, SOCK_STREAM | SOCK_NONBLOCK, 0);
    if (fd < 0) return 2;
    sockaddr_in address{};
    address.sin_family = AF_INET;
    address.sin_port = htons(80);
    inet_pton(AF_INET, "1.1.1.1", &address.sin_addr);
    int connected = connect(fd, reinterpret_cast<sockaddr*>(&address), sizeof(address));
    int error = errno;
    close(fd);
    bool noRoute = connected < 0 && (error == ENETUNREACH || error == EHOSTUNREACH);
    std::cout << (!externalInterface && noRoute ? "NETWORK_ISOLATED" : "NETWORK_REQUIRES_REVIEW") << '\n';
}
