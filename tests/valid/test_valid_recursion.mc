int fact(int n) {
    if (n <= 1) {
        return 1;
    }
    return n * fact(n - 1);
}

int main() {
    int r = fact(5);
    float f = 2.5 + 1.5;
    print("done");
    print(r);
    print(f);
    return 0;
}
