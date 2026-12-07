use crate::base64;
use crate::cv;
use crate::engine::{Engine, InferenceError};
use axum::body::Body;
use axum::extract::rejection::JsonRejection;
use axum::extract::{DefaultBodyLimit, FromRequest, Request, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines};
use tokio::net::TcpListener;
use tokio::process::{Child, ChildStdin, ChildStdout, Command};
use tokio::sync::{Mutex as AsyncMutex, OwnedSemaphorePermit, Semaphore};

const MAX_IMAGE_BYTES: usize = 15 * 1024 * 1024;
const MAX_IMAGE_BASE64: usize = MAX_IMAGE_BYTES * 4 / 3;
const MAX_JSON_BYTES: usize = MAX_IMAGE_BASE64 + 64 * 1024;
const BODY_DEADLINE: Duration = Duration::from_secs(30);
const SIDECAR_FIRST_FRAME_TIMEOUT: Duration = Duration::from_secs(30);
const SIDECAR_TOTAL_TIMEOUT: Duration = Duration::from_secs(120);
const SIDECAR_WARM_IDLE_SECS: u64 = 90;

struct WarmSidecar {
    child: Child,
    pid: Option<u32>,
    stdin: ChildStdin,
    lines: Lines<BufReader<ChildStdout>>,
    is_chat: bool,
}

impl WarmSidecar {
    async fn terminate(mut self) {
        drop(self.stdin);
        if let Some(pid) = self.pid {
            kill_process_group(pid);
        }
        let _ = self.child.wait().await;
    }
}

#[derive(Clone)]
struct AppState {
    engine: Arc<Mutex<Engine>>,
    inference_slots: Arc<Semaphore>,
    prepare_slots: Arc<Semaphore>,
    sidecar_slots: Arc<Semaphore>,
    warm_sidecar: Arc<AsyncMutex<Option<WarmSidecar>>>,
    health: Arc<Value>,
}

#[derive(Deserialize)]
struct InferenceRequest {
    image_base64: String,
    lang: Option<String>,
    age: Option<f64>,
    sex: Option<String>,
    #[serde(rename = "is_from_phone")]
    _is_from_phone: Option<bool>,
}

#[derive(Deserialize)]
struct PrepareRequest {
    image_base64: String,
}

struct ApiError(StatusCode, String);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "detail": self.1 }))).into_response()
    }
}

impl From<JsonRejection> for ApiError {
    fn from(error: JsonRejection) -> Self {
        Self(error.status(), error.body_text())
    }
}

pub async fn serve(
    listener: TcpListener,
    engine: Engine,
    runtime_id: Option<String>,
) -> std::io::Result<()> {
    let manifest = engine.model_manifest();
    let model_status = manifest.as_object().map(|entries| {
        entries
            .iter()
            .map(|(name, model)| (name.clone(), model["status"].clone()))
            .collect::<serde_json::Map<_, _>>()
    });
    let state = AppState {
        health: Arc::new(json!({
            "status": "ok",
            "model_loaded": true,
            "model_loading": false,
            "device": "coreml",
            "llm_configured": false,
            "llm_key_count": 0,
            "pid": std::process::id(),
            "runtime_id": runtime_id,
            "model_status": model_status,
            "model_manifest": manifest,
        })),
        engine: Arc::new(Mutex::new(engine)),
        inference_slots: Arc::new(Semaphore::new(1)),
        prepare_slots: Arc::new(Semaphore::new(2)),
        sidecar_slots: Arc::new(Semaphore::new(1)),
        warm_sidecar: Arc::new(AsyncMutex::new(None)),
    };
    let shutdown_sidecar = Arc::clone(&state.warm_sidecar);
    let router = Router::new()
        .route("/inference", post(inference))
        .route("/prepare-retinascope", post(prepare))
        .route("/report-stream", post(report_stream))
        .route("/health", get(health))
        .layer(DefaultBodyLimit::max(MAX_JSON_BYTES))
        .with_state(state);
    let mut terminate = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
    axum::serve(listener, router)
        .with_graceful_shutdown(async move {
            tokio::select! {
                _ = tokio::signal::ctrl_c() => {},
                _ = terminate.recv() => {},
            }
            if let Some(worker) = shutdown_sidecar.lock().await.take() {
                worker.terminate().await;
            }
        })
        .await
}

