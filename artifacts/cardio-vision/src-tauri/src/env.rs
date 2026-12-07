use rand::RngCore;
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Clone)]
pub struct RuntimePaths {
    pub user_data_dir: PathBuf,
    pub reports_dir: PathBuf,
    pub captures_dir: PathBuf,
    pub encryption_key_path: PathBuf,
    pub tmp_dir: PathBuf,
    pub user_env_path: PathBuf,
}

#[derive(Clone)]
pub struct AppLogger {
    file: Arc<Mutex<Option<fs::File>>>,
    secrets: Arc<Mutex<Vec<String>>>,
}

impl AppLogger {
    pub fn new(log_path: &Path) -> Self {
        if let Some(parent) = log_path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(log_path)
            .ok();
        Self {
            file: Arc::new(Mutex::new(file)),
            secrets: Arc::new(Mutex::new(Vec::new())),
        }
    }

    pub fn register_secrets(&self, env_map: &HashMap<String, String>) {
        const KEYS: &[&str] = &[
            "GOOGLE_API_KEY",
            "GEMINI_API_KEY",
            "VITE_GEMINI_LIVE_API_KEY",
            "ENCRYPTION_KEY",
            "RETINASCOPE_SHARED_SECRET",
        ];
        if let Ok(mut guard) = self.secrets.lock() {
            guard.clear();
            for key in KEYS {
                if let Some(val) = env_map.get(*key) {
                    if val.len() > 8 {
                        guard.push(val.clone());
                    }
                }
            }
        }
    }

    fn redact(&self, input: &str) -> String {
        let mut out = input.to_string();
        if let Ok(guard) = self.secrets.lock() {
            for secret in guard.iter() {
                if !secret.is_empty() {
                    out = out.replace(secret, "[REDACTED]");
                }
            }
        }
        out
    }

    pub fn info(&self, msg: &str) {
        self.write_line("INFO", msg);
    }

    pub fn error(&self, msg: &str) {
        self.write_line("ERROR", msg);
    }

    fn write_line(&self, level: &str, msg: &str) {
        let redacted = self.redact(msg);
        let ts = iso_timestamp_ms();
        let line = if level == "ERROR" {
            format!("[{ts}] [ERROR] {redacted}\n")
        } else {
            format!("[{ts}] {redacted}\n")
        };
        if let Ok(mut guard) = self.file.lock() {
            if let Some(f) = guard.as_mut() {
                let _ = f.write_all(line.as_bytes());
                let _ = f.flush();
            }
        }
        if level == "ERROR" {
            eprint!("{line}");
        } else {
            print!("{line}");
        }
    }
}

fn iso_timestamp_ms() -> String {
    let dur = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    format!("{}.{:03}Z", dur.as_secs(), dur.subsec_millis())
}

pub fn parse_user_data_override() -> Option<PathBuf> {
    let args: Vec<String> = std::env::args().collect();
    let mut i = 1;
    while i < args.len() {
        let arg = &args[i];
        if let Some(val) = arg.strip_prefix("--user-data-dir=") {
            if !val.trim().is_empty() {
                return Some(PathBuf::from(val.trim()));
            }
        } else if arg == "--user-data-dir" {
            if let Some(next) = args.get(i + 1) {
                if !next.trim().is_empty() {
                    return Some(PathBuf::from(next.trim()));
                }
            }
        }
        i += 1;
    }
    None
}

pub fn default_user_data_dir() -> PathBuf {
    if let Some(override_dir) = parse_user_data_override() {
        return override_dir;
    }
    let home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/tmp"));
    home.join("Library")
        .join("Application Support")
        .join("Cardio Vision AI")
}

pub fn random_hex_32() -> String {
    let mut buf = [0u8; 32];
    rand::rngs::OsRng.fill_bytes(&mut buf);
    let mut out = String::with_capacity(64);
    for byte in buf {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{byte:02x}");
    }
    out
}

fn is_valid_hex_64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

fn write_secret_file_0600(path: &Path, content: &str) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating parent dir {}: {e}", parent.display()))?;
    }
    let mut file = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .mode(0o600)
        .open(path)
        .map_err(|e| format!("Failed writing secret {}: {e}", path.display()))?;
    file.write_all(content.as_bytes())
        .map_err(|e| format!("Failed writing secret bytes {}: {e}", path.display()))?;
    Ok(())
}

fn parse_and_apply_env_file(
    path: &Path,
    inherited: &HashSet<String>,
    env_map: &mut HashMap<String, String>,
) {
    let Ok(content) = fs::read_to_string(path) else {
        return;
    };
    for raw_line in content.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let cleaned = trimmed
            .strip_prefix("export ")
            .map(str::trim)
            .unwrap_or(trimmed);
        let Some(eq_idx) = cleaned.find('=') else {
            continue;
        };
        if eq_idx == 0 {
            continue;
        }
        let key = cleaned[..eq_idx].trim().to_string();
        if inherited.contains(&key) {
            continue;
        }
        let mut val = cleaned[eq_idx + 1..].trim();
        if (val.starts_with('"') && val.ends_with('"') && val.len() >= 2)
            || (val.starts_with('\'') && val.ends_with('\'') && val.len() >= 2)
        {
            val = &val[1..val.len() - 1];
        }
        if !val.is_empty() {
            env_map.insert(key, val.to_string());
        }
    }
}

