use crate::env::{AppLogger, RuntimePaths};
use bytes::Bytes;
use http_body_util::{BodyExt, Empty};
use hyper::Request;
use hyper_util::client::legacy::connect::HttpConnector;
use hyper_util::client::legacy::Client;
use hyper_util::rt::TokioExecutor;
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
use std::net::{SocketAddr, TcpListener as StdTcpListener, TcpStream as StdTcpStream};
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};

#[derive(Clone, Debug)]
pub struct RuntimePorts {
    pub api_port: u16,
    pub ml_port: u16,
    pub frontend_port: u16,
}

#[derive(Clone, Debug)]
pub struct BundleLayout {
    pub is_packaged: bool,
    pub frontend_dir: PathBuf,
    pub api_server_dir: PathBuf,
    pub node_bin: PathBuf,
    pub ml_bin: PathBuf,
    pub ml_cwd: PathBuf,
    pub models_dir: PathBuf,
}

struct ManagedChild {
    label: &'static str,
    pid: u32,
    child: Child,
}

pub struct ProcessSupervisor {
    logger: AppLogger,
    children: Mutex<Vec<ManagedChild>>,
    api_stderr_tail: Arc<Mutex<VecDeque<String>>>,
    ml_stderr_tail: Arc<Mutex<VecDeque<String>>>,
    api_pid: Mutex<Option<u32>>,
    ml_pid: Mutex<Option<u32>>,
    shutting_down: AtomicBool,
}

impl ProcessSupervisor {
    pub fn new(logger: AppLogger) -> Self {
        Self {
            logger,
            children: Mutex::new(Vec::new()),
            api_stderr_tail: Arc::new(Mutex::new(VecDeque::with_capacity(20))),
            ml_stderr_tail: Arc::new(Mutex::new(VecDeque::with_capacity(20))),
            api_pid: Mutex::new(None),
            ml_pid: Mutex::new(None),
            shutting_down: AtomicBool::new(false),
        }
    }

    pub fn api_pid(&self) -> Option<u32> {
        *self.api_pid.lock().unwrap()
    }

    pub fn ml_pid(&self) -> Option<u32> {
        *self.ml_pid.lock().unwrap()
    }