async fn health(State(state): State<AppState>) -> Json<Value> {
    Json((*state.health).clone())
}

async fn inference(
    State(state): State<AppState>,
    request: Request,
) -> Result<Json<Value>, ApiError> {
    let permit = take_slot(&state.inference_slots).await?;
    let request: InferenceRequest = read_json(request, &state).await?;
    if request.image_base64.len() > MAX_IMAGE_BASE64 {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            "Image too large. Max allowed: 15MB".into(),
        ));
    }

    let response = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let invalid = |error: &str| {
            let label = if request.lang.as_deref() == Some("en") {
                "Invalid image"
            } else {
                "الصورة غير صالحة"
            };
            ApiError(StatusCode::BAD_REQUEST, format!("{label}: {error}"))
        };
        let bytes =
            base64::decode(&request.image_base64).ok_or_else(|| invalid("invalid base64"))?;
        let engine = state.engine.lock().map_err(|_| model_unavailable())?;
        match engine.infer(&bytes, request.age, request.sex.as_deref()) {
            Ok(inference) => Ok(inference.response),
            Err(InferenceError::InvalidImage(error)) => Err(invalid(&error)),
            Err(InferenceError::QualityRejected(error)) => {
                Err(ApiError(StatusCode::UNPROCESSABLE_ENTITY, error))
            }
            Err(InferenceError::Model(error)) => {
                tracing::error!(%error, "Core ML inference failed");
                Err(model_unavailable())
            }
        }
    })
    .await
    .map_err(|_| worker_error())??;
    Ok(Json(response))
}

async fn prepare(State(state): State<AppState>, request: Request) -> Result<Json<Value>, ApiError> {
    let permit = take_slot(&state.prepare_slots).await?;
    let request: PrepareRequest = read_json(request, &state).await?;
    let response = tokio::task::spawn_blocking(move || -> Result<Value, ApiError> {
        let _permit = permit;
        let bytes = base64::decode(&request.image_base64)
            .ok_or_else(|| ApiError(StatusCode::BAD_REQUEST, "invalid-original".into()))?;
        let prepared = cv::prepare_original(&bytes)
            .map_err(|reason| ApiError(StatusCode::UNPROCESSABLE_ENTITY, reason.into()))?;
        Ok(json!({
            "image_base64": base64::encode(&prepared.jpeg),
            "image_mime": "image/jpeg",
            "roi_box": prepared.roi_box,
            "quality": prepared.quality,
        }))
    })
    .await
    .map_err(|_| worker_error())??;
    Ok(Json(response))
}

async fn take_slot(slots: &Arc<Semaphore>) -> Result<OwnedSemaphorePermit, ApiError> {
    Arc::clone(slots)
        .acquire_owned()
        .await
        .map_err(|_| model_unavailable())
}

async fn read_json<T: serde::de::DeserializeOwned>(
    request: Request,
    state: &AppState,
) -> Result<T, ApiError> {
    let Json(data) = tokio::time::timeout(BODY_DEADLINE, Json::<T>::from_request(request, state))
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::REQUEST_TIMEOUT,
                "Image upload timed out.".into(),
            )
        })??;
    Ok(data)
}

fn model_unavailable() -> ApiError {
    ApiError(
        StatusCode::SERVICE_UNAVAILABLE,
        "Core research models are unavailable or still loading.".into(),
    )
}

fn worker_error() -> ApiError {
    ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "Image processing failed.".into(),
    )
}

fn kill_process_group(pid: u32) {
    let pgid = -(pid as libc::pid_t);
    unsafe {
        libc::kill(pgid, libc::SIGTERM);
    }
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(500));
        unsafe {
            libc::kill(pgid, libc::SIGKILL);
        }
    });
}

