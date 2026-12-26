//! Google OAuth 2.0 for installed (desktop) apps, per
//! https://developers.google.com/identity/protocols/oauth2/native-app
//!
//! 1. Bind a random port on 127.0.0.1 (loopback only, never the network).
//! 2. Open the system browser at Google's consent page with PKCE + state.
//! 3. Wait for Google's redirect carrying the authorization code.
//! 4. Exchange the code (with the PKCE verifier) for an access token.
//!
//! The listener accepts a single successful callback and then closes.

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use rand::{RngCore, rngs::OsRng};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::time::{Duration, Instant};
use tauri_plugin_opener::OpenerExt;

const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Serialize)]
pub struct TokenResult {
    pub access_token: String,
    pub expires_in: u64,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: Option<String>,
    expires_in: Option<u64>,
    error: Option<String>,
    error_description: Option<String>,
}

fn random_token(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    OsRng.fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

pub async fn sign_in(
    app: &tauri::AppHandle,
    client_id: &str,
    client_secret: &str,
    scope: &str,
) -> Result<TokenResult, String> {
    if client_id.is_empty() || client_secret.is_empty() {
        return Err("Google desktop client is not configured.".into());
    }

    let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| format!("Could not start sign-in: {e}"))?;
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}");

    let verifier = random_token(48);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    let state = random_token(24);

    let url = url::Url::parse_with_params(
        AUTH_URL,
        &[
            ("client_id", client_id),
            ("redirect_uri", redirect_uri.as_str()),
            ("response_type", "code"),
            ("scope", scope),
            ("code_challenge", challenge.as_str()),
            ("code_challenge_method", "S256"),
            ("state", state.as_str()),
            ("prompt", "select_account"),
        ],
    )
    .map_err(|e| e.to_string())?;

    app.opener()
        .open_url(url.as_str(), None::<&str>)
        .map_err(|e| format!("Could not open the browser: {e}"))?;

    let expected_state = state.clone();
    let code = tauri::async_runtime::spawn_blocking(move || wait_for_code(listener, &expected_state))
        .await
        .map_err(|e| e.to_string())??;

    let response: TokenResponse = reqwest::Client::new()
        .post(TOKEN_URL)
        .form(&[
            ("code", code.as_str()),
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("redirect_uri", redirect_uri.as_str()),
            ("grant_type", "authorization_code"),
            ("code_verifier", verifier.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Could not reach Google: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Unexpected response from Google: {e}"))?;

    match response.access_token {
        Some(access_token) => Ok(TokenResult {
            access_token,
            expires_in: response.expires_in.unwrap_or(3600),
        }),
        None => Err(response
            .error_description
            .or(response.error)
            .unwrap_or_else(|| "Google sign-in failed.".into())),
    }
}

/// Wait (up to five minutes) for the browser to hit the loopback port.
fn wait_for_code(listener: TcpListener, expected_state: &str) -> Result<String, String> {
    listener.set_nonblocking(true).map_err(|e| e.to_string())?;
    let deadline = Instant::now() + TIMEOUT;

    loop {
        if Instant::now() > deadline {
            return Err("Google sign-in timed out.".into());
        }

        let stream = match listener.accept() {
            Ok((stream, _)) => stream,
            Err(e) if e.kind() == ErrorKind::WouldBlock => {
                std::thread::sleep(Duration::from_millis(150));
                continue;
            }
            Err(e) => return Err(e.to_string()),
        };

        match handle_request(stream, expected_state) {
            Callback::Code(code) => return Ok(code),
            Callback::Error(message) => return Err(message),
            // e.g. /favicon.ico — keep waiting for the real callback.
            Callback::Ignored => continue,
        }
    }
}

enum Callback {
    Code(String),
    Error(String),
    Ignored,
}

fn handle_request(mut stream: TcpStream, expected_state: &str) -> Callback {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));

    let mut buf = [0u8; 8192];
    let mut len = 0;
    while len < buf.len() {
        match stream.read(&mut buf[len..]) {
            Ok(0) => break,
            Ok(n) => {
                len += n;
                if buf[..len].windows(4).any(|w| w == b"\r\n\r\n") {
                    break;
                }
            }
            Err(_) => break,
        }
    }

    let request = String::from_utf8_lossy(&buf[..len]);
    let target = request
        .lines()
        .next()
        .and_then(|line| line.strip_prefix("GET "))
        .and_then(|rest| rest.split(' ').next())
        .unwrap_or("");

    let Ok(url) = url::Url::parse(&format!("http://127.0.0.1{target}")) else {
        respond(&mut stream, 400, "Bad request.");
        return Callback::Ignored;
    };
    if url.path() != "/" {
        respond(&mut stream, 404, "Not found.");
        return Callback::Ignored;
    }

    let param = |name: &str| url.query_pairs().find(|(k, _)| k == name).map(|(_, v)| v.into_owned());

    if param("state").as_deref() != Some(expected_state) {
        respond(&mut stream, 400, "This sign-in link is not valid. Return to SecureVault and try again.");
        return Callback::Ignored;
    }

    if let Some(error) = param("error") {
        respond(&mut stream, 200, "Sign-in was cancelled. You can close this tab.");
        return Callback::Error(if error == "access_denied" {
            "Google sign-in was cancelled.".into()
        } else {
            format!("Google sign-in failed: {error}")
        });
    }

    match param("code") {
        Some(code) => {
            respond(&mut stream, 200, "Signed in to Google. You can close this tab and return to SecureVault.");
            Callback::Code(code)
        }
        None => {
            respond(&mut stream, 400, "Missing authorization code.");
            Callback::Ignored
        }
    }
}

fn respond(stream: &mut TcpStream, status: u16, message: &str) {
    let reason = match status {
        200 => "OK",
        404 => "Not Found",
        _ => "Bad Request",
    };
    let body = format!(
        "<!doctype html><meta charset=utf-8><title>SecureVault</title>\
         <body style=\"font-family:system-ui;display:grid;place-items:center;height:90vh\">\
         <p style=\"font-size:18px\">🔐 {message}</p></body>"
    );
    let response = format!(
        "HTTP/1.1 {status} {reason}\r\nContent-Type: text/html; charset=utf-8\r\n\
         Content-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}
