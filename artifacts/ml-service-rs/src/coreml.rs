use std::ffi::{CStr, CString, c_char, c_int, c_void};
use std::os::unix::ffi::OsStrExt;
use std::path::Path;
use std::ptr::NonNull;

#[repr(C)]
struct OutputDescriptor {
    name: *const c_char,
    shape: *const usize,
    rank: usize,
    data: *mut f32,
    count: usize,
}

unsafe extern "C" {
    fn cardio_set_startup_qos();
    fn cardio_sha256_file(path: *const c_char, out_digest: *mut u8) -> c_int;
    fn cardio_model_load(
        path: *const c_char,
        cache_key: *const c_char,
        units: c_int,
        message: *mut c_char,
        capacity: usize,
    ) -> *mut c_void;
    fn cardio_model_release(handle: *mut c_void);
    fn cardio_model_predict(
        handle: *mut c_void,
        input_name: *const c_char,
        data: *const f32,
        count: usize,
        shape: *const usize,
        rank: usize,
        outputs: *const OutputDescriptor,
        output_count: usize,
        message: *mut c_char,
        capacity: usize,
    ) -> c_int;
}

pub(crate) fn set_startup_qos() {
    unsafe { cardio_set_startup_qos() };
}

pub(crate) fn sha256_file_hex(path: &Path) -> Result<String, String> {
    let path_c = CString::new(path.as_os_str().as_bytes()).map_err(|err| err.to_string())?;
    let mut digest = [0u8; 32];
    let ok = unsafe { cardio_sha256_file(path_c.as_ptr(), digest.as_mut_ptr()) };
    if ok == 0 {
        return Err(format!("{}: failed to hash file", path.display()));
    }
    let mut hex = String::with_capacity(64);
    for byte in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut hex, "{byte:02x}");
    }
    Ok(hex)
}

pub(crate) struct Model(NonNull<c_void>);

// The retained MLModel can move across threads. The inference engine owns it
// behind a mutex and makes at most one prediction on it at a time.
unsafe impl Send for Model {}

impl Model {
    pub(crate) fn load(
        path: &Path,
        compute_units: &str,
        cache_key: Option<&str>,
    ) -> Result<Self, String> {
        let units = match compute_units {
            "cpu_only" => 0,
            "cpu_and_gpu" => 1,
            "all" => 2,
            "cpu_and_neural_engine" => 3,
            other => return Err(format!("Unsupported Core ML compute units: {other}")),
        };
        let path_c = CString::new(path.as_os_str().as_bytes()).map_err(|err| err.to_string())?;
        let cache_key_c = cache_key
            .map(|key| CString::new(key).map_err(|err| err.to_string()))
            .transpose()?;
        let cache_key_ptr = cache_key_c
            .as_ref()
            .map_or(std::ptr::null(), |key| key.as_ptr());
        let mut message = [0 as c_char; 1024];
        // The bridge consumes the path during the call and returns a retained handle.
        let handle = unsafe {
            cardio_model_load(
                path_c.as_ptr(),
                cache_key_ptr,
                units,
                message.as_mut_ptr(),
                message.len(),
            )
        };
        NonNull::new(handle)
            .map(Self)
            .ok_or_else(|| format!("{}: {}", path.display(), error_message(&message)))
    }

    pub(crate) fn predict(
        &self,
        input: &[f32],
        shape: &[usize],
        outputs: &[(&str, &[usize])],
    ) -> Result<Vec<Vec<f32>>, String> {
        self.predict_named("image", input, shape, outputs)
    }

    pub(crate) fn predict_named(
        &self,
        input_name: &str,
        input: &[f32],
        shape: &[usize],
        outputs: &[(&str, &[usize])],
    ) -> Result<Vec<Vec<f32>>, String> {
        if tensor_len(shape)? != input.len() {
            return Err("Unexpected length for Core ML input tensor".into());
        }
        let input_name_c = CString::new(input_name).map_err(|err| err.to_string())?;
        let names = outputs
            .iter()
            .map(|(name, _)| CString::new(*name).map_err(|err| err.to_string()))
            .collect::<Result<Vec<_>, _>>()?;
        let mut values = outputs
            .iter()
            .map(|(_, shape)| Ok(vec![0.0; tensor_len(shape)?]))
            .collect::<Result<Vec<_>, String>>()?;
        let descriptors = outputs
            .iter()
            .zip(&names)
            .zip(&mut values)
            .map(|(((_, shape), name), values)| OutputDescriptor {
                name: name.as_ptr(),
                shape: shape.as_ptr(),
                rank: shape.len(),
                data: values.as_mut_ptr(),
                count: values.len(),
            })
            .collect::<Vec<_>>();
        let mut message = [0 as c_char; 1024];

        // All buffers and names remain alive through the synchronous call.
        let success = unsafe {
            cardio_model_predict(
                self.0.as_ptr(),
                input_name_c.as_ptr(),
                input.as_ptr(),
                input.len(),
                shape.as_ptr(),
                shape.len(),
                descriptors.as_ptr(),
                descriptors.len(),
                message.as_mut_ptr(),
                message.len(),
            )
        };
        if success == 0 {
            return Err(error_message(&message));
        }
        if values.iter().flatten().any(|value| !value.is_finite()) {
            return Err("Core ML returned a non-finite value".into());
        }
        Ok(values)
    }
}

impl Drop for Model {
    fn drop(&mut self) {
        // The model was retained exactly once by cardio_model_load.
        unsafe { cardio_model_release(self.0.as_ptr()) };
    }
}

fn tensor_len(shape: &[usize]) -> Result<usize, String> {
    if shape.is_empty() || shape.contains(&0) {
        return Err("Empty Core ML tensor".into());
    }
    shape
        .iter()
        .try_fold(1usize, |length, axis| length.checked_mul(*axis))
        .filter(|length| *length <= 16_000_000)
        .ok_or_else(|| "Core ML tensor exceeds the supported size".into())
}

fn error_message(message: &[c_char; 1024]) -> String {
    // The buffer starts zero-filled and snprintf always terminates it.
    unsafe { CStr::from_ptr(message.as_ptr()) }
        .to_string_lossy()
        .into_owned()
}
