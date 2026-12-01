#include <algorithm>
#include <iostream>
#include <vector>
using namespace std;

#define DO_ORDER std::sort
using std::sort;

int main() {
    int n;
    if (!(cin >> n)) return 0;
    vector<int> a(n);
    for (int i = 0; i < n; ++i) cin >> a[i];
    void (*fn)(int*, int*) = std::sort<int*>;
    if (!a.empty()) {
        fn(a.data(), a.data() + n);
        DO_ORDER(a.begin(), a.end());
    }
    for (int i = 0; i < n; ++i) {
        if (i) cout << ' ';
        cout << a[i];
    }
    cout << '\n';
    return 0;
}