pub fn initialize_runtime_env(
    is_packaged: bool,
    dev_project_root: Option<&Path>,
) -> Result<(RuntimePaths, HashMap<String, String>, AppLogger), String> {
    let user_data_dir = default_user_data_dir();
    let logs_dir = user_data_dir.join("logs");
    let log_file = logs_dir.join("cardiovision.log");
    fs::create_dir_all(&logs_dir)
        .map_err(|e| format!("Failed creating logs dir {}: {e}", logs_dir.display()))?;
    let logger = AppLogger::new(&log_file);

    let mut env_map: HashMap<String, String> = std::env::vars().collect();
    let inherited: HashSet<String> = env_map
        .iter()
        .filter(|(_, v)| !v.is_empty())
        .map(|(k, _)| k.clone())
        .collect();

    let home = env_map
        .get("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("/tmp"));
    let user_env_path = env_map
        .get("CARDIO_USER_ENV_PATH")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".cardiovision.env"));

    if !is_packaged {
        if let Some(root) = dev_project_root {
            parse_and_apply_env_file(&root.join(".env"), &inherited, &mut env_map);
        }
    }
    parse_and_apply_env_file(&user_env_path, &inherited, &mut env_map);
    parse_and_apply_env_file(&user_data_dir.join(".env"), &inherited, &mut env_map);

    let resolved_gemini_key = env_map
        .get("GOOGLE_API_KEY")
        .filter(|v| !v.is_empty())
        .or_else(|| env_map.get("GEMINI_API_KEY").filter(|v| !v.is_empty()))
        .or_else(|| {
            env_map
                .get("VITE_GEMINI_LIVE_API_KEY")
                .filter(|v| !v.is_empty())
        })
        .cloned();
    if let Some(key) = resolved_gemini_key {
        env_map
            .entry("GOOGLE_API_KEY".into())
            .or_insert_with(|| key.clone());
        env_map
            .entry("GEMINI_API_KEY".into())
            .or_insert_with(|| key.clone());
        env_map
            .entry("VITE_GEMINI_LIVE_API_KEY".into())
            .or_insert(key);
    }

    let reports_dir = env_map
        .get("REPORTS_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| user_data_dir.join("reports"));
    let captures_dir = env_map
        .get("RETINASCOPE_CAPTURES_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| user_data_dir.join("retinascope-captures"));
    let encryption_key_path = env_map
        .get("CARDIO_ENCRYPTION_KEY_PATH")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| user_data_dir.join("encryption.key"));
    let pairing_key_path = user_data_dir.join("retinascope-pairing-key");
    let tmp_dir = user_data_dir.join("tmp");

    for dir in [
        &user_data_dir,
        &logs_dir,
        &reports_dir,
        &captures_dir,
        &tmp_dir,
    ] {
        fs::create_dir_all(dir)
            .map_err(|e| format!("Failed creating runtime dir {}: {e}", dir.display()))?;
    }
    if let Some(parent) = encryption_key_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating key parent {}: {e}", parent.display()))?;
    }

    let existing_pairing = env_map
        .get("RETINASCOPE_SHARED_SECRET")
        .map(|s| s.trim().to_string())
        .filter(|s| s.len() >= 16);
    if existing_pairing.is_none() {
        let from_disk = fs::read_to_string(&pairing_key_path)
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| s.len() >= 16);
        let secret = match from_disk {
            Some(saved) => saved,
            None => {
                let fresh = random_hex_32();
                write_secret_file_0600(&pairing_key_path, &fresh)?;
                fresh
            }
        };
        env_map.insert("RETINASCOPE_SHARED_SECRET".into(), secret);
    }

    let existing_enc = env_map
        .get("ENCRYPTION_KEY")
        .map(|s| s.trim().to_string())
        .filter(|s| is_valid_hex_64(s));
    if existing_enc.is_none() {
        let from_disk = fs::read_to_string(&encryption_key_path)
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| is_valid_hex_64(s));
        let key = match from_disk {
            Some(saved) => saved,
            None => {
                let fresh = random_hex_32();
                write_secret_file_0600(&encryption_key_path, &fresh)?;
                fresh
            }
        };
        env_map.insert("ENCRYPTION_KEY".into(), key);
    }

    logger.register_secrets(&env_map);

    let paths = RuntimePaths {
        user_data_dir,
        reports_dir,
        captures_dir,
        encryption_key_path,
        tmp_dir,
        user_env_path,
    };

    Ok((paths, env_map, logger))
}
