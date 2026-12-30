use crate::Host;
use anyhow::{bail, ensure, Context, Result};
use std::time::Duration;
use wchisp::{
    constants::{commands::*, CFG_MASK_ALL, CFG_MASK_RDPR_USER_DATA_WPR, MAX_PACKET_SIZE},
    Transport,
};

/// Preserve the USB handle chosen and checked by the host. A probe cannot issue
/// destructive opcodes, even if an upstream library were to change its behavior.
pub(super) struct Port<'a> {
    pub host: &'a mut dyn Host,
    pub install_len: Option<usize>,
    request: Option<Vec<u8>>,
    identity: Option<[u8; 12]>,
    last_step: Option<(u8, usize)>,
}

impl<'a> Port<'a> {
    pub fn new(host: &'a mut dyn Host) -> Self {
        Self {
            host,
            install_len: None,
            request: None,
            identity: None,
            last_step: None,
        }
    }

    pub fn bootloader(&self) -> Result<String> {
        let id = self
            .identity
            .context("No bootloader revision was returned.")?;
        Ok(format!("{:x}{:x}.{:x}{:x}", id[0], id[1], id[2], id[3]))
    }

    fn announce(&mut self, req: &[u8]) -> Result<()> {
        let Some(len) = self.install_len else {
            bail!("The read-only check blocked an unexpected command.");
        };
        let (stage, fraction) = match req[0] {
            WRITE_CONFIG => ("Resetting chip configuration", 0.03),
            ERASE => ("Erasing code", 0.06),
            PROGRAM | VERIFY => {
                let address = u32::from_le_bytes(req[3..7].try_into()?) as usize;
                ensure!(
                    req.len() >= 8 && address + req.len() - 8 <= len,
                    "Image range error."
                );
                let part = address as f64 / len as f64;
                if req[0] == PROGRAM {
                    ("Writing firmware", 0.10 + 0.45 * part)
                } else {
                    ("Verifying firmware", 0.55 + 0.43 * part)
                }
            }
            ISP_KEY => return Ok(()),
            ISP_END => ("Restarting badge", 0.99),
            _ => bail!("Unexpected command during installation."),
        };
        let step = (req[0], (100. * fraction) as usize);
        if self.last_step != Some(step) {
            self.last_step = Some(step);
            self.host.progress(stage, fraction);
        }
        Ok(())
    }

    // Validate before passing device-controlled data to the library. It indexes
    // directly into fixed-length identification, key and verification replies.
    fn validate(&mut self, request: &[u8], reply: &[u8]) -> Result<()> {
        ensure!(
            (4..=MAX_PACKET_SIZE).contains(&reply.len()),
            "Invalid USB reply size."
        );
        ensure!(
            request[0] == reply[0],
            "Bootloader replied to a different command."
        );
        let body = &reply[4..];
        ensure!(
            u16::from_le_bytes([reply[2], reply[3]]) as usize == body.len(),
            "Malformed USB reply."
        );
        ensure!(
            matches!(reply[1], 0 | 0x82),
            "Bootloader refused command 0x{:02x} (status 0x{:02x}).",
            request[0],
            reply[1]
        );
        match request[0] {
            IDENTIFY => ensure!(
                body.starts_with(&[0x82, 0x16]),
                "Incompatible chip. A CH582 is required."
            ),
            READ_CONFIG if request[3] == CFG_MASK_ALL => {
                ensure!(body.len() >= 26, "Incomplete chip identity.");
                let identity: [u8; 12] = body[14..26].try_into()?;
                ensure!(
                    identity[..4].iter().all(|v| *v <= 0xf),
                    "Invalid bootloader revision."
                );
                ensure!(
                    self.identity.get_or_insert(identity) == &identity,
                    "The chip identity changed."
                );
            }
            READ_CONFIG => ensure!(body.len() == 14, "Incomplete chip configuration."),
            DATA_READ => ensure!(
                body.len() == 6,
                "The badge did not return the four settings bytes."
            ),
            ISP_KEY | VERIFY | PROGRAM => ensure!(!body.is_empty(), "Missing bootloader status."),
            ERASE | WRITE_CONFIG | ISP_END => ensure!(
                body.first().copied().unwrap_or(0) == 0,
                "The bootloader rejected command 0x{:02x}.",
                request[0]
            ),
            _ => bail!("Unrecognized reply."),
        }
        Ok(())
    }
}

impl Transport for &mut Port<'_> {
    fn send_raw(&mut self, raw: &[u8]) -> Result<()> {
        ensure!(
            self.request.is_none() && (3..=MAX_PACKET_SIZE).contains(&raw.len()),
            "Invalid request."
        );
        match raw[0] {
            IDENTIFY => {}
            READ_CONFIG if raw.get(3) == Some(&CFG_MASK_ALL) => {}
            READ_CONFIG
                if self.install_len.is_some()
                    && raw.get(3) == Some(&CFG_MASK_RDPR_USER_DATA_WPR) => {}
            DATA_READ => ensure!(
                (raw == [DATA_READ, 6, 0, 0, 0, 0, 0, 4, 0]
                    || raw == [DATA_READ, 6, 0, 0, 3, 0, 0, 4, 0])
                    && self.install_len.is_none(),
                "Unsupported read."
            ),
            _ => self.announce(raw)?,
        }
        self.request = Some(raw.to_vec());
        Ok(())
    }
    fn recv_raw(&mut self, timeout: Duration) -> Result<Vec<u8>> {
        let request = self.request.take().context("Missing USB request.")?;
        let reply = self
            .host
            .exchange(&request, timeout.as_millis().try_into()?)?;
        self.validate(&request, &reply)?;
        Ok(reply)
    }
}
