int helper() {
    int x = 5;
    return x;
}

int main() {
    int x = 2;
    {
        int x = 9;
        print(x);
    }
    int y = helper();
    print(x);
    print(y);
    return x;
}
