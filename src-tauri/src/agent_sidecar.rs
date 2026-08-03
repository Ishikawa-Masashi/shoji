//! Supervises the agent sidecar.
//!
//! The Cline SDK that backs the agent needs a Node/Bun runtime, so it can run
//! neither in the webview nor here in the Rust process. It lives in a child
//! process that the renderer reaches over a local WebSocket; this module owns
//! that child's lifetime and hands the renderer the port and token it needs.

use serde::Serialize;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Matches `READY_PREFIX` in `sidecar/protocol.ts`.
const READY_PREFIX: &str = "TERMUL_SIDECAR_READY ";

/// Matches `CREDENTIALS_PREFIX` in `sidecar/protocol.ts`.
const CREDENTIALS_PREFIX: &str = "TERMUL_SIDECAR_CREDENTIALS ";

/// The sidecar binds an ephemeral port and prints it; if it has not done so by
/// now something is wrong and we surface the failure instead of hanging.
const READY_TIMEOUT: Duration = Duration::from_secs(30);

/// What the renderer needs to open its WebSocket.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentSidecarInfo {
    pub port: u16,
    /// Shared secret. A local socket is reachable by anything running as this
    /// user, so the token, not the origin header, is what authenticates.
    pub token: String,
}

#[derive(Default)]
pub struct AgentSidecar {
    state: Mutex<Option<RunningSidecar>>,
}

struct RunningSidecar {
    info: AgentSidecarInfo,
    child: Child,
    /// Kept open both as the orphan guard and as the channel credentials take,
    /// so the API key never passes through the webview.
    stdin: Option<ChildStdin>,
}

impl AgentSidecar {
    /// Port and token of the running sidecar, or `None` before it is ready.
    pub fn info(&self) -> Option<AgentSidecarInfo> {
        self.state
            .lock()
            .ok()
            .and_then(|state| state.as_ref().map(|running| running.info.clone()))
    }

    /// Spawn the sidecar and block until it reports its port.
    pub fn start(&self, workspace_root: PathBuf) -> Result<AgentSidecarInfo, String> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| "agent sidecar state is poisoned".to_string())?;

        if let Some(running) = state.as_ref() {
            return Ok(running.info.clone());
        }

        let token = uuid::Uuid::new_v4().to_string();
        let mut child = spawn(&workspace_root, &token)?;
        let port = read_ready_port(&mut child)?;
        let stdin = child.stdin.take();

        let info = AgentSidecarInfo { port, token };
        *state = Some(RunningSidecar {
            info: info.clone(),
            child,
            stdin,
        });
        Ok(info)
    }

    /// Hand the sidecar its credentials. A no-op when it is not running — the
    /// next start passes them at spawn instead.
    pub fn send_credentials(&self, payload: &str) -> Result<(), String> {
        let mut state = self
            .state
            .lock()
            .map_err(|_| "agent sidecar state is poisoned".to_string())?;

        let Some(running) = state.as_mut() else {
            return Ok(());
        };
        let Some(stdin) = running.stdin.as_mut() else {
            return Err("the agent sidecar has no input channel".into());
        };

        writeln!(stdin, "{CREDENTIALS_PREFIX}{payload}")
            .and_then(|()| stdin.flush())
            .map_err(|cause| format!("could not reach the agent sidecar: {cause}"))
    }

    /// Stop the sidecar. Called on app exit; the child also exits on its own if
    /// its stdin closes, which covers us crashing without unwinding.
    pub fn stop(&self) {
        let Ok(mut state) = self.state.lock() else {
            return;
        };
        if let Some(mut running) = state.take() {
            // Dropping stdin closes it, which the sidecar treats as "the app is
            // gone" even if the kill below does not land.
            drop(running.stdin.take());
            let _ = running.child.kill();
            let _ = running.child.wait();
        }
    }
}

impl Drop for AgentSidecar {
    fn drop(&mut self) {
        self.stop();
    }
}

/// Prefer a bundled binary; fall back to running the source with bun in dev.
fn spawn(workspace_root: &PathBuf, token: &str) -> Result<Child, String> {
    let mut command = match bundled_binary_path() {
        Some(binary) => Command::new(binary),
        None => {
            let entry = workspace_root.join("sidecar").join("index.ts");
            if !entry.exists() {
                return Err(format!(
                    "agent sidecar not found: no bundled binary and no {}",
                    entry.display()
                ));
            }
            let mut command = Command::new("bun");
            command.arg("run").arg(entry);
            command
        }
    };

    command
        .current_dir(workspace_root)
        .env("TERMUL_SIDECAR_TOKEN", token)
        // stdin stays piped and open: the sidecar shuts itself down when it
        // closes, so it cannot outlive us as an orphan.
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|cause| format!("failed to start the agent sidecar: {cause}"))
}

fn bundled_binary_path() -> Option<PathBuf> {
    let exe_dir = std::env::current_exe().ok()?.parent()?.to_path_buf();
    let name = if cfg!(windows) {
        "termul-sidecar.exe"
    } else {
        "termul-sidecar"
    };
    let candidate = exe_dir.join(name);
    candidate.exists().then_some(candidate)
}

fn read_ready_port(child: &mut Child) -> Result<u16, String> {
    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "agent sidecar produced no stdout".to_string())?;

    let deadline = Instant::now() + READY_TIMEOUT;
    let mut reader = BufReader::new(stdout);
    let mut line = String::new();

    loop {
        if Instant::now() > deadline {
            let _ = child.kill();
            return Err("timed out waiting for the agent sidecar to report its port".into());
        }

        line.clear();
        match reader.read_line(&mut line) {
            Ok(0) => {
                let _ = child.kill();
                return Err("the agent sidecar exited before reporting its port".into());
            }
            Ok(_) => {
                if let Some(payload) = line.trim().strip_prefix(READY_PREFIX) {
                    let ready: serde_json::Value = serde_json::from_str(payload)
                        .map_err(|cause| format!("unreadable sidecar ready line: {cause}"))?;
                    return ready
                        .get("port")
                        .and_then(|port| port.as_u64())
                        .and_then(|port| u16::try_from(port).ok())
                        .ok_or_else(|| "sidecar ready line has no usable port".to_string());
                }
                // Anything else on stdout is the sidecar's own logging.
                log::debug!("[sidecar] {}", line.trim_end());
            }
            Err(cause) => {
                let _ = child.kill();
                return Err(format!("failed reading the agent sidecar's output: {cause}"));
            }
        }
    }
}
