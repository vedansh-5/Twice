package dev.vedansh.twice;

public final class RhythmTest {
    public static void main(String[] args) {
        Rhythm taps = new Rhythm();
        for (long gap : new long[]{120, 125, 150, 180, 200}) {
            assert Rhythm.feedback(gap).equals("In range");
        }
        assert Rhythm.feedback(119).equals("1 ms too fast");
        assert Rhythm.feedback(201).equals("1 ms too slow");
        assert taps.tap(0) == 0;
        assert taps.tap(150) == 150;
        assert taps.tap(500) == 0;
        assert taps.tap(768) == 268;
        assert taps.tap(960) == 0;
        assert taps.tap(4000) == 0;
        assert taps.tap(4330) == 330;
        assert taps.tap(5200) == 0;
        taps.reset();
        assert taps.tap(5500) == 0;
        assert taps.tap(5650) == 150;
        System.out.println("Tap intervals, pair reset, late taps and pause passed");
    }
}
