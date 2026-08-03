//! The agent's API key, kept in the OS keychain.
//!
//! The key never reaches the webview. The renderer can store one, ask whether
//! one exists, and delete it — but never read it back. Delivery to the sidecar
//! goes Rust → child stdin, a channel that is already open because the sidecar
//! uses it to notice the app is gone.

use keyring::Entry;
use serde::Serialize;

/// Keychain service name. Stable: changing it orphans stored keys.
const SERVICE: &str = "termul-agent";

fn entry(provider: &str) -> Result<Entry, String> {
    Entry::new(SERVICE, provider).map_err(|cause| format!("keychain unavailable: {cause}"))
}

/// What the settings UI may know: whether a key is set, never the key itself.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentCredentialStatus {
    pub provider: String,
    pub has_api_key: bool,
}

pub fn set_api_key(provider: &str, api_key: &str) -> Result<(), String> {
    entry(provider)?
        .set_password(api_key)
        .map_err(|cause| format!("could not save the key: {cause}"))
}

pub fn get_api_key(provider: &str) -> Option<String> {
    // A missing entry is the normal "no key yet" case, not an error worth
    // surfacing; anything else is logged so a broken keychain is diagnosable.
    match entry(provider).ok()?.get_password() {
        Ok(key) => Some(key),
        Err(keyring::Error::NoEntry) => None,
        Err(cause) => {
            log::warn!("[agent] could not read the API key: {cause}");
            None
        }
    }
}

pub fn delete_api_key(provider: &str) -> Result<(), String> {
    match entry(provider)?.delete_credential() {
        Ok(()) => Ok(()),
        // Deleting what is not there is the state the caller asked for.
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(cause) => Err(format!("could not delete the key: {cause}")),
    }
}

pub fn status(provider: &str) -> AgentCredentialStatus {
    AgentCredentialStatus {
        provider: provider.to_string(),
        has_api_key: get_api_key(provider).is_some(),
    }
}
