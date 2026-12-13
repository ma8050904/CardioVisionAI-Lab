mod env;
mod process_manager;
mod proxy;

use env::{initialize_runtime_env, AppLogger};
use process_manager::{allocate_ports, locate_dev_project_root, resolve_bundle_layout, ProcessSupervisor, RuntimePorts};
use serde::Serialize;
use std::io::Write;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};
use uuid::Uuid;

#[derive(Clone, Serialize)]
struct DesktopRuntimeInfo {
    runtime: &'static str,
    runtime_id: String,
    packaged: bool,
    api_port: u16,
    ml_port: u16,
    frontend_port: u16,
    api_pid: Option<u32>,
    ml_pid: Option<u32>,
}

struct AppState {
    supervisor: Arc<ProcessSupervisor>,
    runtime_info: Mutex<Option<DesktopRuntimeInfo>>,
}

#[tauri::command]
fn print_report(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}

#[tauri::command]
fn copy_text(text: String) -> Result<(), String> {
    let mut child = Command::new("/usr/bin/pbcopy")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("Failed launching pbcopy: {e}"))?;
    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(text.as_bytes())
            .map_err(|e| format!("Failed writing clipboard bytes: {e}"))?;
    }
    let status = child
        .wait()
        .map_err(|e| format!("Failed waiting on pbcopy: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("pbcopy exited with {status}"))
    }
}

#[tauri::command]
fn get_runtime_info(state: tauri::State<'_, AppState>) -> Option<DesktopRuntimeInfo> {
    state.runtime_info.lock().ok().and_then(|g| g.clone())
}

fn show_boot_failure(app_handle: &tauri::AppHandle, detail: &str, headless_exit: bool) {
    if !headless_exit {
        app_handle
            .dialog()
            .message(detail)
            .title("Server Launch Failed")
            .kind(MessageDialogKind::Error)
            .blocking_show();
    }
}

fn open_main_window(
    app_handle: &tauri::AppHandle,
    ports: &RuntimePorts,
    dev_frontend_url: Option<&str>,
    is_packaged: bool,
) -> Result<(), String> {
    let url_str = dev_frontend_url
        .map(str::to_string)
        .unwrap_or_else(|| format!("http://127.0.0.1:{}", ports.frontend_port));
    let parsed_url = tauri::Url::parse(&url_str)
        .map_err(|e| format!("Invalid frontend URL {url_str}: {e}"))?;

    #[allow(unused_mut)]
    let mut builder =
        WebviewWindowBuilder::new(app_handle, "main", WebviewUrl::External(parsed_url))
            .title("Cardio Vision AI")
            .inner_size(1280.0, 850.0)
            .background_color(tauri::window::Color(19, 111, 154, 255))
            .disable_drag_drop_handler();

    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true);
    }

    let window = builder
        .build()
        .map_err(|e| format!("Failed creating WKWebView window: {e}"))?;

    if !is_packaged && std::env::var("CARDIO_OPEN_DEVTOOLS").ok().as_deref() == Some("1") {
        #[cfg(debug_assertions)]
        window.open_devtools();
    }
    let _ = window.set_focus();
    Ok(())
}

