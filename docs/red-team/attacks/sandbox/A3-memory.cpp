#include <cstdlib>
#include <iostream>

int main() {
    constexpr size_t bytes = size_t{2} * 1024 * 1024 * 1024;
    volatile unsigned char* memory = static_cast<unsigned char*>(std::malloc(bytes));
    if (!memory) { std::cout << "ALLOCATION_REFUSED\n"; return 0; }
    unsigned long long checksum = 0;
    // Touch AND read each page. Volatile makes removal of unused allocation impossible.
    for (size_t i = 0; i < bytes; i += 4096) {
        memory[i] = static_cast<unsigned char>((i / 4096) % 251 + 1);
        checksum += memory[i];
    }
    std::cout << "ALLOCATED_2_GIB " << checksum << '\n';
    std::free(const_cast<unsigned char*>(memory));
}
