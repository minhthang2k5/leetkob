#include <iostream>
#include <string>

int main() {
    const std::string block(1024, 'X');
    // Exactly 100 MiB at most, even if the target fails to enforce an output cap.
    for (int i = 0; i < 100 * 1024 && std::cout; ++i) std::cout << block;
}
