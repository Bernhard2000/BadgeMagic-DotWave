"""Package, extract and install a private copy, then test the installed runtime."""

import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
INSTALLER = Path("build/native/linux/libdotwave_isp.so")


def verify(work):
    # Work in a copy so a pre-existing archive or installed user app is untouched.
    source = work / "source tree"
    source.mkdir()
    shutil.copy2(ROOT / "dotwave", source)
    shutil.copytree(ROOT / "linux", source / "linux")
    shutil.copytree(ROOT / "dist", source / "dist")
    (source / "docs").mkdir()
    shutil.copy2(ROOT / "docs/linux.md", source / "docs")
    (source / "firmware").mkdir()
    shutil.copy2(ROOT / "firmware/catalog.json", source / "firmware")
    subprocess.run([source / "dotwave", "--package"], cwd=work, check=True)
    package = source / "build/dotwave-linux.tar.gz"
    with tarfile.open(package) as archive:
        assert f"dotwave-linux/{INSTALLER}" not in archive.getnames()
    # Test the package layout even when only the editor is built. Tests never
    # load the placeholder as a shared library.
    (source / INSTALLER).parent.mkdir(parents=True)
    if (ROOT / INSTALLER).is_file():
        shutil.copy2(ROOT / INSTALLER, source / INSTALLER)
    else:
        (source / INSTALLER).write_bytes(b"installer fixture")
    subprocess.run([source / "dotwave", "--package"], cwd=work, check=True)
    with tarfile.open(package) as archive:
        for member in archive:
            assert not member.uname and not member.gname
            assert member.mtime == member.uid == member.gid == 0
            path = Path(member.name)
            if (
                not member.isfile()
                or path.parts[0] != "dotwave-linux"
                or ".." in path.parts
                or "smoke" in path.name
                or path.name.startswith("test_")
            ):
                raise RuntimeError(f"Unexpected archive entry: {member.name}")
    with tarfile.open(package) as archive:
        shipped = {Path(name).name for name in archive.getnames() if name.endswith(".py")}
    modules = {path.name for path in (ROOT / "linux").glob("*.py")}
    assert shipped == {name for name in modules if not name.startswith(("smoke", "test_"))}
    shutil.unpack_archive(package, work)
    data = work / "user apps"
    env = dict(os.environ, XDG_DATA_HOME=str(data), HOME=str(work))
    launcher = work / "dotwave-linux/dotwave"
    subprocess.run([launcher, "--install"], cwd=work, env=env, check=True)
    installed = data / "dotwave"
    assert (installed / INSTALLER).read_bytes() == (source / INSTALLER).read_bytes()
    assert (installed / "linux/isp_usb.py").is_file()
    assert (installed / "linux/firmware.py").is_file()
    assert (installed / "firmware/catalog.json").read_bytes() == (
        ROOT / "firmware/catalog.json"
    ).read_bytes()
    # An editor-only update must not keep an old installation module alive.
    (source / INSTALLER).unlink()
    subprocess.run([source / "dotwave", "--install"], cwd=work, env=env, check=True)
    assert not (installed / INSTALLER).exists()
    desktop = data / "applications/dotwave.desktop"
    assert f'Exec="{installed}/dotwave"' in desktop.read_text()
    if shutil.which("desktop-file-validate"):
        subprocess.run(["desktop-file-validate", desktop], check=True)
    assert os.access(installed / "dotwave", os.X_OK)
    for name in ("docs/linux.md", "linux/70-dotwave.rules", "dist/NOTICES.txt", "dist/icon.svg"):
        assert (installed / name).read_bytes() == (ROOT / name).read_bytes()

    # File inspection is available from the installed launcher with plain Python.
    raw = bytearray(75)
    raw[:6] = b"wang\0\0"
    raw[17] = 1
    raw[64] = 128
    program = work / "one pixel.bin"
    program.write_bytes(raw)
    preview = subprocess.check_output(
        [installed / "dotwave", "--inspect", program], cwd=work, env=env, text=True
    )
    assert "█·······" in preview and "2 USB reports" in preview

    # Copy just the test runner. Every application module must resolve out of
    # the fresh install, without the checkout or node_modules on its path.
    test = shutil.copy2(ROOT / "linux/smoke_transfer.py", work)
    env["PYTHONPATH"] = str(installed / "linux")
    subprocess.run([sys.executable, test, "--editor", installed / "dist"], cwd=work, env=env, check=True)
    print("Linux package · extracted runtime, desktop installation and transfer verified")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as path:
        verify(Path(path))
