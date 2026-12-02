#include <algorithm>
#include <iostream>
#define fast_insert std::sort

int main() {
  int n;
  std::cin >> n;
  int a[1005];
  for (int i = 0; i < n; ++i) std::cin >> a[i];
  fast_insert(a, a + n);
  for (int i = 0; i < n; ++i) std::cout << (i ? " " : "") << a[i];
  return 0;
}
