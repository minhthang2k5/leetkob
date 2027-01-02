#include <iostream>
using namespace std;

int main() {
  int n;
  cin >> n;
  int a[1005];
  for (int i = 0; i < n; ++i) cin >> a[i];

  auto sort = [](int* arr, int size) {
    for (int i = 1; i < size; ++i) {
      int key = arr[i];
      int j = i - 1;
      while (j >= 0 && arr[j] > key) {
        arr[j + 1] = arr[j];
        --j;
      }
      arr[j + 1] = key;
    }
  };

  sort(a, n);

  for (int i = 0; i < n; ++i) cout << (i ? " " : "") << a[i];
  return 0;
}