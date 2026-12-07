use crate::env::AppLogger;
use bytes::Bytes;
use http_body_util::{combinators::BoxBody, BodyExt, Empty, Full};
use hyper::body::Incoming;
use hyper::header::{self, HeaderValue};
use hyper::server::conn::http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode, Uri};
use hyper_util::client::legacy::connect::HttpConnector;
use hyper_util::client::legacy::Client;
use hyper_util::rt::{TokioExecutor, TokioIo};
use std::convert::Infallible;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;
use tokio::fs::File;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::net::{TcpListener, TcpStream};

type RespBody = BoxBody<Bytes, hyper::Error>;

#[derive(Clone)]
struct ProxyState {
    public_dir: PathBuf,
    api_port: u16,
    client: Client<HttpConnector, Incoming>,
    logger: AppLogger,
}

fn full_body(data: impl Into<Bytes>) -> RespBody {
    Full::new(data.into())
        .map_err(|never| match never {})
        .boxed()
}

fn empty_body() -> RespBody {
    Empty::<Bytes>::new()
        .map_err(|never| match never {})
        .boxed()
}

fn plain_response(status: StatusCode, text: &'static str) -> Response<RespBody> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(full_body(Bytes::from_static(text.as_bytes())))
        .unwrap()
}

fn mime_type_for_path(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") => "text/html; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("js") | Some("mjs") => "text/javascript; charset=utf-8",
        Some("json") => "application/json; charset=utf-8",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("gif") => "image/gif",
        Some("svg") => "image/svg+xml",
        Some("mp4") => "video/mp4",
        Some("wav") => "audio/wav",
        Some("mp3") => "audio/mpeg",
        Some("fbx") => "application/octet-stream",
        Some("glb") => "model/gltf-binary",
        Some("gltf") => "model/gltf+json",
        Some("woff") => "font/woff",
        Some("woff2") => "font/woff2",
        Some("ttf") => "font/ttf",
        Some("wasm") => "application/wasm",
        Some("ico") => "image/x-icon",
        _ => "application/octet-stream",
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn safe_join(root: &Path, req_path: &str) -> Option<PathBuf> {
    let decoded = percent_decode(req_path);
    let trimmed = decoded.trim_start_matches('/');
    let rel = if trimmed.is_empty() {
        "index.html"
    } else {
        trimmed
    };
    let mut joined = root.to_path_buf();
    for comp in Path::new(rel).components() {
        match comp {
            Component::Normal(seg) => joined.push(seg),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    if joined.starts_with(root) {
        Some(joined)
    } else {
        None
    }
}

fn parse_byte_range(header_val: &str, total_len: u64) -> Option<(u64, u64)> {
    let spec = header_val.strip_prefix("bytes=")?;
    let first = spec.split(',').next()?.trim();
    let (start_str, end_str) = first.split_once('-')?;
    if total_len == 0 {
        return None;
    }
    if start_str.is_empty() {
        let suffix: u64 = end_str.parse().ok()?;
        if suffix == 0 {
            return None;
        }
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }
    let start: u64 = start_str.parse().ok()?;
    if start >= total_len {
        return None;
    }
    let end = if end_str.is_empty() {
        total_len - 1
    } else {
        end_str.parse::<u64>().ok()?.min(total_len - 1)
    };
    if start <= end {
        Some((start, end))
    } else {
        None
    }
}

async fn serve_static(state: &ProxyState, req: Request<Incoming>) -> Response<RespBody> {
    let method = req.method().clone();
    if method != Method::GET && method != Method::HEAD {
        return plain_response(StatusCode::METHOD_NOT_ALLOWED, "Method Not Allowed");
    }

    let raw_path = req.uri().path();
    let Some(mut file_path) = safe_join(&state.public_dir, raw_path) else {
        return plain_response(StatusCode::FORBIDDEN, "Forbidden");
    };

    let meta = tokio::fs::metadata(&file_path).await;
    if !matches!(meta, Ok(ref m) if m.is_file()) {
        file_path = state.public_dir.join("index.html");
    }

    let Ok(mut file) = File::open(&file_path).await else {
        return plain_response(StatusCode::NOT_FOUND, "Not Found");
    };
    let Ok(metadata) = file.metadata().await else {
        return plain_response(StatusCode::INTERNAL_SERVER_ERROR, "Server Error");
    };
    let total_len = metadata.len();
    let content_type = mime_type_for_path(&file_path);

    if let Some(range_hdr) = req
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
    {
        if let Some((start, end)) = parse_byte_range(range_hdr, total_len) {
            let chunk_len = end - start + 1;
            if file.seek(std::io::SeekFrom::Start(start)).await.is_ok() {
                let mut buf = vec![0u8; chunk_len as usize];
                if file.read_exact(&mut buf).await.is_ok() {
                    let content_range = format!("bytes {start}-{end}/{total_len}");
                    let builder = Response::builder()
                        .status(StatusCode::PARTIAL_CONTENT)
                        .header(header::CONTENT_TYPE, content_type)
                        .header(header::ACCEPT_RANGES, "bytes")
                        .header(header::CONTENT_RANGE, content_range)
                        .header(header::CONTENT_LENGTH, chunk_len.to_string());
                    if method == Method::HEAD {
                        return builder.body(empty_body()).unwrap();
                    }
                    return builder.body(full_body(buf)).unwrap();
                }
            }
        }
        return Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header(header::CONTENT_RANGE, format!("bytes */{total_len}"))
            .body(empty_body())
            .unwrap();
    }

    let builder = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, total_len.to_string())
        .header(header::CACHE_CONTROL, "no-cache");

    if method == Method::HEAD {
        return builder.body(empty_body()).unwrap();
    }

    let mut buf = Vec::with_capacity(total_len as usize);
    if file.read_to_end(&mut buf).await.is_err() {
        return plain_response(StatusCode::INTERNAL_SERVER_ERROR, "Server Error");
    }
    builder.body(full_body(buf)).unwrap()
}

fn is_websocket_upgrade(req: &Request<Incoming>) -> bool {
    req.headers()
        .get(header::UPGRADE)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.eq_ignore_ascii_case("websocket"))
        .unwrap_or(false)
}

async fn proxy_websocket(state: &ProxyState, mut req: Request<Incoming>) -> Response<RespBody> {
    let path_and_query = req
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str())
        .unwrap_or("/api");
    state.logger.info(&format!(
        "[Proxy WS] Routing WS upgrade {path_and_query} to Express ({})",
        state.api_port
    ));

    let stream = match TcpStream::connect(("127.0.0.1", state.api_port)).await {
        Ok(s) => s,
        Err(err) => {
            state
                .logger
                .error(&format!("[Proxy WS Error] connect failed: {err}"));
            return plain_response(StatusCode::BAD_GATEWAY, "Bad Gateway");
        }
    };

    let (mut sender, conn) =
        match hyper::client::conn::http1::handshake(TokioIo::new(stream)).await {
            Ok(pair) => pair,
            Err(err) => {
                state
                    .logger
                    .error(&format!("[Proxy WS Error] handshake failed: {err}"));
                return plain_response(StatusCode::BAD_GATEWAY, "Bad Gateway");
            }
        };

    let ws_logger = state.logger.clone();
    tokio::spawn(async move {
        if let Err(err) = conn.with_upgrades().await {
            ws_logger.error(&format!("[Proxy WS] upstream connection ended: {err}"));
        }
    });

    let mut upstream_builder = Request::builder()
        .method(req.method().clone())
        .uri(path_and_query);
    if let Some(host) = req.headers().get(header::HOST).cloned() {
        upstream_builder = upstream_builder.header("x-forwarded-host", host);
    }
    for (name, value) in req.headers() {
        if name == header::COOKIE {
            continue;
        }
        upstream_builder = upstream_builder.header(name, value);
    }

    let upstream_req = match upstream_builder.body(Empty::<Bytes>::new()) {
        Ok(r) => r,
        Err(_) => return plain_response(StatusCode::BAD_REQUEST, "Bad Request"),
    };

    let mut upstream_res = match sender.send_request(upstream_req).await {
        Ok(r) => r,
        Err(err) => {
            state
                .logger
                .error(&format!("[Proxy WS Error] send_request failed: {err}"));
            return plain_response(StatusCode::BAD_GATEWAY, "Bad Gateway");
        }
    };

    let status = upstream_res.status();
    let mut client_builder = Response::builder().status(status);
    for (name, value) in upstream_res.headers() {
        client_builder = client_builder.header(name, value);
    }

    if status == StatusCode::SWITCHING_PROTOCOLS {
        let client_upgrade = hyper::upgrade::on(&mut req);
        let server_upgrade = hyper::upgrade::on(&mut upstream_res);
        tokio::spawn(async move {
            if let Ok((client_io, server_io)) = tokio::try_join!(client_upgrade, server_upgrade) {
                let mut client_io = TokioIo::new(client_io);
                let mut server_io = TokioIo::new(server_io);
                let _ = tokio::io::copy_bidirectional(&mut client_io, &mut server_io).await;
            }
        });
        client_builder.body(empty_body()).unwrap()
    } else {
        client_builder.body(upstream_res.into_body().boxed()).unwrap()
    }
}

