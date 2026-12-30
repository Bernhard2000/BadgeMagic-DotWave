#!/usr/bin/env python3
"""Rebuild the bundled development images from pinned FOSSASIA source, the patches and the pinned compiler.

This runs FOSSASIA's own release script and accepts only the digests in firmware/catalog.json.
With --pin it records the digests of a new version.
"""

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "firmware/catalog.json"
PATCHES = ROOT / "firmware/patches"
IMAGES = ROOT / "build/firmware-images"
TOOLS = ROOT / "build/firmware-toolchain"
SOURCE = "https://github.com/fossasia/badgemagic-firmware"
# The compiler and digest from FOSSASIA's own release workflow. Linux x86-64 only.
COMPILER = "MRS_Toolchain_Linux_x64_V1.92"
COMPILER_URL = (
    "https://github.com/ch32-riscv-ug/MounRiver_Studio_Community_miror/releases/download/1.92-toolchain/"
)
COMPILER_SHA = "33e0dd7581a2eea25bc5d1aa2c31f5c8b316e543b954d84f9e1ffc5999e93fea"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def compiler():
    folder = TOOLS / COMPILER / "RISC-V_Embedded_GCC"
    if not (folder / "bin/riscv-none-embed-gcc").is_file():
        TOOLS.mkdir(parents=True, exist_ok=True)
        archive = TOOLS / f"{COMPILER}.tar.xz"
        if not archive.is_file():
            part = archive.with_suffix(".part")
            print("Fetching the compiler, 330 MB", flush=True)
            subprocess.run(
                ["curl", "-fL", "--retry", "3", "-o", part, COMPILER_URL + archive.name], check=True
            )
            part.replace(archive)
        if digest(archive) != COMPILER_SHA:
            raise SystemExit(f"{archive} failed its SHA-256 check.")
        subprocess.run(["tar", "-xf", archive, "-C", TOOLS], check=True)
    return folder


def build(release, gcc, output):
    with tempfile.TemporaryDirectory() as folder:
        source, link = Path(folder) / "source", Path(folder) / "gcc"
        link.symlink_to(gcc)  # The Makefile does not support spaces in this path.
        subprocess.run(["git", "clone", "--quiet", SOURCE, source], check=True)
        subprocess.run(
            ["git", "-C", source, "checkout", "--quiet", "--detach", release["commit"]], check=True
        )
        patches = [PATCHES / name for name in release["patches"]]
        subprocess.run(["git", "-C", source, "apply", *patches], check=True)
        env = {k: v for k, v in os.environ.items() if k != "RELEASE_VERSION"}
        # Name the changes in the version that the badge reports. The USB serial has room for "v0.2" only.
        env["MAKEFLAGS"] = f"VERSION={release['version']} VERSION_ABBR={release['version'].split('-')[0]}"
        script = source / "tools/release/build-release.sh"
        subprocess.run(
            ["sh", script, output],
            env=env | {"PREFIX": f"{link}/bin/riscv-none-embed-"},
            cwd=source,
            check=True,
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--pin", action="store_true", help="record the digests of this build in the catalogue"
    )
    args = parser.parse_args()
    catalog = json.loads(CATALOG.read_text())
    gcc = compiler()
    IMAGES.mkdir(parents=True, exist_ok=True)
    for release in catalog["releases"]:
        if "commit" not in release:
            continue
        version = release["version"]
        with tempfile.TemporaryDirectory() as folder:
            output = Path(folder)
            build(release, gcc, output)
            sums = digest(output / "SHA256SUMS")
            if args.pin:
                release["checksums"] = sums
                for image in release["images"]:
                    image["filename"] = f"badgemagic-{version}-{image['variant']}.bin"
                    image["bytes"] = (output / image["filename"]).stat().st_size
                    image["sha256"] = digest(output / image["filename"])
            elif sums != release["checksums"]:
                raise SystemExit(f"This build of {version} differs from the pinned images.")
            # Leave out the dual-boot slot images. Dotwave must never install those.
            for image in release["images"]:
                shutil.copyfile(output / image["filename"], IMAGES / image["filename"])
            shutil.copyfile(output / "SHA256SUMS", IMAGES / f"SHA256SUMS-{version}")
        print(f"Built {len(release['images'])} images of FOSSASIA {version}.")
    if args.pin:
        CATALOG.write_text(json.dumps(catalog, indent=2) + "\n")


if __name__ == "__main__":
    main()
