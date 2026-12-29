"""Build both offline applications and check the assets a user will install."""

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tarfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
DIST = ROOT / "dist"
ANDROID = ROOT / "android"
NATIVE = BUILD / "native"
ADAPTER = "libdotwave_isp.so"
ANDROID_MACHINES = {"arm64-v8a": 183, "armeabi-v7a": 40, "x86": 3, "x86_64": 62}
ASSETS = {"index.html", "studio.css", "studio.js", "icon.svg", "NOTICES.txt"}
# AndroidX contributes optimized bytecode profiles outside the shared editor.
ANDROID_PROFILES = {"assets/dexopt/baseline.prof", "assets/dexopt/baseline.profm"}
SAMPLES = ("dotwave-clipart.art.json", "eight-little-scenes.dotwave.json", "pixel-parade.txt", "hello.bin")


def verify_assets(apk, archive):
    with zipfile.ZipFile(apk) as phone, tarfile.open(archive, "r:gz") as desktop:
        android_assets = [
            name.removeprefix("assets/")
            for name in phone.namelist()
            if name.startswith("assets/") and name not in ANDROID_PROFILES
        ]
        linux_assets = [
            name.removeprefix("dotwave-linux/dist/")
            for name in desktop.getnames()
            if name.startswith("dotwave-linux/dist/")
        ]
        if sorted(android_assets) != sorted(ASSETS) or sorted(linux_assets) != sorted(ASSETS):
            raise SystemExit("Packaged editor contents differ from the expected file list.")
        for name in sorted(ASSETS):
            source = (DIST / name).read_bytes()
            unpacked = desktop.extractfile("dotwave-linux/dist/" + name)
            if not unpacked or unpacked.read() != source or phone.read("assets/" + name) != source:
                raise SystemExit("Packaged asset differs from the built editor: " + name)
        if not desktop.getmember("dotwave-linux/dotwave").mode & 0o111:
            raise SystemExit("Linux launcher is not executable.")
        native_notices = (NATIVE / "NOTICES.txt").read_bytes()
        if not native_notices or native_notices not in (DIST / "NOTICES.txt").read_bytes():
            raise SystemExit("Native installer notices are missing.")
        engine = desktop.extractfile("dotwave-linux/build/native/linux/" + ADAPTER)
        if not engine or engine.read() != (NATIVE / "linux" / ADAPTER).read_bytes():
            raise SystemExit("Linux package does not contain the built firmware adapter.")
        expected = {f"lib/{abi}/{ADAPTER}" for abi in ANDROID_MACHINES}
        if {name for name in phone.namelist() if name.endswith(".so")} != expected:
            raise SystemExit("Android package contains an unexpected set of native libraries.")
        for abi, machine in ANDROID_MACHINES.items():
            name = f"lib/{abi}/{ADAPTER}"
            lib = phone.read(name)
            if lib != (NATIVE / "android" / abi / ADAPTER).read_bytes():
                raise SystemExit(f"APK and native firmware builds differ for {abi}.")
            if lib[:4] != b"\x7fELF" or int.from_bytes(lib[18:20], "little") != machine:
                raise SystemExit(f"Incorrect Android machine type for {abi}.")
            if b"Java_app_dotwave_BadgeIsp_runNative" not in lib:
                raise SystemExit(f"Missing Android firmware interface for {abi}.")
        print("Verified both offline editors, their notices and all five native USB installers.")


def add_sample(archive, path, name):
    # ZipInfo's fixed timestamp keeps regenerated samples independent of local time.
    entry = zipfile.ZipInfo(name)
    entry.compress_type = zipfile.ZIP_DEFLATED
    entry.external_attr = 0o100644 << 16
    archive.writestr(entry, path.read_bytes())


