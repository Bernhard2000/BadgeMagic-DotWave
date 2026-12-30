// Bundle only complete, checksum-pinned releases. The engine cannot open files at runtime.
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeSet;
use std::{
    env, fs,
    path::{Path, PathBuf},
};

fn main() {
    println!("cargo:rerun-if-changed=catalog.json");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let catalog: Value = serde_json::from_str(include_str!("catalog.json")).unwrap();
    let releases = catalog["releases"].as_array().unwrap();
    let mut source = String::from("static IMAGES: &[Image] = &[\n");
    let mut versions = BTreeSet::new();
    for release in releases {
        let version = release["version"].as_str().unwrap();
        assert!(versions.insert(version));
        source += &images(version, &release["images"], &out);
    }
    fs::write(out.join("images.rs"), source + "];\n").unwrap();
}

fn images(version: &str, entries: &Value, out: &Path) -> String {
    let mut source = String::new();
    let mut variants = BTreeSet::new();
    for entry in entries.as_array().unwrap() {
        let variant = entry["variant"].as_str().unwrap();
        let name = entry["filename"].as_str().unwrap();
        let sha = entry["sha256"].as_str().unwrap();
        assert!(variant
            .bytes()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-'));
        assert!(variants.insert(variant) && !variant.contains("slot"));
        assert_eq!(name, format!("badgemagic-{version}-{variant}.bin"));
        let path = PathBuf::from("../build/firmware-images").join(name);
        println!("cargo:rerun-if-changed={}", path.display());
        let bytes =
            fs::read(&path).expect("Run python3 scripts/firmware.py --images before building");
        assert_eq!(entry["bytes"].as_u64(), Some(bytes.len() as u64));
        assert_eq!(
            sha,
            format!("{:x}", Sha256::digest(&bytes)),
            "Corrupted {name}"
        );
        fs::write(out.join(name), bytes).unwrap();
        source += &format!(
            "Image {{ version: {version:?}, variant: {variant:?}, sha: {sha:?}, bytes: include_bytes!({name:?}) }},\n"
        );
    }
    assert_eq!(variants.len(), 7);
    source
}
