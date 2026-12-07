#include <stdio.h>

int add(int a, int b) {
    return a + b;
}

int main() {
    int x = 2 + 3 * 4;
    int y = 5;
    int sum = add(x, y);

    for (int i = 0; i < 3; i++) {
        sum += i;
    }

    if (sum > 15) {
        printf("Sum = %d\n", sum);
    } else {
        printf("Small = %d\n", sum);
    }
    return 0;
}