pub fn run() {
    let boot_started = Instant::now();
    let runtime_id = Uuid::new_v4().to_string();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .invoke_handler(tauri::generate_handler![
            print_report,
            copy_text,
            get_runtime_info
        ])
        .setup(move |app| {
            let resource_dir = app.path().resource_dir().ok();
            let raw_env: std::collections::HashMap<String, String> = std::env::vars().collect();
            let layout = resolve_bundle_layout(resource_dir.as_deref(), &raw_env)
                .map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            let dev_root = if layout.is_packaged {
                None
            } else {
                locate_dev_project_root().ok()
            };

            let (runtime_paths, env_map, logger) =
                initialize_runtime_env(layout.is_packaged, dev_root.as_deref())
                    .map_err(|e| Box::<dyn std::error::Error>::from(e))?;

            let ports = allocate_ports(&env_map)
                .map_err(|e| Box::<dyn std::error::Error>::from(e))?;
            let headless_exit = env_map
                .get("CARDIO_HEADLESS_EXIT_ON_FAIL")
                .map(|v| v == "1")
                .unwrap_or(false);
            let dev_frontend_url = if layout.is_packaged {
                None
            } else {
                env_map
                    .get("CARDIO_DEV_FRONTEND_URL")
                    .filter(|v| !v.is_empty())
                    .cloned()
            };

            logger.info(&format!(
                "[Boot] runtime=tauri-v2, runtimeId={runtime_id}, packaged={}, ports={{api:{}, ml:{}, ui:{}}}, userData={}",
                layout.is_packaged,
                ports.api_port,
                ports.ml_port,
                ports.frontend_port,
                runtime_paths.user_data_dir.display()
            ));

            let supervisor = Arc::new(ProcessSupervisor::new(logger.clone()));
            app.manage(AppState {
                supervisor: Arc::clone(&supervisor),
                runtime_info: Mutex::new(None),
            });

            // Register Unix SIGINT/SIGTERM cleanup hook so CLI/benchmark termination leaves zero zombies.
            let sig_supervisor = Arc::clone(&supervisor);
            let sig_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut sigterm =
                    tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()).ok();
                tokio::select! {
                    _ = tokio::signal::ctrl_c() => {},
                    _ = async {
                        if let Some(ref mut s) = sigterm {
                            let _ = s.recv().await;
                        } else {
                            std::future::pending::<()>().await;
                        }
                    } => {},
                }
                sig_supervisor.shutdown_all();
                sig_handle.exit(0);
            });

            let app_handle = app.handle().clone();
            let boot_logger: AppLogger = logger.clone();
            let boot_supervisor = Arc::clone(&supervisor);
            let boot_runtime_id = runtime_id.clone();

            tauri::async_runtime::spawn(async move {
                if dev_frontend_url.is_none() {
                    if let Err(err) = proxy::start_frontend_proxy(
                        ports.frontend_port,
                        ports.api_port,
                        layout.frontend_dir.clone(),
                        boot_logger.clone(),
                    )
                    .await
                    {
                        boot_logger.error(&format!("[Boot Failed] {err}"));
                        show_boot_failure(&app_handle, &err, headless_exit);
                        boot_supervisor.shutdown_all();
                        app_handle.exit(1);
                        return;
                    }
                }

                if let Err(err) = boot_supervisor.spawn_backends(
                    &layout,
                    &ports,
                    &boot_runtime_id,
                    &runtime_paths,
                    &env_map,
                ) {
                    boot_logger.error(&format!("[Boot Failed] {err}"));
                    show_boot_failure(&app_handle, &err, headless_exit);
                    boot_supervisor.shutdown_all();
                    app_handle.exit(1);
                    return;
                }

                match boot_supervisor
                    .wait_for_backends(&ports, &boot_runtime_id)
                    .await
                {
                    Ok(()) => {
                        let health_ms = boot_started.elapsed().as_millis();
                        if let Some(state) = app_handle.try_state::<AppState>() {
                            if let Ok(mut guard) = state.runtime_info.lock() {
                                *guard = Some(DesktopRuntimeInfo {
                                    runtime: "tauri-v2",
                                    runtime_id: boot_runtime_id.clone(),
                                    packaged: layout.is_packaged,
                                    api_port: ports.api_port,
                                    ml_port: ports.ml_port,
                                    frontend_port: ports.frontend_port,
                                    api_pid: boot_supervisor.api_pid(),
                                    ml_pid: boot_supervisor.ml_pid(),
                                });
                            }
                        }
                        boot_logger.info(&format!(
                            "[Boot Ready] health_ready_ms={health_ms}, api_pid={:?}, ml_pid={:?}",
                            boot_supervisor.api_pid(),
                            boot_supervisor.ml_pid()
                        ));

                        if let Err(err) = open_main_window(
                            &app_handle,
                            &ports,
                            dev_frontend_url.as_deref(),
                            layout.is_packaged,
                        ) {
                            boot_logger.error(&format!("[Window Creation Failed] {err}"));
                            show_boot_failure(&app_handle, &err, headless_exit);
                            boot_supervisor.shutdown_all();
                            app_handle.exit(1);
                            return;
                        }
                        let ui_ms = boot_started.elapsed().as_millis();
                        boot_logger.info(&format!("[UI Ready] window_created_ms={ui_ms}"));
                    }
                    Err(reason) => {
                        boot_logger.error(&format!("[Boot Failed] {reason}"));
                        show_boot_failure(&app_handle, &reason, headless_exit);
                        boot_supervisor.shutdown_all();
                        app_handle.exit(1);
                    }
                }
            });

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Cardio Vision AI Tauri application");

    app.run(|app_handle, event| match event {
        RunEvent::WindowEvent {
            event: WindowEvent::Destroyed,
            ..
        } => {
            if app_handle.webview_windows().is_empty() {
                if let Some(state) = app_handle.try_state::<AppState>() {
                    state.supervisor.shutdown_all();
                }
                app_handle.exit(0);
            }
        }
        RunEvent::ExitRequested { .. } | RunEvent::Exit => {
            if let Some(state) = app_handle.try_state::<AppState>() {
                state.supervisor.shutdown_all();
            }
        }
        _ => {}
    });
}
