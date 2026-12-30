"""Build the USB firmware adapter and check every bundled FOSSASIA image."""

import argparse
import hashlib
import json
import os
import platform
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "firmware"
BUILD = ROOT / "build"
OUTPUT = BUILD / "native"
IMAGES = BUILD / "firmware-images"
CATALOG = json.loads((SOURCE / "catalog.json").read_text())
LIB = "libdotwave_isp.so"
TARGETS = {
    "arm64-v8a": ("aarch64-linux-android", "aarch64-linux-android"),
    "x86_64": ("x86_64-linux-android", "x86_64-linux-android"),
    "armeabi-v7a": ("armv7-linux-androideabi", "armv7a-linux-androideabi"),
    "x86": ("i686-linux-android", "i686-linux-android"),
}


def asset(name, digest, maximum, base, offline, cached=None):
    """Treat the fixed digest as authoritative, including for previously cached files."""
    path = IMAGES / (cached or name)
    if path.is_file() and path.stat().st_size <= maximum:
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() == digest:
            return data
        raise SystemExit(f"Checksum mismatch for cached asset {path}. Check and remove that file to retry.")
    if offline:
        raise SystemExit(
            f"Missing {path}. Run python3 scripts/firmware.py --images before an offline build."
        )
    if not base:
        raise SystemExit(
            f"Missing {path}. FOSSASIA has no download for it. Run python3 scripts/firmware_source.py"
        )
    print("Fetching", name, flush=True)
    request = Request(base + name, headers={"Accept": "application/octet-stream"})
    with urlopen(request, timeout=60) as response:
        data = response.read(maximum + 1)
    if len(data) > maximum or hashlib.sha256(data).hexdigest() != digest:
        raise SystemExit(f"Unexpected size or checksum for {name}. Nothing was installed.")
    with tempfile.NamedTemporaryFile(dir=IMAGES, delete=False) as file:
        file.write(data)
    Path(file.name).replace(path)
    return data


def images(offline):
    IMAGES.mkdir(parents=True, exist_ok=True)
    for release in CATALOG["releases"]:
        version, base = release["version"], release.get("download")
        cached = "SHA256SUMS" if base else f"SHA256SUMS-{version}"
        manifest = asset("SHA256SUMS", release["checksums"], 16384, base, offline, cached)
        verified = {}
        for line in manifest.decode("ascii").splitlines():
            digest, name = line.split()
            if name in verified:
                raise SystemExit("Duplicate asset in FOSSASIA checksum file.")
            verified[name] = digest
        for image in release["images"]:
            name = image["filename"]
            if (
                name != f"badgemagic-{version}-{image['variant']}.bin"
                or "/" in name
                or "-slot" in name.lower()
                or verified.get(name) != image["sha256"]
            ):
                raise SystemExit("Unknown or unsafe image in firmware catalogue.")
            if len(asset(name, image["sha256"], image["bytes"], base, offline)) != image["bytes"]:
                raise SystemExit(f"Incorrect size for {name}")
        print(f"Verified {len(release['images'])} standalone images of FOSSASIA {version}.")


def ndk_bin():
    sdk = Path(os.environ.get("ANDROID_HOME", Path.home() / "Android/Sdk"))
    dirs = [
        os.environ.get("ANDROID_NDK_HOME"),
        BUILD / "isp-toolchain/android/ndk/29.0.14206865",
        *sorted((sdk / "ndk").glob("*"), reverse=True),
    ]
    for root in dirs:
        if root:
            directory = Path(root) / "toolchains/llvm/prebuilt/linux-x86_64/bin"
            if (directory / "llvm-ar").is_file():
                return directory
    raise SystemExit("Install Android NDK r29 or point ANDROID_NDK_HOME at the NDK.")


def cargo(env, command, *args, offline=False):
    params = ["cargo", command, "--locked", "--jobs", "3"]
    if offline:
        params.append("--offline")
    subprocess.run([*params, *args], cwd=SOURCE, check=True, env=env)