async fn proxy_http(state: &ProxyState, mut req: Request<Incoming>) -> Response<RespBody> {
    let path_and_query = req
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str())
        .unwrap_or("/api");
    let target_uri_str = format!("http://127.0.0.1:{}{}", state.api_port, path_and_query);
    let Ok(target_uri) = target_uri_str.parse::<Uri>() else {
        return plain_response(StatusCode::BAD_REQUEST, "Invalid URI");
    };

    if let Some(orig_host) = req.headers().get(header::HOST).cloned() {
        req.headers_mut().insert("x-forwarded-host", orig_host);
    }
    req.headers_mut().remove(header::COOKIE);
    req.headers_mut().insert(
        header::HOST,
        HeaderValue::from_str(&format!("127.0.0.1:{}", state.api_port)).unwrap(),
    );
    *req.uri_mut() = target_uri;

    match state.client.request(req).await {
        Ok(upstream_res) => {
            let (parts, body) = upstream_res.into_parts();
            Response::from_parts(parts, body.boxed())
        }
        Err(err) => {
            state.logger.error(&format!(
                "[Proxy HTTP Error] Failed to connect to Express: {err}"
            ));
            plain_response(StatusCode::BAD_GATEWAY, "Bad Gateway")
        }
    }
}

async fn handle_request(
    state: Arc<ProxyState>,
    req: Request<Incoming>,
) -> Result<Response<RespBody>, Infallible> {
    let path = req.uri().path();
    let res = if path.starts_with("/api") {
        if is_websocket_upgrade(&req) {
            proxy_websocket(&state, req).await
        } else {
            proxy_http(&state, req).await
        }
    } else {
        serve_static(&state, req).await
    };
    Ok(res)
}

