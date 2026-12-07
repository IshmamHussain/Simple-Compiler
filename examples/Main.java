import java.util.*;

public class Main {
    static int multiply(int a, int b) {
        return a * b;
    }

    public static void main(String[] args) {
        int a = 3 + 3;
        int b = 7;
        boolean ok = true;
        int prod = multiply(a, b);

        if (ok && prod > 40) {
            System.out.println(prod);
        } else {
            System.out.println(a);
        }
    }
}