def release_flags(env, *extra):
    # Rust records source locations for failures even after symbols are stripped.
    # Encode arguments separately so paths containing spaces remain one argument.
    flags = (
        env["CARGO_ENCODED_RUSTFLAGS"].split("\x1f")
        if env.get("CARGO_ENCODED_RUSTFLAGS")
        else env.get("RUSTFLAGS", "").split()
    )
    paths = [
        (Path.home(), "/build/home"),
        (ROOT, "/build/dotwave"),
        (Path(env.get("CARGO_HOME", Path.home() / ".cargo")).resolve(), "/build/cargo"),
        (Path(env.get("RUSTUP_HOME", Path.home() / ".rustup")).resolve(), "/build/rustup"),
    ]
    flags.extend(f"--remap-path-prefix={src}={dest}" for src, dest in paths)
    return {**env, "CARGO_ENCODED_RUSTFLAGS": "\x1f".join([*flags, *extra])}


def publish_library(source, folder, ndk=None):
    if ndk:
        output = subprocess.check_output([ndk / "llvm-readelf", "-lW", source], text=True)
        alignment = [
            int(line.split()[-1], 0) for line in output.splitlines() if line.lstrip().startswith("LOAD ")
        ]
        if not alignment or min(alignment) < 16384:
            raise SystemExit(f"Android library needs 16 KiB LOAD segment alignment: {source}")
    content = source.read_bytes()
    if any(os.fsencode(path) + b"/" in content for path in (ROOT, Path.home()) if len(path.parts) > 1):
        raise SystemExit("Local build path found in release library. Check Rust path mappings.")
    folder.mkdir(parents=True, exist_ok=True)
    # A running editor may still have the previous library mapped. Never truncate it in place.
    with tempfile.NamedTemporaryFile(dir=folder, delete=False) as staged:
        staged.write(content)
        os.fchmod(staged.fileno(), 0o644)
    Path(staged.name).replace(folder / LIB)


def build(args):
    images(args.offline)
    if args.images:
        return
    env = dict(os.environ)
    if (BUILD / "isp-toolchain/cargo").is_dir():
        env.setdefault("CARGO_HOME", str(BUILD / "isp-toolchain/cargo"))
    env.setdefault("CARGO_NET_GIT_FETCH_WITH_CLI", "true")
    env.setdefault("CARGO_TARGET_DIR", str(BUILD / "isp-target"))
    env.setdefault("RUSTUP_TOOLCHAIN", "stable")
    target_dir = Path(env["CARGO_TARGET_DIR"]).resolve()
    env["CARGO_TARGET_DIR"] = str(target_dir)
    if args.test:
        cargo(env, "test", "--lib", offline=args.offline)
        return
    if args.platform != "android":
        if not sys.platform.startswith("linux"):
            raise SystemExit("Build the Linux adapter on a Linux host.")
        cargo(release_flags(env), "build", "--release", "--lib", offline=args.offline)
        folder = OUTPUT / "linux"
        publish_library(target_dir / "release" / LIB, folder)
        print("Linux", platform.machine(), folder / LIB, flush=True)
    if args.platform != "linux":
        directory = ndk_bin()
        for abi, (target, cc) in TARGETS.items():
            if args.abi and abi not in args.abi:
                continue
            compiler = str(directory / (cc + "26-clang"))
            opts = release_flags(env, "-C", "link-arg=-Wl,-z,max-page-size=16384")
            suffix = target.replace("-", "_")
            opts.update(
                {
                    "CC_" + suffix: compiler,
                    "AR_" + suffix: str(directory / "llvm-ar"),
                    "CARGO_TARGET_" + suffix.upper() + "_LINKER": compiler,
                }
            )
            cargo(opts, "build", "--release", "--lib", "--target", target, offline=args.offline)
            folder = OUTPUT / "android" / abi
            publish_library(target_dir / target / "release" / LIB, folder, directory)
            print("Android", abi, folder / LIB, flush=True)
    subprocess.run(
        [sys.executable, ROOT / "scripts/firmware_notices.py", "--platform", args.platform],
        cwd=ROOT,
        env=env,
        check=True,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true", help="use only previously fetched files")
    actions = parser.add_mutually_exclusive_group()
    actions.add_argument("--images", action="store_true", help="fetch and verify the images only")
    actions.add_argument("--test", action="store_true", help="run native tests with simulated USB")
    parser.add_argument("--platform", choices=("linux", "android", "both"), default="both")
    parser.add_argument(
        "--abi", choices=TARGETS, action="append", help="restrict Android ABIs for development"
    )
    build(parser.parse_args())
