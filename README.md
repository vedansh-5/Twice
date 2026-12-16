![Twice. An example of two pinches about 300 ms apart and one count on an awake watch.](docs/twice.svg)

**Twice** is a screen-on double-pinch experiment for the Amazfit Active 2 Round, including the Premium edition. Touch your index finger and thumb together twice on the watch hand. If the watch picks up both movements, the count flashes mint.

**Prototype** · Builds with Zeus. The illustration uses example data. On-wrist recognition, latency and battery cost are still unverified.

**Screen-off wake is unsupported.** [Zepp blocks the accelerometer and gyroscope in background services](https://docs.zepp.com/docs/guides/framework/device/app-service/). Twice runs only while the app is open and the display is awake.

## Try a 30-second trial

1. Open **Twice**. Leave **Low** selected and tap **Start 30s**.
2. Wait for **Ready**. Keep your wrist still and try ten pairs about two seconds apart. Aim for **300 ms** between contacts in each pair. A slightly firmer pinch is fine.
3. Tap **Stop** or let the timer finish. Note the count, then open **Stats**. Record misses and extra counts separately.
4. Tap **Back**, then **Low** to switch to **Normal**. Repeat with the same wrist position.

| Stats | Meaning |
| --- | --- |
| Hz | Approximate accelerometer callbacks per second during the trial |
| Max gap | Longest pause between callbacks |
| Peak | Largest acceleration change between samples while armed, in cm/s² |
| Last pair | Time between the two detected movements |

The watch keeps only the current trial in memory. Starting a new trial clears the results. Stop, screen-off, timeout and page exit release the accelerometer and reset the page timeout. The app requests no health data or background access.

<details>
<summary><strong>Build and install with Zepp</strong></summary>

Use Node.js 22.15 or newer and npm. The [Zeus CLI](https://docs.zepp.com/docs/guides/tools/cli/) compiles the app. The QR tool runs on the computer. The watch app has no runtime packages.

```sh
npm ci --ignore-scripts
npm test
npm run build
```

The build writes a multi-model `.zab` to `dist/`. The app ID is for local testing.

**Android over USB** · Connect one authorized phone with USB debugging enabled. With `adb` and `unzip` on your path, run the command below. If needed, set the `ADB` environment variable to the full path of the executable.

```sh
npm run preview:usb
```

This builds Twice and serves only the watch package over a temporary USB connection. The server listens on the computer's loopback address. It stops after one hour or when you press Ctrl+C. This route is experimental. A successful file transfer still needs an install check in Zepp.

**Wi-Fi** · Connect the phone and computer to the same network. Zeus may open a sign-in page, even for a local preview.

```sh
npm run preview
```

**On the phone** · If prompted, choose the matching Active 2 Round or Active 2 NFC (Round). In [Zepp Developer Mode](https://docs.zepp.com/docs/guides/tools/zepp-app/), choose **Scan** and scan the terminal QR. Keep the command running until installation finishes. If Developer Mode is hidden, tap the Zepp logo seven times under **Profile → Settings → About**.

</details>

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
<summary><strong>How detection works and what to measure</strong></summary>

The [detector](lib/detector.js) compares adjacent three-axis readings to remove steady gravity. It looks for two impulses 160–480 ms apart with a quiet stretch between them. The [watch page](page/index.js) updates the count on the second impulse. A short cooldown suppresses repeats. These thresholds are starting estimates. The [tests](test/) use synthetic movement and simulated device events.

| Measure | How to check it |
| --- | --- |
| Recognition ≥95% | After tuning, score fresh attempts across sessions. Count a hit only when one intended pair gives one response. |
| False triggers | Test single pinches first. Log extras per active hour during typing, walking, exercise and ordinary movement. Check normal health records for gaps. |
| Response <100 ms | Film fingers and screen together. At 120 fps, the first visible change must come fewer than 12 frames after the second contact. |
| Extra drain ≤1 percentage point per day | Alternate comparable 24-hour days with Twice enabled and disabled. Match workouts, display settings and usage. A short trial cannot establish the daily cost. |

The [rated 270 mAh battery](https://us.amazfit.com/products/active-2-round) gives a nominal budget of **2.7 mAh/day**, including any extra display time. Twice never holds a black page open to simulate sleep.

</details>

<details>
<summary><strong>How Apple and Google handle the gesture</strong></summary>

[Apple combines motion and optical signals](https://www.apple.com/newsroom/2023/09/apple-unveils-apple-watch-ultra-2/) to identify small wrist movements and changes in blood flow. [Double Tap is unavailable with the wrist down and display inactive](https://support.apple.com/guide/watch/use-double-tap-for-common-actions-apdabb7b275c/watchos).

[Google uses Double pinch](https://support.google.com/googlepixelwatch/answer/16788035?hl=en) for actions such as answering calls. Its guide does not specify the sensor combination. The [Wear OS gesture API](https://developer.android.com/training/wearables/compose/one-handed-gestures) delivers gestures to focused apps while the display is awake.

</details>
