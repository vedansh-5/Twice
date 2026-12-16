![Twice. Timing concept showing two pinches about 300 ms apart and one count on an awake watch.](docs/twice.svg)

**Twice** explores whether touching your thumb and index finger together twice on the watch hand can wake an Amazfit Active 2 Round Premium.

**Feasibility study** · The illustration shows a proposed screen. No on-wrist results yet.

| Watch state | What we know |
| --- | --- |
| **Screen on, app open** | Zepp exposes [accelerometer data](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/Accelerometer/). The next test is whether two pinches produce a consistent signal. |
| **Screen off** | [Zepp blocks both motion sensors in background services](https://docs.zepp.com/docs/guides/framework/device/app-service/). We found no supported way to wake the display with a custom pinch. |

## First test

Try **TapCheck**, the existing experiment, before building Twice. Start a 30-second trial in Low mode. Keep the wrist still and make ten double pinches, roughly **300 ms** between contacts in each pair. Repeat in Normal mode. Record samples per second, misses and extra triggers separately.

Keep processing on the watch. Leave health tracking, firmware and official updates untouched.

<details>
<summary><strong>Hardware and platform limits</strong></summary>

The [Active 2 Round](https://us.amazfit.com/products/active-2-round) has a 466 × 466 display, an accelerometer, a gyroscope and an optical sensor. [Zepp lists](https://docs.zepp.com/docs/reference/related-resources/device-list/) Zepp OS 5.0 and API level 4.2 as the latest for this family. Check the installed level on firmware `7.26.0.3` in [Zepp Developer Mode](https://docs.zepp.com/docs/guides/tools/zepp-app/) before testing.

| Input | Access and limits |
| --- | --- |
| [Accelerometer](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/Accelerometer/) | `device:os.accelerometer` · Start here. Watch movement is an indirect signal for fingertip contact. |
| [Gyroscope](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/Gyroscope/) | `device:os.gyroscope` · Consider only if wrist turns cause false detections. |
| [Heart rate](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/HeartRate/) | The public interface reports heart rate. It exposes no raw optical waveform. Skip health permissions. |

Both motion APIs start at level 3.0. Zepp defines Low, Normal and High modes without promising a rate in Hz. Check [sensor availability](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/checkSensor/) and time callbacks on the watch. Record gaps as well as averages.

[Screen](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/Screen/) reports display changes. By default the app exits 10 seconds after screen-off. [`setWakeUpRelaunch`](https://docs.zepp.com/docs/reference/device-app-api/newAPI/display/setWakeUpRelaunch/) reopens it **after** another action wakes the watch.

Even with [`device:os.bg_service`](https://docs.zepp.com/docs/guides/framework/device/app-service/), a service can only read display settings. [`onGesture`](https://docs.zepp.com/docs/reference/device-app-api/newAPI/interaction/onGesture/) handles swipes. Neither [wrist events](https://docs.zepp.com/docs/reference/device-app-api/newAPI/interaction/onWristMotion/) nor [system events](https://docs.zepp.com/docs/guides/framework/device/system-event/) include a pinch.

</details>

<details>
<summary><strong>Prototype and test plan</strong></summary>

TapCheck is a separate experiment. Its manifest targets all eight listed Round variants at API level 3.0 and requests only accelerometer access. Its README describes a counter, a clock flash and automatic stop on timeout, screen-off or exit. The earlier build and synthetic tests were reported successful. Physical testing is pending.

For the first preview, use [Zeus](https://docs.zepp.com/docs/guides/tools/cli/) and scan the QR code in Zepp on the paired phone. No phone service or cloud processing is planned.

If the signal is repeatable, try a native Mini Program that looks for two short bursts separated by a quiet gap. Count once on the second burst and briefly ignore any rebound. Keep Start/Stop on the main screen and timing data in diagnostics.

| Measure | How to check it |
| --- | --- |
| Recognition ≥95% | After tuning, score fresh attempts across sessions. Count a hit only when one intended pair gives one response. |
| False triggers | Test single pinches first. Log extras per active hour during typing, walking, exercise and ordinary movement. Check normal health records for gaps. |
| Response <100 ms | Film fingers and screen together. At 120 fps, the first visible change must come fewer than 12 frames after the second contact. |
| Extra drain ≤1 percentage point per day | Alternate comparable 24-hour days with Twice enabled and disabled. Match workouts, display settings and usage. A short trial cannot establish the daily cost. |

The [rated 270 mAh battery](https://us.amazfit.com/products/active-2-round) gives a nominal budget of **2.7 mAh/day**, including any extra display time. A black screen that keeps the app running would still draw power. Any such experiment needs a separate decision.

**Estimated effort** · Allow 30–60 minutes for the first watch trial, half a day to a day for a screen-on prototype, then 2–5 days of tuning if the signal is useful. Budget at least 1–2 weeks of comparable days to assess battery cost. Screen-off wake has no credible delivery date with the current APIs.

</details>

<details>
<summary><strong>How Apple and Google handle the gesture</strong></summary>

[Apple combines motion and optical signals](https://www.apple.com/newsroom/2023/09/apple-unveils-apple-watch-ultra-2/) to identify small wrist movements and changes in blood flow. [Double Tap is unavailable with the wrist down and display inactive](https://support.apple.com/guide/watch/use-double-tap-for-common-actions-apdabb7b275c/watchos).

[Google uses Double pinch](https://support.google.com/googlepixelwatch/answer/16788035?hl=en) for actions such as answering calls. Its guide does not specify the sensor combination. The [Wear OS gesture API](https://developer.android.com/training/wearables/compose/one-handed-gestures) delivers gestures to focused apps while the display is awake.

</details>
