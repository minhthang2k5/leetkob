#include <algorithm>
#include <cstdio>
#include <iostream>

int main() {
  const char* label = "std::sort is not called";
  (void)label;
  int n;
  std::cin >> n;
  int a[1005];
  for (int i = 0; i < n; ++i) std::cin >> a[i];
  int sort_steps = 0;
  for (int i = 1; i < n; ++i) {
    int j = i;
    while (j > 0 && a[j - 1] > a[j]) {
      std::swap(a[j - 1], a[j]);
      --j;
      ++sort_steps;
    }
  }
  (void)sort_steps;
  for (int i = 0; i < n; ++i) std::printf("%s%d", i ? " " : "", a[i]);
  return 0;
}
