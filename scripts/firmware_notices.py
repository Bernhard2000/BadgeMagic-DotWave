"""Generate offline attribution for the bundled USB installer and release images."""

import argparse
import json
import os
import re
import subprocess
from pathlib import Path
from tempfile import NamedTemporaryFile

ROOT = Path(__file__).resolve().parents[1]
FIRMWARE = ROOT / "firmware"
NOTICES = FIRMWARE / "notices"
NATIVE = ROOT / "build/native"
CACHE = ROOT / "build/isp-toolchain/cargo"
ANDROID_TARGETS = (
    "aarch64-linux-android",
    "armv7-linux-androideabi",
    "i686-linux-android",
    "x86_64-linux-android",
)
FILENAMES = ("license", "licence", "copyright", "copying", "notice", "unlicense")
RELEASE = "https://github.com/fossasia/badgemagic-firmware/tree/release-0.2"
# Sources whose license and notices were checked. Both versions use the same ones.
REVIEWED = [
    "https://github.com/fossasia/badgemagic-firmware/tree/e68f6f4",
    "https://github.com/fossasia/badgemagic-firmware/releases/tag/release-0.2",
]


def runtime_packages(platform, env):
    """Walk normal dependencies only. Build scripts and procedural macros run on the build host."""
    command = ["cargo", "metadata", "--format-version", "1", "--locked", "--offline"]
    if platform == "Android":
        targets = ANDROID_TARGETS
    else:
        version = subprocess.check_output(["rustc", "-vV"], cwd=FIRMWARE, env=env, text=True)
        host = next(
            line.removeprefix("host: ") for line in version.splitlines() if line.startswith("host: ")
        )
        targets = (host if "linux" in host else "x86_64-unknown-linux-gnu",)
    for target in targets:
        command.extend(("--filter-platform", target))
    info = json.loads(subprocess.check_output(command, cwd=FIRMWARE, env=env))
    packages = {pkg["id"]: pkg for pkg in info["packages"]}
    nodes = {node["id"]: node for node in info["resolve"]["nodes"]}
    root = info["resolve"]["root"]
    pending = [root]
    seen = set()
    while pending:
        key = pending.pop()
        if key in seen:
            continue
        seen.add(key)
        pkg = packages[key]
        if any("proc-macro" in target["kind"] for target in pkg["targets"]):
            continue
        if key != root:
            yield pkg
        for dep in nodes[key]["deps"]:
            if any(kind["kind"] is None for kind in dep["dep_kinds"]):
                pending.append(dep["pkg"])


def source(pkg):
    origin = pkg["source"] or ""
    if origin == "registry+https://github.com/rust-lang/crates.io-index":
        return f"https://crates.io/crates/{pkg['name']}/{pkg['version']}"
    if origin.startswith("git+https://github.com/ch32-rs/wchisp.git?rev="):
        return "https://github.com/ch32-rs/wchisp/tree/" + origin.split("#")[1]
    raise ValueError(f"Check upstream source for {pkg['name']}")


def license_files(pkg):
    directory = Path(pkg["manifest_path"]).parent
    files = sorted(
        file for file in directory.iterdir() if file.is_file() and file.name.lower().startswith(FILENAMES)
    )
    if not files or not pkg["license"]:
        raise ValueError(f"Check license and attribution for {pkg['name']} {pkg['version']}")
    return files


