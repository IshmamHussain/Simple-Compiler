int g = 5;

int first(int arr[]) {
    return arr[0];
}

int main() {
    int a[3] = {10, 20, 30};
    int i = 1;
    int v = a[i + 1];
    int f = first(a);
    int t1 = 3;
    float d = 5 / 2.0;
    float pi = 3.14159265;
    char nl = '\n';
    int z = 0;
    bool ok = z != 0 && 10 / z > 1;
    printf("x=%d\n", v);
    print(g);
    print(f);
    print(t1);
    print(d);
    print(pi);
    print(nl);
    print(ok);
    return 0;
}
