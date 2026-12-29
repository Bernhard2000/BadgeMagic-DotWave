use super::{dispatch, Host};
use anyhow::{ensure, Result};
use std::ffi::{c_char, CStr, CString};

type Exchange = extern "C" fn(*const u8, u32, *mut u8, u32, u32) -> i32;
type Progress = extern "C" fn(*const c_char, f64);

struct Linux {
    exchange: Exchange,
    progress: Progress,
}

impl Host for Linux {
    fn exchange(&mut self, request: &[u8], timeout: u32) -> Result<Vec<u8>> {
        let mut reply = [0; 64];
        let count = (self.exchange)(
            request.as_ptr(),
            request.len() as u32,
            reply.as_mut_ptr(),
            64,
            timeout,
        );
        ensure!(
            (1..=64).contains(&count),
            "USB exchange failed. Check the cable and ISP mode."
        );
        Ok(reply[..count as usize].to_vec())
    }

    fn progress(&mut self, stage: &str, fraction: f64) {
        if let Ok(name) = CString::new(stage) {
            (self.progress)(name.as_ptr(), fraction);
        }
    }
}

/// # Safety
/// Caller provides valid NUL-terminated inputs, a writable result buffer with
/// the supplied capacity, and synchronous callbacks valid until the call returns.
/// The callbacks may not retain references to the request, reply or stage.
#[no_mangle]
pub unsafe extern "C" fn dotwave_isp_run(
    action: i32,
    variant: *const c_char,
    sha256: *const c_char,
    exchange: Option<Exchange>,
    progress: Option<Progress>,
    result: *mut u8,
    capacity: u32,
) -> i32 {
    if variant.is_null() || sha256.is_null() || result.is_null() || capacity < 4096 {
        return -1;
    }
    let (Some(exchange), Some(progress)) = (exchange, progress) else {
        return -1;
    };
    let (Ok(variant), Ok(sha)) = (
        CStr::from_ptr(variant).to_str(),
        CStr::from_ptr(sha256).to_str(),
    ) else {
        return -1;
    };
    let text = dispatch(&mut Linux { exchange, progress }, action, variant, sha);
    if text.len() > capacity as usize {
        return -1;
    }
    std::ptr::copy_nonoverlapping(text.as_ptr(), result, text.len());
    text.len() as i32
}
