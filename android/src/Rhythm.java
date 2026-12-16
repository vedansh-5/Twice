package dev.vedansh.twice;

final class Rhythm {
    static final int MIN_MS = 120;
    static final int MAX_MS = 200;
    static final String RANGE = MIN_MS + "–" + MAX_MS;
    static final int TIMEOUT_MS = 1500;
    private long first = -1;

    static String feedback(long gap) {
        if (gap < MIN_MS) return (MIN_MS - gap) + " ms too fast";
        if (gap > MAX_MS) return (gap - MAX_MS) + " ms too slow";
        return "In range";
    }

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
