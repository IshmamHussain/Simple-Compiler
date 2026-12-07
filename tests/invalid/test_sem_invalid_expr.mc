// Invalid Test: Invalid expressions (Section 4.5)
int a;
float f;
bool b;

a = 5;
f = 2.5;
b = true;

b = a && 1;
b = !a;
a = f % 2;
b = b < true;
a = b + 1;
