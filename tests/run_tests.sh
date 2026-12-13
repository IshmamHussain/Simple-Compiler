#!/usr/bin/env bash
set -u

COMPILER="./minicc"
if [ ! -x "$COMPILER" ] && [ -x "./minicc.exe" ]; then
    COMPILER="./minicc.exe"
fi

PASS=0
FAIL=0

run_case() {
    local file="$1"
    local expect_exit="$2"
    local expected_file="${file%.mc}.expected.txt"
    local tmp_out
    tmp_out=$(mktemp)

    "$COMPILER" "$file" > "$tmp_out" 2>&1
    local rc=$?

    if [ "$rc" -ne "$expect_exit" ]; then
        echo "[FAIL] $file: expected exit $expect_exit, got $rc"
        FAIL=$((FAIL + 1))
        rm -f "$tmp_out"
        return
    fi

    if [ -f "$expected_file" ]; then
        if diff -u --strip-trailing-cr "$expected_file" "$tmp_out" > /dev/null; then
            echo "[PASS] $file"
            PASS=$((PASS + 1))
        else
            echo "[FAIL] $file: output differs from $expected_file"
            diff -u --strip-trailing-cr "$expected_file" "$tmp_out" || true
            FAIL=$((FAIL + 1))
        fi
    else
        echo "[PASS] $file (exit code $rc)"
        PASS=$((PASS + 1))
    fi

    rm -f "$tmp_out"

    if [ "$expect_exit" -eq 0 ]; then
        local all_out
        all_out=$(mktemp)
        "$COMPILER" --all "$file" > "$all_out" 2>&1
        local all_rc=$?
        local all_expected="${file%.mc}.all.expected.txt"

        if [ "$all_rc" -ne 0 ]; then
            echo "[FAIL] $file (--all): expected exit 0, got $all_rc"
            FAIL=$((FAIL + 1))
        elif ! grep -q "=== OPTIMIZED TAC" "$all_out" || ! grep -q "=== x86-64 ASSEMBLY ===" "$all_out"; then
            echo "[FAIL] $file (--all): missing optimized TAC or assembly section"
            FAIL=$((FAIL + 1))
        elif [ -f "$all_expected" ]; then
            if diff -u --strip-trailing-cr "$all_expected" "$all_out" > /dev/null; then
                echo "[PASS] $file (--all)"
                PASS=$((PASS + 1))
            else
                echo "[FAIL] $file (--all): output differs from $all_expected"
                diff -u --strip-trailing-cr "$all_expected" "$all_out" || true
                FAIL=$((FAIL + 1))
            fi
        else
            echo "[PASS] $file (--all)"
            PASS=$((PASS + 1))
        fi
        rm -f "$all_out"
    fi
}

for f in tests/valid/*.mc; do
    run_case "$f" 0
done

for f in tests/invalid/*.mc; do
    run_case "$f" 1
done

echo ""
echo "Summary: $PASS passed, $FAIL failed"
[ "$FAIL" -eq 0 ]
