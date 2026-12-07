use cardiovision_ml_core::{Engine, serve};
use std::path::PathBuf;
use std::process::ExitCode;
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> ExitCode {
    match run().await {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("CardioVision ML: {error}");
            ExitCode::FAILURE
        }
    }
}

async fn run() -> Result<(), String> {
    let model_dir = std::env::var_os("CARDIO_ML_MODELS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("models"));
    let port: u16 = std::env::var("PORT")
        .unwrap_or_else(|_| "8001".into())
        .parse()
        .map_err(|error| format!("Invalid PORT: {error}"))?;

    // Never advertise a listener before every model file has passed verification.
    eprintln!("CardioVision ML: verifying and loading Core ML models");
    let engine = Engine::load(&model_dir)?;
    let address = (std::net::Ipv4Addr::LOCALHOST, port);
    let listener = TcpListener::bind(address)
        .await
        .map_err(|error| error.to_string())?;
    let runtime_id = std::env::var("CARDIO_RUNTIME_ID").ok();
    eprintln!("CardioVision ML: ready on 127.0.0.1:{port}");
    serve(listener, engine, runtime_id)
        .await
        .map_err(|error| error.to_string())
}
