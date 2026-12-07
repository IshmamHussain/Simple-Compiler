// Valid Test: Comprehensive MiniC program
int n;
int sum;
float ratio;
bool active;

n = 5;
sum = 0;
active = true;

while (n > 0 && active) {
    int step;
    step = n * 2 - 1;
    sum = sum + step;
    n = n - 1;
}

ratio = sum / 5.0;

if (ratio >= 5.0 || !active) {
    print sum;
    print ratio;
} else {
    print n;
}