fn spawn_sidecar_command(is_chat_mode: bool, warm_idle_secs: Option<u64>) -> Result<Command, ApiError> {
    let python_bin = std::env::var("CARDIO_SIDECAR_PYTHON").unwrap_or_else(|_| {
        "isef-medgemma-staging/.mlx-runtime/venv/bin/python".into()
    });
    let script_path = std::env::var("CARDIO_SIDECAR_SCRIPT").unwrap_or_else(|_| {
        "isef-medgemma-staging/sidecar/medgemma_sidecar.py".into()
    });
    let model_path = std::env::var("CARDIO_MEDGEMMA_MODEL_DIR").unwrap_or_else(|_| {
        "isef-medgemma-staging/.mlx-runtime/models/medgemma2-e4b-text-q4".into()
    });
    let adapter_path = std::env::var("CARDIO_MEDGEMMA_ADAPTER_DIR").ok();

    if !Path::new(&python_bin).exists() {
        return Err(ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            format!("MedGemma Python runtime not found at {python_bin}"),
        ));
    }
    if !Path::new(&script_path).is_file() {
        return Err(ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            format!("MedGemma sidecar script not found at {script_path}"),
        ));
    }

    let mut cmd = Command::new(&python_bin);
    cmd.arg("-B")
        .arg(&script_path)
        .arg("--model-path")
        .arg(&model_path);
    if !is_chat_mode {
        if let Some(adapter) = adapter_path.filter(|s| !s.trim().is_empty()) {
            if Path::new(&adapter).join("adapters.safetensors").is_file() {
                cmd.arg("--adapter-path").arg(adapter);
            }
        }
    }
    if let Some(secs) = warm_idle_secs {
        cmd.arg("--warm-idle-secs").arg(secs.to_string());
    }

    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    unsafe {
        cmd.pre_exec(|| {
            if libc::setpgid(0, 0) != 0 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        });
    }
    Ok(cmd)
}

async fn run_warm_chat_request(
    state: &AppState,
    payload: &Value,
) -> Result<String, ApiError> {
    let mut guard = state.warm_sidecar.lock().await;

    // Drop stale or exited warm worker before reusing.
    if let Some(worker) = guard.as_mut() {
        if !worker.is_chat || worker.child.try_wait().ok().flatten().is_some() {
            if let Some(old) = guard.take() {
                old.terminate().await;
            }
        }
    }

    // Spawn warm worker if not active.
    if guard.is_none() {
        let mut cmd = spawn_sidecar_command(true, Some(SIDECAR_WARM_IDLE_SECS))?;
        let mut child = cmd.spawn().map_err(|e| {
            ApiError(
                StatusCode::SERVICE_UNAVAILABLE,
                format!("Failed to start MedGemma warm worker: {e}"),
            )
        })?;
        let pid = child.id();
        let stdin = child.stdin.take().ok_or_else(worker_error)?;
        let stdout = child.stdout.take().ok_or_else(worker_error)?;
        let mut lines = BufReader::new(stdout).lines();

        // Wait for {"type":"ready", ...} after model load.
        let ready_deadline = tokio::time::Instant::now() + SIDECAR_FIRST_FRAME_TIMEOUT;
        loop {
            let rem = ready_deadline.saturating_duration_since(tokio::time::Instant::now());
            if rem.is_zero() {
                drop(stdin);
                if let Some(p) = pid {
                    kill_process_group(p);
                }
                let _ = child.wait().await;
                return Err(ApiError(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "MedGemma warm worker timed out during model loading.".into(),
                ));
            }
            match tokio::time::timeout(rem, lines.next_line()).await {
                Ok(Ok(Some(line))) => {
                    if let Ok(frame) = serde_json::from_str::<Value>(&line) {
                        match frame.get("type").and_then(|t| t.as_str()) {
                            Some("ready") => break,
                            Some("error") => {
                                let detail = frame
                                    .get("detail")
                                    .or_else(|| frame.get("code"))
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("MedGemma worker initialization error");
                                drop(stdin);
                                if let Some(p) = pid {
                                    kill_process_group(p);
                                }
                                let _ = child.wait().await;
                                return Err(ApiError(StatusCode::SERVICE_UNAVAILABLE, detail.into()));
                            }
                            _ => {}
                        }
                    }
                }
                _ => {
                    drop(stdin);
                    if let Some(p) = pid {
                        kill_process_group(p);
                    }
                    let _ = child.wait().await;
                    return Err(ApiError(
                        StatusCode::SERVICE_UNAVAILABLE,
                        "MedGemma warm worker exited before becoming ready.".into(),
                    ));
                }
            }
        }

        *guard = Some(WarmSidecar {
            child,
            pid,
            stdin,
            lines,
            is_chat: true,
        });
    }

    let worker = guard.as_mut().expect("warm worker initialized");
    let mut line_bytes = serde_json::to_vec(payload)
        .map_err(|e| ApiError(StatusCode::BAD_REQUEST, e.to_string()))?;
    line_bytes.push(b'\n');

    if worker.stdin.write_all(&line_bytes).await.is_err() || worker.stdin.flush().await.is_err() {
        if let Some(dead) = guard.take() {
            dead.terminate().await;
        }
        return Err(ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "MedGemma warm worker pipe closed unexpectedly.".into(),
        ));
    }

    let deadline = tokio::time::Instant::now() + SIDECAR_TOTAL_TIMEOUT;
    let mut ndjson = String::new();
    loop {
        let rem = deadline.saturating_duration_since(tokio::time::Instant::now());
        if rem.is_zero() {
            if let Some(hung) = guard.take() {
                hung.terminate().await;
            }
            ndjson.push_str("{\"type\":\"error\",\"code\":\"timeout\"}\n");
            break;
        }
        match tokio::time::timeout(rem, worker.lines.next_line()).await {
            Ok(Ok(Some(line))) => {
                ndjson.push_str(&line);
                ndjson.push('\n');
                if let Ok(frame) = serde_json::from_str::<Value>(&line) {
                    if matches!(
                        frame.get("type").and_then(|t| t.as_str()),
                        Some("final") | Some("error")
                    ) {
                        break;
                    }
                }
            }
            _ => {
                if let Some(dead) = guard.take() {
                    dead.terminate().await;
                }
                ndjson.push_str("{\"type\":\"error\",\"code\":\"stream_timeout\"}\n");
                break;
            }
        }
    }
    Ok(ndjson)
}

