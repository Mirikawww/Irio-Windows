use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

const MAX_PROVIDER_KEYS: usize = 10;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
enum Protocol {
    ChatCompletions,
    Responses,
    Anthropic,
    Gemini,
    GeminiInteractions,
    MinimaxVideo,
}

#[derive(Serialize, Deserialize)]
struct Header {
    name: String,
    value: String,
}

#[derive(Serialize, Deserialize)]
struct ApiKey {
    name: String,
    value: String,
    #[serde(default = "default_enabled")]
    enabled: bool,
}

fn default_enabled() -> bool {
    true
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Provider {
    id: String,
    name: String,
    protocol: Protocol,
    endpoint: String,
    #[serde(default)]
    api_keys: Vec<ApiKey>,
    #[serde(default, rename = "apiKey", skip_serializing)]
    legacy_api_key: String,
    headers: Vec<Header>,
    enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    avatar_hue: Option<u32>,
}

fn normalize_api_keys(providers: &mut [Provider]) -> Result<(), &'static str> {
    for provider in providers {
        if provider.api_keys.len() > MAX_PROVIDER_KEYS {
            return Err("Too many API keys");
        }
        for key in &mut provider.api_keys {
            key.name = key.name.trim().to_owned();
            key.value = key.value.trim().to_owned();
            if key.value.is_empty() || key.name.is_empty() {
                return Err("Invalid API key entry");
            }
        }
    }
    Ok(())
}

fn decode_provider_settings(bytes: &[u8]) -> Result<Vec<Provider>, String> {
    let mut providers: Vec<Provider> =
        serde_json::from_slice(bytes).map_err(|_| "Invalid provider settings")?;
    for provider in &mut providers {
        let legacy_key = std::mem::take(&mut provider.legacy_api_key);
        if provider.api_keys.is_empty() && !legacy_key.trim().is_empty() {
            provider.api_keys.push(ApiKey {
                name: String::new(),
                value: legacy_key,
                enabled: true,
            });
        }
        // Older versions allowed the first key to be saved without a name.
        if let Some(key) = provider
            .api_keys
            .first_mut()
            .filter(|key| key.name.trim().is_empty())
        {
            key.name = "Default key".into();
        }
    }
    normalize_api_keys(&mut providers)?;
    Ok(providers)
}

fn settings_path(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|dir| dir.join("providers.dpapi"))
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub(crate) fn load_provider_settings(app: AppHandle) -> Result<Vec<Provider>, String> {
    match std::fs::read(settings_path(&app)?) {
        Ok(bytes) => decode_provider_settings(&protect(&bytes, false)?),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
        Err(error) => Err(error.to_string()),
    }
}

#[tauri::command]
pub(crate) fn save_provider_settings(
    app: AppHandle,
    mut providers: Vec<Provider>,
) -> Result<(), String> {
    normalize_api_keys(&mut providers)?;
    let bytes = serde_json::to_vec(&providers).map_err(|_| "Invalid provider settings")?;
    let encrypted = protect(&bytes, true)?;
    let path = settings_path(&app)?;
    std::fs::create_dir_all(path.parent().ok_or("Settings directory unavailable")?)
        .map_err(|error| error.to_string())?;
    super::write_profile_file(&path, &encrypted)
}

#[cfg(windows)]
fn protect(bytes: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
    use windows::Win32::{
        Foundation::{HLOCAL, LocalFree},
        Security::Cryptography::{
            CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData,
        },
    };
    use windows::core::PCWSTR;

    let input = CRYPT_INTEGER_BLOB {
        cbData: u32::try_from(bytes.len()).map_err(|_| "Provider settings are too large")?,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // SAFETY: DPAPI reads input for this call and allocates the returned buffer with LocalAlloc.
    unsafe {
        if encrypt {
            CryptProtectData(
                &input,
                PCWSTR::null(),
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                None,
                None,
                None,
                None,
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        }
        .map_err(|error| error.to_string())?;
        if output.pbData.is_null() {
            return Err("Windows returned an empty provider settings buffer".into());
        }
        let result = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(output.pbData.cast())));
        Ok(result)
    }
}

