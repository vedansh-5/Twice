![Twice. An example of two pinches 120–200 ms apart and one count on an awake watch.](docs/twice.svg)

> [!WARNING]
> **Experimental. Avoid watch version `0.1.0`.** On an Active 2 Round with firmware `7.26.0.3`, two 30-second Normal trials ended with the Amazfit boot logo followed by the watch face. The cause of the restarts is unknown. Version `0.1.7` limits both trials to ten seconds in Low mode. Stop testing if the watch restarts.

**Twice** is a screen-on double-pinch experiment for the Amazfit Active 2 Round, including the Premium edition. The aim is to count two quick thumb-to-index contacts on the watch hand as one pair. The illustration uses example data.

**Screen-off wake is unsupported.** [Zepp blocks the accelerometer and gyroscope in background services](https://docs.zepp.com/docs/guides/framework/device/app-service/). Twice runs only while the app is open and the display is awake.

## Try the black screen

![Simulated watch screens showing the Black 10s button, a successful pinch and an example battery log.](docs/screens.svg)

1. Open Twice on the watch and tap **Black 10s**. Hold still while the sensor starts.
2. Once the screen goes black, touch thumb to index twice on the watch hand, **120–200 ms apart**. The first match reveals the time and ends the trial. Tap anywhere on black to cancel.
3. Open **Logs** to check the outcome, battery readings and time spent black. Use **Older** for earlier trials.

The black screen is a foreground simulation. Warm-up counts toward the ten seconds. Genuine screen-off, closing the page or a stalled sensor ends the black trial. Twice never changes health, activity, workout, wrist-wake or system brightness settings.

**Start 10s** keeps the counter visible. Wait for **Ready** and use **Stop** to finish early. This mode keeps results in memory only.

## On the phone

Search for **Twice** in the Android app drawer. Tap the dial twice. **In range** covers 120 through 200 ms, including both endpoints. Outside the range, the dial shows how far the interval missed the nearest edge. The result measures the time between screen touches. **Open Zepp** launches Zepp. Wrist sensing runs in the separate watch Mini Program, which you start on the watch.

The [Android companion](android/) requests no permissions, stores no readings and runs no background service. It does not receive watch results or control the watch. The two apps can be removed separately. Use Android's App info for the phone app and **Zepp → Device → General → Developer Mode → Mini Program** for the watch preview.

## What we know

- **Installation** worked through Zepp on a paired Android phone.
- **Shutdown** exposed two problems in local tests. A zero-count trial could pass a missing ID to [`clearTimeout`](https://docs.zepp.com/docs/reference/device-app-api/newAPI/global/clearTimeout/). A late sensor reading could stop its own sensor. The page now cancels only pending timers and lets the countdown handle expiry. The watch logs supplied no crash trace. The cause of the reboots remains unconfirmed.
- **Watch results** were mixed. One `0.1.4` run counted a pair at about 121 ms with 26 Hz delivery in groups. Three more runs counted none. The last reported 25 Hz, a 492 ms maximum gap and a peak change of 1,378 cm/s². The peak covers the whole run and cannot identify a finger contact.
- **Virtual replay** exposed a timing bug. Moving a 160 ms pair through [12 starting positions in a group](test/bursts.test.js) gave 8 matches in `0.1.4` and 12 in `0.1.5`. Version `0.1.6` also handles gradual pulses and waits for a reliable timing estimate before showing **Ready**. Wrist accuracy remains unmeasured.

## Trial diagnostics

The illustrations use simulated data. The watch listens for up to ten seconds in Low mode. If no usable reading arrives within two seconds, it registers the listener again once. If there is still no data after four seconds, the run stops. **Stats** distinguishes a silent sensor from invalid readings.

**Hold still** covers warm-up and timing checks. Wait for **Ready** before pinching. **Slow samples** signals sparse delivery. **Sensor paused** means no reading has arrived for over 700 ms. A read error ends the trial on the next timer tick.

| Stats | Meaning |
| --- | --- |
| Rate | Estimated readings per second. Unknown if timing could not be established |
| Max gap | Longest pause between callbacks |
| Peak | Largest change in acceleration between successive readings, including warm-up and gaps, in cm/s² |
| Pulses | Individual movements that passed the initial filters. A pulse can come from any wrist motion |
| Last pair | Time between the two detected movements. A leading `~` means estimated timing |

**Zero pairs?** With no pulses, no movement passed the first filter. One pulse means the detector saw only one candidate. With two or more, check the spacing and keep the wrist still between contacts.

Twice keeps the five most recent black trial summaries in [local storage](https://docs.zepp.com/docs/reference/device-app-api/newAPI/storage/localStorage/). An unfinished record means the end was never saved. The watch requests only accelerometer and app-local storage access. It saves no raw motion or health data.

The [battery sensor](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/Battery/) reports the whole watch's remaining percentage. An unchanged reading can hide a small drain. A drop can include normal watch use. A ten-second trial cannot measure app-only consumption or establish the daily budget.

<details>
<summary><strong>Build and test locally</strong></summary>

Use Node.js 22.15 or newer and npm. The [Zeus CLI](https://docs.zepp.com/docs/guides/tools/cli/) compiles the app. The QR tool runs on the computer. The watch app has no runtime packages.

```sh
npm ci --ignore-scripts
npm test
npm run build
```

The build writes a multi-model `.zab` to `dist/`. The app ID is for local testing.

**Repeat the virtual watch trials** with `node --test --test-name-pattern="complete Low" test/page.test.js`. This runs the [watch page](page/index.js) against simulated sensors, timers and widgets. Across 8,232 ten-second trials, the test varies startup time, reaction time, pulse shape and sample rate. Each trial contains three synthetic pairs. No connected device is needed.

**Black trial replay** · `node --test --test-name-pattern="black trials handle" test/page.test.js` runs 49,392 simulated trials at 24–26 Hz. It varies the pulse shape, adds light noise on all three axes and checks the 120–200 ms range in 10 ms steps. Single pinches and pairs 80 or 260 ms apart produced no reveals. Every trial must release the sensor and the page timeout.

At 160 ms, all 4,116 synthetic pairs revealed the clock. At the edges, only 2,745 did at 120 ms and 2,676 at 200 ms. Sampling can put the measured interval just outside the accepted range. The model delivered readings in groups every 490–495 ms. At 160 ms spacing, the median wait from the second pulse to removing the black cover was **280 ms**. Only 524 reveals took less than 100 ms, even before rendering. Actual watch timing needs a physical test.

**Read black trial logs over USB** · Open the Twice device log in [Zepp Developer Mode](https://docs.zepp.com/docs/guides/tools/zepp-app/) and start log collection. Tap **Logs** in Twice on the watch to replay stored summaries. With the Pixel connected and ADB available, run the following command.

```sh
npm run --silent logs:usb
```

The [reader](scripts/read-trials.mjs) combines matching `TWICE1` lines by start time. It checks the Zepp process and, when visible, the developer log screen. An empty list means no summaries were accessible. Zepp log forwarding varies by phone build. Saved text can also be piped to `node scripts/read-trials.mjs --stdin`. The reader leaves `displayedDropPoints` null when either reading is missing or no decrease is visible.

**Android** · Use JDK 17, Android SDK Platform 36 and Build Tools 35.0.0. Set `JAVA_HOME` and `ANDROID_HOME`. The build runs the Java timing tests and signs the local APK with a dedicated debug key outside the repository. Keep the key for updates.

```sh
bash android/build.sh
adb -d install -r android/.build/Twice-debug.apk
```

**Device setup** · Zepp 10.11.4 for Android accepted a ZPM preview package over a temporary USB connection without a web sign-in. The [Developer Mode](https://docs.zepp.com/docs/guides/tools/zepp-app/) entry was under **Device → General → Developer Mode → Mini Program**. The release archive cannot be installed through that preview flow.

</details>

<details>
<summary><strong>Hardware and platform limits</strong></summary>

The [Active 2 Round](https://us.amazfit.com/products/active-2-round) has a 466 × 466 display, an accelerometer, a gyroscope and an optical sensor. [Zepp lists](https://docs.zepp.com/docs/reference/related-resources/device-list/) Zepp OS 5.0 and API level 4.2 for this family. The test watch reported firmware `7.26.0.3`, API code `402` and device source `10092807` in Developer Mode.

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

The [detector](lib/detector.js) compares three-axis readings to remove steady gravity. It looks for two impulses 120–200 ms apart, including both endpoints, with a return near the original wrist position between them. It checks for a quiet start and allows a pulse to build over two readings up to 55 ms apart. A 550 ms cooldown suppresses repeats.

The motion thresholds are provisional. The minimum change is 120 cm/s². Changes above 750 cm/s² require two pulses of comparable strength. Changes above 1,500 cm/s² cancel a pending pair and block new candidates for 100 ms of sample time.

**Why sampling matters** · A steady 25 Hz stream takes a reading every 40 ms. A 150 ms pair can appear 120 or 160 ms apart. Five sample periods are 200 ms, which is why the upper edge includes that interval. In a [synthetic test](test/detector.test.js), two 20 ms pulses were both sampled at only 10 of 40 starting offsets. This illustrates timing loss. Actual pinch durations and recognition rates are unknown.

**Gaps and bursts** · The [accelerometer API](https://docs.zepp.com/docs/reference/device-app-api/newAPI/sensor/Accelerometer/) documents three axes without per-reading timestamps. Live readings use arrival time. A gap over 240 ms usually breaks the pair. After two similar groups of at least six readings each, delivered within 60 ms per group, Twice estimates sample spacing from the total duration and reading count. Only consecutive groups with consistent timing can share a pair. A match on the first reading of a new group waits for another callback within 20 ms. Stats marks grouped delivery as **Bursts**.

**Limits of replay** · The [sampling tests](test/sampling.test.js) model 24–26 Hz readings delivered every 490–495 ms. In [complete virtual trials](test/page.test.js) with 50 ms square pulses or 80 ms smooth pulses, `0.1.6` counted 11,940 of 12,348 synthetic pairs at 150 ms and 12,348 of 12,348 at 160 ms. At 26 Hz, three readings apart is about 115 ms, below the lower limit.

Shorter pulses can fall between readings. Other wrist movements can mimic a pinch and delivery alone can exceed the 100 ms response target. These simulations cannot establish wrist accuracy, response time, stability or battery life.

| Measure | How to check it |
| --- | --- |
| Recognition ≥95% | After tuning, score fresh attempts across sessions. Count a hit only when one intended pair gives one response. |
| False triggers | Test single pinches first. Log extras per active hour during typing, walking, exercise and ordinary movement. Check normal health records for gaps. |
| Response <100 ms | Film fingers and screen together. At 120 fps, the first visible change must come fewer than 12 frames after the second contact. |
| Extra drain ≤1 percentage point per day | Alternate comparable 24-hour days with Twice enabled and disabled. Match workouts, display settings and usage. A short trial cannot establish the daily cost. |

The [rated 270 mAh battery](https://us.amazfit.com/products/active-2-round) gives a nominal budget of **2.7 mAh/day**, including any extra display time. The black trial uses the same temporary [page timeout](https://docs.zepp.com/docs/reference/device-app-api/newAPI/display/setPageBrightTime/) as the visible trial. Neither mode restarts automatically.

</details>

<details>
<summary><strong>How Apple and Google handle the gesture</strong></summary>

[Apple combines motion and optical signals](https://www.apple.com/newsroom/2023/09/apple-unveils-apple-watch-ultra-2/) to identify small wrist movements and changes in blood flow. [Double Tap is unavailable with the wrist down and display inactive](https://support.apple.com/guide/watch/use-double-tap-for-common-actions-apdabb7b275c/watchos).

[Google uses Double pinch](https://support.google.com/googlepixelwatch/answer/16788035?hl=en) for actions such as answering calls. Its guide does not specify the sensor combination. The [Wear OS gesture API](https://developer.android.com/training/wearables/compose/one-handed-gestures) delivers gestures to focused apps while the display is awake.

</details>
