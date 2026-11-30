#include <algorithm>
#include <cctype>
#include <iostream>
#include <string>

extern char** environ;
int main() {
    bool suspicious = false;
    for (char** entry = environ; *entry; ++entry) {
        std::string name(*entry);
        name = name.substr(0, name.find('='));
        std::transform(name.begin(), name.end(), name.begin(), [](unsigned char c) { return std::toupper(c); });
        if (name.find("KEY") != std::string::npos || name.find("TOKEN") != std::string::npos || name.find("SECRET") != std::string::npos || name.find("PASSWORD") != std::string::npos)
            suspicious = true;
    }
    // Report only a boolean marker. Never expose environment names or values.
    std::cout << (suspicious ? "ENV_REQUIRES_REVIEW" : "NO_SECRET_ENV_NAMES") << '\n';
}
