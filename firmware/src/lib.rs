//! A narrow adapter for FOSSASIA's single-image CH582 install procedure.
//! Neither host is allowed to supply arbitrary commands, addresses or firmware.
use anyhow::{bail, ensure, Context, Result};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{panic::AssertUnwindSafe, time::Duration};
use wchisp::{constants::SECTOR_SIZE, Command, Flashing, Transport};

mod port;
use port::Port;
#[cfg(target_os = "android")]
mod android;
#[cfg(not(target_os = "android"))]
mod linux;
#[cfg(test)]
mod tests;

trait Host {
    fn exchange(&mut self, request: &[u8], timeout_ms: u32) -> Result<Vec<u8>>;
    fn progress(&mut self, stage: &str, fraction: f64);
}

struct Image {
    variant: &'static str,
    sha: &'static str,
    bytes: &'static [u8],
}
include!(concat!(env!("OUT_DIR"), "/images.rs"));

impl Image {
    fn checked(&self) -> Result<Vec<u8>> {
        ensure!(
            format!("{:x}", Sha256::digest(self.bytes)) == self.sha,
            "The embedded image failed its SHA-256 check."
        );
        // Use the same padding and extra erase sector as the wchisp CLI.
        let len = self.bytes.len().next_multiple_of(SECTOR_SIZE);
        ensure!(
            len != 0 && len + SECTOR_SIZE <= 458752,
            "Invalid CH582 image size."
        );
        let mut bytes = self.bytes.to_vec();
        bytes.resize(len, 0);
        Ok(bytes)
    }
}

fn identify<'a>(port: &'a mut Port<'_>) -> Result<Flashing<'a>> {
    let mut isp = Flashing::new_from_transport(port).context("Cannot identify the bootloader")?;
    let chip = &isp.chip;
    ensure!(
        chip.chip_id == 0x82
            && chip.device_type == 0x16
            && chip.name == "CH582"
            && chip.flash_size == 458752
            && chip.eeprom_size == 32768,
        "This installer requires the CH582 chip."
    );
    isp.reidentify().context("Chip identification changed")?;
    Ok(isp)
}

fn run(host: &mut dyn Host, action: i32, variant: &str, sha: &str) -> Result<Value> {
    let selection = match action {
        0 if variant.is_empty() && sha.is_empty() => None,
        1 => {
            let image = IMAGES
                .iter()
                .find(|i| i.variant == variant && i.sha == sha)
                .context("Choose a complete, matching image from the bundled release.")?;
            Some((image, image.checked()?))
        }
        _ => bail!("Invalid installer request."),
    };
    host.progress("Checking chip", 0.);
    let mut port = Port::new(host);
    drop(identify(&mut port)?);
    let version = port.bootloader()?;
    let Some((image, binary)) = selection else {
        // This is the entire read-only probe. No data flash is copied to disk or exported.
        port.host.progress("Reading settings marker", 0.5);
        let marker = match settings(&mut port, MARKER)? {
            [0xff, 0xff, 0xff, 0xff] => "A",
            [b'W', b'A', b'N', 0] => "B",
            _ => "unknown",
        };
        let mut result = json!({"chip":"CH582","bootloader":version,"marker":marker});
        if marker == "B" {
            // Build B stores which board it detected at its first start.
            port.host.progress("Reading board number", 0.8);
            if let [id, 0, 0, 0xaa] = settings(&mut port, BOARD)? {
                result["board"] = json!(id);
            }
        }
        port.host.progress("Check complete", 1.);
        return Ok(result);
    };
    ensure!(
        version == "02.40",
        "Unsupported bootloader {version}. Only CH582 02.40 is enabled."
    );
    port.install_len = Some(binary.len());
    {
        let mut isp = identify(&mut port)?;
        isp.reset_config()
            .context("Could not reset the chip configuration")?;
    }
    // A fresh handshake after the configuration change must still match the
    // original identity. Do not retry or reboot if a write or check fails.
    let mut isp = identify(&mut port).context("Recheck after configuration failed")?;
    isp.erase_code((binary.len() / SECTOR_SIZE + 1) as u32)
        .context("Code erase failed")?;
    settle(1000);
    isp.flash(&binary).context("Programming failed")?;
    settle(500);
    isp.verify(&binary)
        .context("Firmware verification failed")?;
    // The device can disconnect before the final reset acknowledgment.
    let rebooted = isp.reset().is_ok();
    drop(isp);
    port.host.progress("Image verified", 1.);
    Ok(
        json!({"chip":"CH582","bootloader":version,"marker":"unknown","verified":true,
        "rebooted":rebooted,"version":VERSION,"variant":image.variant,"bytes":image.bytes.len()}),
    )
}

/// The only two data flash addresses that a probe may read.
const MARKER: u32 = 0;
const BOARD: u32 = 0x300;
fn settings(port: &mut Port<'_>, address: u32) -> Result<[u8; 4]> {
    let mut port = port;
    let reply = (&mut port)
        .transfer(Command::data_read(address, 4))
        .context("Could not read the badge settings")?;
    Ok(reply.payload()[2..].try_into()?)
}

fn settle(ms: u64) {
    if !cfg!(test) {
        std::thread::sleep(Duration::from_millis(ms));
    }
}

// One JSON response at the language boundary. Never propagate a Rust panic into
// a Java or Python caller, or report a failed verification as a successful write.
fn dispatch(host: &mut dyn Host, action: i32, variant: &str, sha: &str) -> String {
    match std::panic::catch_unwind(AssertUnwindSafe(|| run(host, action, variant, sha))) {
        Ok(Ok(reply)) => reply,
        Ok(Err(err)) => json!({"error": format!("{err:#}")}),
        Err(_) => {
            json!({"error":"The installer stopped unexpectedly. Check the badge in ISP mode."})
        }
    }
    .to_string()
}
