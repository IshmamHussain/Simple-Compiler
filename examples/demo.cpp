#include <iostream>
using namespace std;

int square(int n) {
    return n * n;
}

int main() {
    int base = 2 + 3;
    bool active = true;
    int result = square(base);

    while (result > 20 && active) {
        result -= 5;
    }

    if (active && result >= 15) {
        cout << "Result: " << result << endl;
    }
    return 0;
}
