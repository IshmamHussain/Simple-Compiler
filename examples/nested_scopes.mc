/* Demonstrates arithmetic precedence, floating-point promotion,
   logical expressions, and nested block scoping */
int a;
int b;
int c;
float avg;
bool ok;

a = 5;
b = 10;
c = a + b * 2;
avg = c / 2.0;
ok = (c > 20) && !(a == b);

if (ok) {
    int temp;
    temp = c % 4;
    print temp;
} else {
    float fallback;
    fallback = avg - 1.5;
    print fallback;
}

print avg;