pub async fn start_frontend_proxy(
    frontend_port: u16,
    api_port: u16,
    public_dir: PathBuf,
    logger: AppLogger,
) -> Result<tokio::task::JoinHandle<()>, String> {
    let listener = TcpListener::bind(("127.0.0.1", frontend_port))
        .await
        .map_err(|e| format!("Failed binding frontend server on 127.0.0.1:{frontend_port}: {e}"))?;

    let mut connector = HttpConnector::new();
    connector.set_nodelay(true);
    let client: Client<HttpConnector, Incoming> =
        Client::builder(TokioExecutor::new()).build(connector);

    let state = Arc::new(ProxyState {
        public_dir,
        api_port,
        client,
        logger: logger.clone(),
    });

    logger.info(&format!(
        "Local frontend server running at http://127.0.0.1:{frontend_port}"
    ));

    let handle = tokio::spawn(async move {
        loop {
            let Ok((stream, _peer)) = listener.accept().await else {
                break;
            };
            let _ = stream.set_nodelay(true);
            let io = TokioIo::new(stream);
            let state_clone = Arc::clone(&state);
            tokio::spawn(async move {
                let svc = service_fn(move |req| handle_request(Arc::clone(&state_clone), req));
                let _ = http1::Builder::new()
                    .serve_connection(io, svc)
                    .with_upgrades()
                    .await;
            });
        }
    });

    Ok(handle)
}