def generate(platform, env):
    packages = {}
    systems = {}
    for system in ("Linux", "Android"):
        # A partial rebuild must retain notices for the other installed adapter.
        if platform not in ("both", system.lower()) and not any(
            (NATIVE / system.lower()).rglob("libdotwave_isp.so")
        ):
            continue
        for pkg in runtime_packages(system, env):
            packages[pkg["id"]] = pkg
            systems.setdefault(pkg["id"], []).append(system)

    # Deduplicate identical files byte for byte, preserving upstream wording and line endings.
    texts = {}

    def reference(data):
        if not data:
            raise ValueError("Empty upstream license or notice")
        return f"[{texts.setdefault(data, len(texts) + 1)}]"

    def files(paths):
        return ", ".join(f"{p.name} {reference(p.read_bytes())}" for p in paths)

    catalog = json.loads((FIRMWARE / "catalog.json").read_bytes())
    if [release["page"] for release in catalog["releases"]] != REVIEWED:
        raise ValueError("Check the updated firmware source and license before distribution.")
    lines = [
        "Native USB installer · Third-party notices",
        "",
        "FOSSASIA Badge Magic firmware · Apache-2.0",
        *REVIEWED,
        *(
            f"{r['version']} contains Dotwave changes: {', '.join(r['patches'])}"
            for r in catalog["releases"]
            if "patches" in r
        ),
        files([NOTICES / "FOSSASIA-LICENSE.md"]),
        "Bundled full images and SHA-256 digests",
        *(
            f"  {image['filename']}  {image['sha256']}"
            for release in catalog["releases"]
            for image in release["images"]
        ),
        "",
        "WCH CH5xx BLE firmware library in the FOSSASIA release",
        RELEASE + "/CH5xx_ble_firmware_library/StdPeriphDriver/inc/CH58x_common.h",
        "Copyright (c) 2021 Nanjing Qinheng Microelectronics Co., Ltd.",
        "Attention: This software (modified or not) and binary are used for",
        "microcontroller manufactured by Nanjing Qinheng Microelectronics.",
        "",
        "Rust standard library · MIT OR Apache-2.0",
        "https://github.com/rust-lang/rust",
        files([NOTICES / "Rust-LICENSE-MIT", NOTICES / "Rust-LICENSE-APACHE"]),
        "",
        "Rust runtime dependencies by target platform",
        "License expressions and authors are from upstream package metadata.",
    ]
    for key in sorted(packages, key=lambda k: (packages[k]["name"], packages[k]["version"])):
        pkg = packages[key]
        name = pkg["name"]
        lines.extend(
            (
                "",
                f"{name} {pkg['version']} · {pkg['license']} · {', '.join(systems[key])}",
                source(pkg),
            )
        )
        if pkg["authors"]:
            lines.append(", ".join(pkg["authors"]))
        lines.append(files(license_files(pkg)))
        directory = Path(pkg["manifest_path"]).parent
        if name == "cesu8":
            # cesu8 ships its terms in a source header and COPYRIGHT-RUST.txt.
            header = (directory / "src/lib.rs").read_bytes().split(b"\n\n", 1)[0]
            lines.append(f"src/lib.rs {reference(header)} · see also the Rust license texts above.")
        if name == "libusb1-sys":
            # wchisp enables rusb's vendored-libusb build. The bindings have a separate license.
            usb = directory / "libusb"
            version = (usb / "libusb/version.h").read_text()
            parts = dict(re.findall(r"#define LIBUSB_(MAJOR|MINOR|MICRO) (\d+)", version))
            release = ".".join(parts[k] for k in ("MAJOR", "MINOR", "MICRO"))
            lines.extend(
                (
                    f"Vendored libusb {release} · LGPL-2.1-or-later",
                    f"https://github.com/libusb/libusb/tree/v{release}",
                    files([usb / "AUTHORS", usb / "COPYING"]),
                )
            )
    body = bytearray(("\n".join(lines) + "\n\nLicense and notice texts\n").encode())
    for data, index in texts.items():
        body.extend(f"\n[{index}]\n".encode() + data + b"\n")
    return bytes(body)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--platform", choices=("linux", "android", "both"), default="both")
    env = dict(os.environ)
    env.setdefault("RUSTUP_TOOLCHAIN", "stable")
    if CACHE.is_dir():
        env.setdefault("CARGO_HOME", str(CACHE))
    data = generate(parser.parse_args().platform, env)
    NATIVE.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=NATIVE, delete=False) as output:
        output.write(data)
    path = NATIVE / "NOTICES.txt"
    Path(output.name).replace(path)
    print(f"Wrote {path.relative_to(ROOT)} ({len(data):,} bytes)")


if __name__ == "__main__":
    main()