async fn report_stream(
    State(state): State<AppState>,
    Json(payload): Json<Value>,
) -> Result<Response, ApiError> {
    let _permit = take_slot(&state.sidecar_slots).await?;
    let is_chat_mode = payload.get("mode").and_then(|m| m.as_str()) == Some("chat");

    let ndjson = if is_chat_mode {
        run_warm_chat_request(&state, &payload).await?
    } else {
        // Terminate any warm chat worker first so only ONE MedGemma instance ever occupies UMA.
        if let Some(warm) = state.warm_sidecar.lock().await.take() {
            warm.terminate().await;
        }

        let mut cmd = spawn_sidecar_command(false, None)?;
        let mut child = cmd.spawn().map_err(|e| {
            ApiError(
                StatusCode::SERVICE_UNAVAILABLE,
                format!("Failed to spawn MedGemma sidecar: {e}"),
            )
        })?;
        let child_pid = child.id();

        if let Some(mut stdin) = child.stdin.take() {
            let mut line = serde_json::to_vec(&payload)
                .map_err(|e| ApiError(StatusCode::BAD_REQUEST, e.to_string()))?;
            line.push(b'\n');
            stdin.write_all(&line).await.map_err(|_| worker_error())?;
            let _ = stdin.shutdown().await;
        }

        let stdout = child.stdout.take().ok_or_else(worker_error)?;
        let mut lines = BufReader::new(stdout).lines();
        let deadline = tokio::time::Instant::now() + SIDECAR_TOTAL_TIMEOUT;
        let mut saw_first = false;
        let mut out = String::new();

        loop {
            let next_timeout = if !saw_first {
                SIDECAR_FIRST_FRAME_TIMEOUT
            } else {
                deadline.saturating_duration_since(tokio::time::Instant::now())
            };
            if next_timeout.is_zero() {
                if let Some(pid) = child_pid {
                    kill_process_group(pid);
                }
                out.push_str("{\"type\":\"error\",\"code\":\"timeout\"}\n");
                break;
            }

            match tokio::time::timeout(next_timeout, lines.next_line()).await {
                Ok(Ok(Some(line))) => {
                    saw_first = true;
                    out.push_str(&line);
                    out.push('\n');
                }
                Ok(Ok(None)) => break,
                Ok(Err(_)) | Err(_) => {
                    if let Some(pid) = child_pid {
                        kill_process_group(pid);
                    }
                    out.push_str("{\"type\":\"error\",\"code\":\"stream_timeout\"}\n");
                    break;
                }
            }
        }
        let _ = child.wait().await;
        out
    };

    Response::builder()
        .status(StatusCode::OK)
        .header("Content-Type", "application/x-ndjson; charset=utf-8")
        .header("Cache-Control", "no-cache, no-transform")
        .body(Body::from(ndjson))
        .map_err(|_| worker_error())
}