    pub fn spawn_backends(
        &self,
        layout: &BundleLayout,
        ports: &RuntimePorts,
        runtime_id: &str,
        runtime_paths: &RuntimePaths,
        base_env: &HashMap<String, String>,
    ) -> Result<(), String> {
        verify_executable(&layout.ml_bin, "cardiovision-server")?;
        verify_executable(&layout.node_bin, "cardio-node")?;
        let api_entry = layout.api_server_dir.join("dist").join("index.mjs");
        if !api_entry.is_file() {
            return Err(format!(
                "Express API entrypoint not found at {}",
                api_entry.display()
            ));
        }
        if !layout.models_dir.join("exported_manifest.json").is_file() {
            return Err(format!(
                "Core ML exported_manifest.json missing under {}",
                layout.models_dir.display()
            ));
        }

        // 1. Spawn Express API server (RetinaScope V2 + report encryption + gateway)
        self.logger.info(&format!(
            "Spawning Node Express API server ({}) on port {}...",
            layout.node_bin.display(),
            ports.api_port
        ));
        let mut api_cmd = Command::new(&layout.node_bin);
        api_cmd
            .arg("./dist/index.mjs")
            .current_dir(&layout.api_server_dir)
            .env_clear()
            .envs(base_env)
            .env("PORT", ports.api_port.to_string())
            .env("NODE_ENV", "production")
            .env(
                "CARDIO_PACKAGED",
                if layout.is_packaged {
                    "1".to_string()
                } else {
                    base_env
                        .get("CARDIO_PACKAGED")
                        .cloned()
                        .unwrap_or_else(|| "0".into())
                },
            )
            .env("CARDIO_RUNTIME_ID", runtime_id)
            .env(
                "CARDIO_ENABLE_LAN",
                base_env
                    .get("CARDIO_ENABLE_LAN")
                    .cloned()
                    .unwrap_or_else(|| "1".into()),
            )
            .env("ML_SERVICE_URL", format!("http://127.0.0.1:{}", ports.ml_port))
            .env("REPORTS_DIR", &runtime_paths.reports_dir)
            .env("CARDIO_ENCRYPTION_KEY_PATH", &runtime_paths.encryption_key_path)
            .env("RETINASCOPE_CAPTURES_DIR", &runtime_paths.captures_dir)
            .env("CARDIO_USER_ENV_PATH", &runtime_paths.user_env_path)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        configure_process_group(&mut api_cmd);

        let mut api_child = api_cmd
            .spawn()
            .map_err(|e| format!("Failed spawning Express API server: {e}"))?;
        let api_pid = api_child
            .id()
            .ok_or_else(|| "Express API server missing PID".to_string())?;
        *self.api_pid.lock().unwrap() = Some(api_pid);
        attach_log_pipes(
            &mut api_child,
            "API",
            self.logger.clone(),
            Some(Arc::clone(&self.api_stderr_tail)),
        );
        self.children.lock().unwrap().push(ManagedChild {
            label: "API server",
            pid: api_pid,
            child: api_child,
        });

        // 2. Spawn Rust/Core ML inference service (cardiovision-server)
        self.logger.info(&format!(
            "Spawning Rust/CoreML service ({}) on port {}...",
            layout.ml_bin.display(),
            ports.ml_port
        ));
        let mut ml_cmd = Command::new(&layout.ml_bin);
        ml_cmd
            .current_dir(&layout.ml_cwd)
            .env_clear()
            .env("PORT", ports.ml_port.to_string())
            .env("CARDIO_RUNTIME_ID", runtime_id)
            .env("TMPDIR", &runtime_paths.tmp_dir)
            .env("CARDIO_ML_MODELS_DIR", &layout.models_dir)
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        if let Some(home) = base_env.get("HOME") {
            ml_cmd.env("HOME", home);
        }
        if let Some(path) = base_env.get("PATH") {
            ml_cmd.env("PATH", path);
        }
        for (k, v) in base_env {
            if !v.is_empty()
                && (k.starts_with("CARDIO_SIDECAR_")
                    || k.starts_with("CARDIO_MEDGEMMA_")
                    || k.starts_with("CARDIO_LOCAL_MEDGEMMA"))
            {
                ml_cmd.env(k, v);
            }
        }
        configure_process_group(&mut ml_cmd);

        let mut ml_child = ml_cmd
            .spawn()
            .map_err(|e| format!("Failed spawning cardiovision-server: {e}"))?;
        let ml_pid = ml_child
            .id()
            .ok_or_else(|| "cardiovision-server missing PID".to_string())?;
        *self.ml_pid.lock().unwrap() = Some(ml_pid);
        attach_log_pipes(
            &mut ml_child,
            "Rust/CoreML",
            self.logger.clone(),
            Some(Arc::clone(&self.ml_stderr_tail)),
        );
        self.children.lock().unwrap().push(ManagedChild {
            label: "Rust/CoreML service",
            pid: ml_pid,
            child: ml_child,
        });

        // 3. Optional macOS Bonjour advertisement for RetinaScope LAN discovery
        let lan_enabled = base_env
            .get("CARDIO_ENABLE_LAN")
            .map(|v| v != "0")
            .unwrap_or(true);
        if lan_enabled {
            self.spawn_bonjour(ports.api_port);
        }

        Ok(())
    }

