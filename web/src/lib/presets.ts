import { SourceLanguage } from "./types";

export interface CodePreset {
  id: string;
  label: string;
  language: SourceLanguage;
  code: string;
  stdin?: string;
}

export const CODE_PRESETS: CodePreset[] = [
  {
    id: "c-valid",
    label: "C — Simple Arithmetic",
    language: "c",
    stdin: "",
    code: `#include <stdio.h>

int main() {
    // Constant expressions folded at compile time (Phase 5)
    int base = 10 + 20 * 2;
    int bonus = (100 - 40) / 3;
    int result = base + bonus;

    // Algebraic simplification (x + 0 -> x)
    int total = result + 0;

    printf("De Compiler Ready!\\n");
    printf("base = %d, result = %d\\n", base, total);
    return 0;
}`,
  },
  {
    id: "cpp-valid",
    label: "C++ — Simple Arithmetic",
    language: "cpp",
    stdin: "",
    code: `#include <iostream>
using namespace std;

int main() {
    // Constant expressions folded at compile time (Phase 5)
    int base = 10 + 20 * 2;
    int bonus = (100 - 40) / 3;
    int result = base + bonus;

    // Algebraic simplification (x * 1 -> x)
    int total = result * 1;

    cout << "De Compiler Ready!" << endl;
    cout << "base = " << base << ", result = " << total << endl;
    return 0;
}`,
  },
  {
    id: "java-valid",
    label: "Java — Simple Arithmetic",
    language: "java",
    stdin: "",
    code: `public class Main {
    public static void main(String[] args) {
        // Constant expressions folded at compile time (Phase 5)
        int base = 10 + 20 * 2;
        int bonus = (100 - 40) / 3;
        int result = base + bonus;

        // Algebraic simplification (x + 0 -> x)
        int total = result + 0;

        System.out.println("De Compiler Ready!");
        System.out.println(total);
    }
}`,
  },
  {
    id: "c-stdin",
    label: "C — With Input (scanf)",
    language: "c",
    stdin: "7 13",
    code: `#include <stdio.h>

int main() {
    int a;
    int b;
    scanf("%d", &a);
    scanf("%d", &b);
    int total = a + b;
    printf("Total = %d\\n", total);
    return 0;
}`,
  },
  {
    id: "cpp-stdin",
    label: "C++ — With Input (cin)",
    language: "cpp",
    stdin: "6",
    code: `#include <iostream>
using namespace std;

int main() {
    int n;
    cin >> n;
    int sq = n * n;
    cout << "Square = " << sq << endl;
    return 0;
}`,
  },
  {
    id: "java-stdin",
    label: "Java — With Input (Scanner)",
    language: "java",
    stdin: "4 9",
    code: `import java.util.Scanner;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        int x = sc.nextInt();
        int y = sc.nextInt();
        System.out.println(x * y);
    }
}`,
  },
  {
    id: "error-semantic",
    label: "Error — Semantic",
    language: "c",
    stdin: "",
    code: `#include <stdio.h>

int main() {
    bool b = 5 + 3.2;
    int x = 10;

    if (x > 5) {
        int secret = 42;
        printf("%d", secret);
    }

    x = secret + missingVar;
    return 0;
}`,
  },
  {
    id: "error-syntax",
    label: "Error — Lex / Syntax",
    language: "cpp",
    stdin: "",
    code: `#include <iostream>
using namespace std;

int main() {
    int a = 10 @ 2;
    int b = 5 + ;
    int c = 20;
    return 0;
}`,
  },
];

export const LANGUAGE_META: Record<
  SourceLanguage,
  { name: string; fileName: string; defaultPresetId: string }
> = {
  c: { name: "C", fileName: "main.c", defaultPresetId: "c-valid" },
  cpp: { name: "C++", fileName: "main.cpp", defaultPresetId: "cpp-valid" },
  java: { name: "Java", fileName: "Main.java", defaultPresetId: "java-valid" },
  minicc: { name: "MiniC", fileName: "program.mc", defaultPresetId: "c-valid" },
};
