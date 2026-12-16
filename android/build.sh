#!/bin/bash
# Local debug APK. Requires JDK 17, Android SDK Platform 36 and Build Tools 35.
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK}"
: "${JAVA_HOME:?Set JAVA_HOME to a JDK 17 installation}"
export PATH="$JAVA_HOME/bin:$PATH"
tools="$ANDROID_HOME/build-tools/${BUILD_TOOLS_VERSION:-35.0.0}"
api="$ANDROID_HOME/platforms/android-36/android.jar"
key="${XDG_DATA_HOME:-$HOME/.local/share}/twice/android-debug.keystore"
mkdir -p .build
work="$(mktemp -d "$PWD/.build/work.XXXXXXXX")"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work"/{test,classes,dex,gen}

javac --release 8 -d "$work/test" src/Rhythm.java test/RhythmTest.java
java -ea -cp "$work/test" dev.vedansh.twice.RhythmTest
"$tools/aapt2" compile --dir res -o "$work/resources.zip"
"$tools/aapt2" link -I "$api" --manifest AndroidManifest.xml --java "$work/gen" \
    -o "$work/base.apk" "$work/resources.zip"
javac --release 8 -cp "$api" -d "$work/classes" src/*.java "$work/gen/dev/vedansh/twice/R.java"
"$tools/d8" --min-api 30 --lib "$api" --output "$work/dex" "$work/classes/dev/vedansh/twice/"*.class
(cd "$work/dex" && zip -q "$work/base.apk" classes.dex)
"$tools/zipalign" -f 4 "$work/base.apk" "$work/aligned.apk"

if [[ ! -f "$key" ]]; then
    umask 077
    mkdir -p "$(dirname "$key")"
    keytool -genkeypair -keystore "$key" -storepass android -keypass android \
        -alias twice-debug -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Twice Debug"
fi
"$tools/apksigner" sign --ks "$key" --ks-pass pass:android --out .build/Twice-debug.apk "$work/aligned.apk"
"$tools/apksigner" verify .build/Twice-debug.apk
echo "Verified android/.build/Twice-debug.apk"