#[cfg(not(windows))]
fn protect(_bytes: &[u8], _encrypt: bool) -> Result<Vec<u8>, String> {
    Err("Provider settings require Windows credential protection".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn provider_json() -> serde_json::Value {
        json!({
            "id": "example", "name": "Example", "protocol": "CHAT_COMPLETIONS",
            "endpoint": "https://example.com", "headers": [], "enabled": true
        })
    }

    #[test]
    fn legacy_unnamed_keys_receive_a_default_name() {
        let mut single = provider_json();
        single["apiKey"] = json!("synthetic-credential");
        let mut multiple = provider_json();
        multiple["apiKeys"] = json!([
            { "name": "", "value": "synthetic-credential", "enabled": false },
            { "name": "Backup", "value": "synthetic-backup" }
        ]);

        let bytes = serde_json::to_vec(&[single, multiple]).unwrap();
        let providers = decode_provider_settings(&bytes).unwrap();
        let serialized = serde_json::to_value(providers).unwrap();
        assert!(serialized[0].get("apiKey").is_none());
        assert_eq!(
            serialized[0]["apiKeys"][0],
            json!({
                "name": "Default key", "value": "synthetic-credential", "enabled": true
            })
        );
        assert_eq!(
            serialized[1]["apiKeys"][0],
            json!({
                "name": "Default key", "value": "synthetic-credential", "enabled": false
            })
        );
        assert_eq!(serialized[1]["apiKeys"][1]["name"], "Backup");
    }

    #[test]
    fn existing_named_keys_default_to_enabled_but_preserve_explicit_state() {
        let legacy_named_key: ApiKey = serde_json::from_value(json!({
            "name": "Primary", "value": "synthetic-credential"
        }))
        .unwrap();
        assert!(legacy_named_key.enabled);

        let disabled_key: ApiKey = serde_json::from_value(json!({
            "name": "Backup", "value": "synthetic-backup", "enabled": false
        }))
        .unwrap();
        assert_eq!(
            serde_json::to_value(disabled_key).unwrap()["enabled"],
            false
        );
    }

    #[test]
    fn provider_keys_enforce_count_and_required_fields() {
        let mut provider: Provider = serde_json::from_value(provider_json()).unwrap();
        for index in 0..MAX_PROVIDER_KEYS {
            provider.api_keys.push(ApiKey {
                name: format!("Key {index}"),
                value: format!("synthetic-credential-{index}"),
                enabled: index != 1,
            });
        }
        let providers = std::slice::from_mut(&mut provider);
        assert_eq!(normalize_api_keys(providers), Ok(()));
        providers[0].api_keys.push(ApiKey {
            name: "Extra".into(),
            value: "synthetic-extra".into(),
            enabled: true,
        });
        assert_eq!(normalize_api_keys(providers), Err("Too many API keys"));
        providers[0].api_keys.pop();
        providers[0].api_keys[0].name = "   ".into();
        assert_eq!(normalize_api_keys(providers), Err("Invalid API key entry"));
        providers[0].api_keys[0].name = "Named key".into();
        providers[0].api_keys[0].value = "   ".into();
        assert_eq!(normalize_api_keys(providers), Err("Invalid API key entry"));
    }

    #[cfg(windows)]
    #[test]
    fn credential_settings_round_trip_through_windows_protection() {
        let plaintext = br#"[{"apiKeys":[{"name":"","value":"synthetic-credential"}]}]"#;
        let encrypted = protect(plaintext, true).unwrap();
        assert!(
            !encrypted
                .windows(plaintext.len())
                .any(|part| part == plaintext)
        );
        assert_eq!(protect(&encrypted, false).unwrap(), plaintext);
        assert!(protect(plaintext, false).is_err());
    }
}
