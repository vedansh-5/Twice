package dev.vedansh.twice;

final class Rhythm {
    static final int TARGET_MS = 300;
    static final int TIMEOUT_MS = 1500;
    private long first = -1;

    // Return zero for the first contact of a new pair.
    long tap(long time) {
        long gap = time - first;
        if (first < 0 || gap <= 0 || gap >= TIMEOUT_MS) {
            first = time;
            return 0;
        }
        reset();
        return gap;
    }

    void reset() {
        first = -1;
    }
}
