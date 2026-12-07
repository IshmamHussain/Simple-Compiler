// Invalid Test: Scope violation - using inner-block variable outside block (Section 4.5)
int outer;
outer = 1;

if (outer == 1) {
    int secret;
    secret = 42;
    print secret;
}

print secret;