    fn spawn_bonjour(&self, api_port: u16) {
        self.logger.info(&format!(
            "[Bonjour] Advertising RetinaScope service on port {api_port}"
        ));
        let mut cmd = Command::new("dns-sd");
        cmd.args([
            "-R",
            "CardioVisionAI",
            "_retinascope._tcp",
            "local",
            &api_port.to_string(),
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
        configure_process_group(&mut cmd);

        match cmd.spawn() {
            Ok(mut child) => {
                if let Some(pid) = child.id() {
                    attach_log_pipes(&mut child, "Bonjour", self.logger.clone(), None);
                    self.children.lock().unwrap().push(ManagedChild {
                        label: "Bonjour dns-sd",
                        pid,
                        child,
                    });
                }
            }
            Err(err) => {
                self.logger
                    .error(&format!("[Bonjour] failed to spawn dns-sd: {err}"));
            }
        }
    }

    pub async fn wait_for_backends(
        &self,
        ports: &RuntimePorts,
        runtime_id: &str,
    ) -> Result<(), String> {
        let mut connector = HttpConnector::new();
        connector.set_nodelay(true);
        let client: Client<HttpConnector, Empty<Bytes>> =
            Client::builder(TokioExecutor::new()).build(connector);

        let api_url = format!("http://127.0.0.1:{}/api/health/ping", ports.api_port);
        let ml_url = format!("http://127.0.0.1:{}/health", ports.ml_port);
        let api_pid = self.api_pid();
        let ml_pid = self.ml_pid();

        let max_attempts: u32 = 7200; // 180s at 25ms interval
        let mut api_ready = false;
        let mut ml_ready = false;
        for attempt in 1..=max_attempts {
            if self.shutting_down.load(Ordering::SeqCst) {
                return Err("Application is shutting down.".into());
            }

            if let Some(err) = self.check_premature_exits() {
                return Err(err);
            }

            let api_fut = async {
                if api_ready {
                    None
                } else {
                    fetch_json(&client, &api_url, Duration::from_millis(1500)).await
                }
            };
            let ml_fut = async {
                if ml_ready {
                    None
                } else {
                    fetch_json(&client, &ml_url, Duration::from_millis(1500)).await
                }
            };
            let (api_health, ml_health) = tokio::join!(api_fut, ml_fut);

            if !api_ready {
                api_ready = matches_owned(&api_health, runtime_id, api_pid)
                    && api_health
                        .as_ref()
                        .and_then(|v| v.get("status").and_then(Value::as_str))
                        == Some("ok");
            }

            if !ml_ready && matches_owned(&ml_health, runtime_id, ml_pid) {
                let data = ml_health.as_ref().unwrap();
                let model_loading = data.get("model_loading").and_then(Value::as_bool);
                let model_loaded = data.get("model_loaded").and_then(Value::as_bool);
                if model_loading == Some(false) && model_loaded == Some(false) {
                    return Err(
                        "Rust/CoreML service finished loading with model_loaded=false.".into(),
                    );
                }
                ml_ready = data.get("status").and_then(Value::as_str) == Some("ok")
                    && model_loaded == Some(true)
                    && model_loading == Some(false);
            }

            if attempt == 1 || attempt % 40 == 0 || (api_ready && ml_ready) {
                self.logger.info(&format!(
                    "Health check #{attempt}: Node API ({}) = {api_ready}, Rust/CoreML ({}) = {ml_ready}",
                    ports.api_port, ports.ml_port
                ));
            }

            if api_ready && ml_ready {
                return Ok(());
            }

            tokio::time::sleep(Duration::from_millis(25)).await;
        }

        Err("Timed out waiting for Express API or Rust/CoreML model readiness.".into())
    }

    fn check_premature_exits(&self) -> Option<String> {
        let mut guard = self.children.lock().unwrap();
        for managed in guard.iter_mut() {
            if managed.label == "Bonjour dns-sd" {
                continue;
            }
            if let Ok(Some(status)) = managed.child.try_wait() {
                let tail = if managed.label == "API server" {
                    tail_snapshot(&self.api_stderr_tail)
                } else {
                    tail_snapshot(&self.ml_stderr_tail)
                };
                let suffix = if tail.is_empty() {
                    String::new()
                } else {
                    format!("\n\n{tail}")
                };
                return Some(format!(
                    "{} exited prematurely ({status}).{suffix}",
                    managed.label
                ));
            }
        }
        None
    }

    pub fn shutdown_all(&self) {
        if self.shutting_down.swap(true, Ordering::SeqCst) {
            return;
        }
        let mut children = {
            let mut guard = self.children.lock().unwrap();
            std::mem::take(&mut *guard)
        };
        if children.is_empty() {
            return;
        }

        for managed in &children {
            self.logger.info(&format!(
                "Terminating {} (pid={})...",
                managed.label, managed.pid
            ));
            signal_process_group(managed.pid, libc::SIGTERM);
        }

        let deadline = Instant::now() + Duration::from_millis(1800);
        while Instant::now() < deadline {
            let mut any_alive = false;
            for managed in &mut children {
                match managed.child.try_wait() {
                    Ok(Some(_)) => {}
                    _ => any_alive = true,
                }
            }
            if !any_alive {
                self.logger.info("[Shutdown] All sidecar processes exited cleanly.");
                return;
            }
            std::thread::sleep(Duration::from_millis(40));
        }

        for managed in &mut children {
            if !matches!(managed.child.try_wait(), Ok(Some(_))) {
                self.logger.info(&format!(
                    "Force killing stubborn {} (pid={}) with SIGKILL...",
                    managed.label, managed.pid
                ));
                signal_process_group(managed.pid, libc::SIGKILL);
                let _ = managed.child.start_kill();
            }
        }

        // Confirm every SIGKILL'd child (including Core ML / Metal buffers) is fully reaped by the kernel.
        let reap_deadline = Instant::now() + Duration::from_millis(1500);
        while Instant::now() < reap_deadline {
            let mut any_alive = false;
            for managed in &mut children {
                if !matches!(managed.child.try_wait(), Ok(Some(_))) {
                    any_alive = true;
                }
            }
            if !any_alive {
                self.logger.info("[Shutdown] All sidecar processes fully reaped.");
                return;
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

impl Drop for ProcessSupervisor {
    fn drop(&mut self) {
        self.shutdown_all();
    }
}

fn configure_process_group(cmd: &mut Command) {
    unsafe {
        cmd.pre_exec(|| {
            if libc::setpgid(0, 0) != 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
}

fn signal_process_group(pid: u32, sig: libc::c_int) {
    let pgid = -(pid as libc::pid_t);
    unsafe {
        if libc::kill(pgid, sig) != 0 {
            let _ = libc::kill(pid as libc::pid_t, sig);
        }
    }
}

fn verify_executable(path: &Path, label: &str) -> Result<(), String> {
    let meta = std::fs::metadata(path)
        .map_err(|e| format!("{label} binary not found at {}: {e}", path.display()))?;
    if !meta.is_file() || (meta.permissions().mode() & 0o111) == 0 {
        return Err(format!(
            "{label} binary is not executable at {}",
            path.display()
        ));
    }
    Ok(())
}

fn attach_log_pipes(
    child: &mut Child,
    label: &'static str,
    logger: AppLogger,
    stderr_tail: Option<Arc<Mutex<VecDeque<String>>>>,
) {
    if let Some(stdout) = child.stdout.take() {
        let log_out = logger.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stdout).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                if !line.trim().is_empty() {
                    log_out.info(&format!("[{label} STDOUT] {line}"));
                }
            }
        });
    }
    if let Some(stderr) = child.stderr.take() {
        let log_err = logger;
        tokio::spawn(async move {
            let mut lines = BufReader::new(stderr).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                if let Some(tail) = &stderr_tail {
                    if let Ok(mut buf) = tail.lock() {
                        buf.push_back(trimmed.to_string());
                        while buf.len() > 20 {
                            buf.pop_front();
                        }
                    }
                }
                log_err.error(&format!("[{label} STDERR] {trimmed}"));
            }
        });
    }
}

fn tail_snapshot(buf: &Arc<Mutex<VecDeque<String>>>) -> String {
    let Ok(guard) = buf.lock() else {
        return String::new();
    };
    let len = guard.len();
    let skip = len.saturating_sub(6);
    guard.iter().skip(skip).cloned().collect::<Vec<_>>().join("\n")
}

fn matches_owned(health: &Option<Value>, runtime_id: &str, expected_pid: Option<u32>) -> bool {
    let Some(data) = health else {
        return false;
    };
    let rid_ok = data.get("runtime_id").and_then(Value::as_str) == Some(runtime_id);
    let pid_ok = expected_pid
        .map(|pid| data.get("pid").and_then(Value::as_u64) == Some(u64::from(pid)))
        .unwrap_or(false);
    rid_ok && pid_ok
}

async fn fetch_json(
    client: &Client<HttpConnector, Empty<Bytes>>,
    url: &str,
    timeout: Duration,
) -> Option<Value> {
    let req = Request::builder()
        .uri(url)
        .body(Empty::<Bytes>::new())
        .ok()?;
    let resp = tokio::time::timeout(timeout, client.request(req))
        .await
        .ok()?
        .ok()?;
    if resp.status() != hyper::StatusCode::OK {
        return None;
    }
    let collected = tokio::time::timeout(timeout, resp.into_body().collect())
        .await
        .ok()?
        .ok()?;
    serde_json::from_slice::<Value>(&collected.to_bytes()).ok()
}

fn is_port_free(port: u16, reserved: &HashSet<u16>) -> bool {
    if reserved.contains(&port) {
        return false;
    }
    let loopback_addr: SocketAddr = ([127, 0, 0, 1], port).into();
    if StdTcpStream::connect_timeout(&loopback_addr, Duration::from_millis(120)).is_ok() {
        return false;
    }
    if StdTcpListener::bind(("127.0.0.1", port)).is_err() {
        return false;
    }
    StdTcpListener::bind(("0.0.0.0", port)).is_ok()
}

pub fn find_available_port(preferred: u16, reserved: &mut HashSet<u16>) -> Result<u16, String> {
    for offset in 0..=50u16 {
        let candidate = preferred.saturating_add(offset);
        if candidate > 0 && is_port_free(candidate, reserved) {
            reserved.insert(candidate);
            return Ok(candidate);
        }
    }
    let ephemeral = StdTcpListener::bind(("127.0.0.1", 0))
        .map_err(|e| format!("Failed allocating ephemeral port: {e}"))?;
    let port = ephemeral
        .local_addr()
        .map_err(|e| format!("Failed reading ephemeral port: {e}"))?
        .port();
    reserved.insert(port);
    Ok(port)
}

pub fn allocate_ports(env_map: &HashMap<String, String>) -> Result<RuntimePorts, String> {
    let mut reserved = HashSet::new();
    let pref_api = env_map
        .get("PORT")
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(8080);
    let pref_ml = env_map
        .get("ML_PORT")
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(8001);
    let pref_ui = env_map
        .get("FRONTEND_PORT")
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(8083);

    Ok(RuntimePorts {
        api_port: find_available_port(pref_api, &mut reserved)?,
        ml_port: find_available_port(pref_ml, &mut reserved)?,
        frontend_port: find_available_port(pref_ui, &mut reserved)?,
    })
}

pub fn resolve_bundle_layout(
    resource_dir: Option<&Path>,
    env_map: &HashMap<String, String>,
) -> Result<BundleLayout, String> {
    let current_exe =
        std::env::current_exe().map_err(|e| format!("Could not resolve current_exe: {e}"))?;
    let exe_dir = current_exe
        .parent()
        .ok_or_else(|| "Executable has no parent directory".to_string())?;

    // Packaged macOS .app layout:
    //   Contents/MacOS/Cardio Vision AI
    //   Contents/MacOS/cardiovision-server
    //   Contents/MacOS/cardio-node
    //   Contents/Resources/frontend-build/
    //   Contents/Resources/artifacts/api-server/dist/index.mjs
    //   Contents/Resources/artifacts/ml-service-rs/models/exported_manifest.json
    let packaged_ml_bin = exe_dir.join("cardiovision-server");
    let packaged_node_bin = exe_dir.join("cardio-node");
    if let Some(res_dir) = resource_dir {
        let packaged_models = res_dir
            .join("artifacts")
            .join("ml-service-rs")
            .join("models");
        let packaged_api_dir = res_dir.join("artifacts").join("api-server");
        let packaged_frontend = res_dir.join("frontend-build");
        if packaged_ml_bin.is_file() && packaged_models.join("exported_manifest.json").is_file() {
            let node_bin = if packaged_node_bin.is_file() {
                packaged_node_bin
            } else {
                resolve_dev_node_bin(env_map)?
            };
            return Ok(BundleLayout {
                is_packaged: true,
                frontend_dir: packaged_frontend,
                api_server_dir: packaged_api_dir,
                node_bin,
                ml_bin: packaged_ml_bin,
                ml_cwd: res_dir.join("artifacts").join("ml-service-rs"),
                models_dir: packaged_models,
            });
        }
    }

    // Development / workspace layout fallback: resolve repo root from CARGO_MANIFEST_DIR or cwd.
    let dev_root = locate_dev_project_root()?;
    let ml_cwd = dev_root.join("artifacts").join("ml-service-rs");
    let ml_bin = env_map
        .get("CARDIO_ML_RUST_BIN")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            ml_cwd
                .join("target")
                .join("release")
                .join("cardiovision-server")
        });
    let models_dir = env_map
        .get("CARDIO_ML_MODELS_DIR")
        .filter(|v| !v.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| ml_cwd.join("models"));
    let api_server_dir = dev_root.join("artifacts").join("api-server");
    let frontend_dir = dev_root
        .join("artifacts")
        .join("cardio-vision")
        .join("frontend-build");
    let node_bin = resolve_dev_node_bin(env_map)?;

    Ok(BundleLayout {
        is_packaged: false,
        frontend_dir,
        api_server_dir,
        node_bin,
        ml_bin,
        ml_cwd,
        models_dir,
    })
}

pub fn locate_dev_project_root() -> Result<PathBuf, String> {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    if let Some(root) = manifest_dir
        .parent()
        .and_then(Path::parent)
        .and_then(Path::parent)
    {
        if root.join("artifacts").join("ml-service-rs").is_dir() {
            return Ok(root.to_path_buf());
        }
    }
    let cwd = std::env::current_dir().map_err(|e| format!("Failed reading cwd: {e}"))?;
    for ancestor in cwd.ancestors() {
        if ancestor.join("artifacts").join("ml-service-rs").is_dir() {
            return Ok(ancestor.to_path_buf());
        }
    }
    Err("Could not locate CardioVisionAI workspace root.".into())
}

fn resolve_dev_node_bin(env_map: &HashMap<String, String>) -> Result<PathBuf, String> {
    if let Some(explicit) = env_map.get("CARDIO_NODE_BIN").filter(|v| !v.is_empty()) {
        let p = PathBuf::from(explicit);
        if p.is_file() {
            return Ok(p);
        }
    }
    if let Some(path_var) = env_map.get("PATH") {
        for dir in std::env::split_paths(path_var) {
            let candidate = dir.join("node");
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
    }
    for fallback in [
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
    ] {
        let p = PathBuf::from(fallback);
        if p.is_file() {
            return Ok(p);
        }
    }
    Err("Could not locate a Node.js executable for api-server.".into())
}
