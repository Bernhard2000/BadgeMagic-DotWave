use crate::{dispatch, Host};
use anyhow::{bail, Result};
use jni::{
    objects::{JByteArray, JObject, JString, JValue},
    sys::{jint, jstring},
    JNIEnv,
};
use std::ptr;

struct Android<'a, 'local> {
    env: &'a mut JNIEnv<'local>,
    object: JObject<'local>,
}

impl Host for Android<'_, '_> {
    fn exchange(&mut self, request: &[u8], timeout: u32) -> Result<Vec<u8>> {
        // Every chunk makes Java local references. Release each frame at once
        // instead of retaining thousands of arrays until the installation ends.
        let result: jni::errors::Result<Vec<u8>> = self.env.with_local_frame(4, |env| {
            let buffer = env.byte_array_from_slice(request)?;
            let response = env
                .call_method(
                    &self.object,
                    "exchange",
                    "([BI)[B",
                    &[JValue::Object(&buffer), JValue::Int(timeout as jint)],
                )?
                .l()?;
            env.convert_byte_array(JByteArray::from(response))
        });
        match result {
            Ok(reply) => Ok(reply),
            Err(_) => {
                // In particular, a reset disconnect must not leave the VM with
                // a pending exception that hides successful verification.
                let _ = self.env.exception_clear();
                bail!("USB exchange failed. Check the cable and ISP mode.")
            }
        }
    }

    fn progress(&mut self, stage: &str, fraction: f64) {
        let result: jni::errors::Result<()> = self.env.with_local_frame(3, |env| {
            let name = env.new_string(stage)?;
            env.call_method(
                &self.object,
                "progress",
                "(Ljava/lang/String;D)V",
                &[JValue::Object(&name), JValue::Double(fraction)],
            )?;
            Ok(())
        });
        if result.is_err() {
            // A failed progress notification must not abort a write.
            let _ = self.env.exception_clear();
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_app_dotwave_BadgeIsp_runNative<'local>(
    mut env: JNIEnv<'local>,
    object: JObject<'local>,
    action: jint,
    variant: JString<'local>,
    sha: JString<'local>,
) -> jstring {
    let (Ok(variant), Ok(sha)) = (env.get_string(&variant), env.get_string(&sha)) else {
        return ptr::null_mut();
    };
    let variant: String = variant.into();
    let sha: String = sha.into();
    let text = dispatch(
        &mut Android {
            env: &mut env,
            object,
        },
        action,
        &variant,
        &sha,
    );
    env.new_string(text)
        .map(JString::into_raw)
        .unwrap_or(ptr::null_mut())
}