def art_archive():
    folder = BUILD / "dotwave-clipart"
    archive = BUILD / "dotwave-clipart.zip"
    files = json.loads((BUILD / "catalogue-files.json").read_text())
    with zipfile.ZipFile(archive, "w", compression=zipfile.ZIP_DEFLATED) as output:
        for name in sorted(files):
            path = folder / name
            if not path.resolve().is_relative_to(folder.resolve()) or path.is_symlink():
                raise SystemExit("Unexpected catalogue path.")
            add_sample(output, path, "dotwave-clipart/" + name)
    with zipfile.ZipFile(archive) as check:
        if check.testzip() is not None or len(files) != len(set(check.namelist())):
            raise SystemExit("Clipart archive verification failed.")
        if check.read("dotwave-clipart/dotwave-clipart.art.json") != (BUILD / SAMPLES[0]).read_bytes():
            raise SystemExit("Catalogue and sample clipart differ.")
    return archive


def package():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--offline", action="store_true", help="use only cached firmware, Cargo and Gradle dependencies"
    )
    parser.add_argument("--instrumentation", action="store_true", help="also build the Android test APK")
    args = parser.parse_args()
    os.chdir(ROOT)
    sdk = Path(os.environ.setdefault("ANDROID_HOME", str(Path.home() / "Android/Sdk")))
    tools = sdk / "build-tools/36.0.0"
    if not (tools / "apksigner").is_file() or not (tools / "aapt").is_file():
        raise SystemExit("Set ANDROID_HOME to an Android SDK with Build Tools 36.0.0.")

    native = [sys.executable, ROOT / "scripts/firmware.py", "--platform", "both"]
    if args.offline:
        native.append("--offline")
    subprocess.run(native, check=True)
    subprocess.run(["npm", "run", "build"], check=True)
    if {entry.name for entry in DIST.iterdir()} != ASSETS:
        raise SystemExit("Unexpected files in dist/. Check that directory before packaging.")
    subprocess.run(["npm", "run", "examples"], check=True)
    subprocess.run(["./dotwave", "--package"], check=True)
    tasks = ["./gradlew", "--max-workers=2", "--console=plain", "-PtestLocalApk"]
    if args.offline:
        tasks.append("--offline")
    if args.instrumentation:
        tasks.append(":app:assembleLocalAndroidTest")
    tasks.extend([":app:testLocalUnitTest", ":app:lintLocal", ":app:assembleLocal"])
    subprocess.run(tasks, cwd=ANDROID, check=True)

    apk = ANDROID / "app/build/outputs/apk/local/app-local.apk"
    subprocess.run([tools / "apksigner", "verify", "--verbose", apk], check=True)
    subprocess.run([tools / "zipalign", "-c", "-P", "16", "4", apk], check=True)
    info = subprocess.check_output([tools / "aapt", "dump", "badging", apk], text=True)
    version = json.loads((ROOT / "package.json").read_text())["version"]
    if "package: name='app.dotwave'" not in info or f"versionName='{version}'" not in info:
        raise SystemExit("Unexpected Android package name or version.")
    if any(
        flag in info
        for flag in ("application-debuggable", "android.permission.INTERNET", "android.permission.CAMERA")
    ):
        raise SystemExit("Personal builds must be offline, use the system camera and disable debugging.")
    archive = BUILD / "dotwave-linux.tar.gz"
    verify_assets(apk, archive)
    phone = BUILD / "dotwave-android.apk"
    shutil.copyfile(apk, phone)
    examples = BUILD / "dotwave-samples.zip"
    with zipfile.ZipFile(examples, "w", compression=zipfile.ZIP_DEFLATED) as samples:
        for name in SAMPLES:
            add_sample(samples, BUILD / name, name)
    files = [archive, phone, examples, art_archive(), *(BUILD / name for name in SAMPLES)]
    with (BUILD / "SHA256SUMS").open("w") as checksums:
        for path in files:
            checksums.write(hashlib.sha256(path.read_bytes()).hexdigest() + "  " + path.name + "\n")
            print(f"{path.relative_to(ROOT)} · {path.stat().st_size:,} bytes")


if __name__ == "__main__":
    package()
