use super::{Protocol, generation_headers, load_provider_settings};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    sync::OnceLock,
    time::{Duration, Instant},
};
use tauri::AppHandle;

#[derive(Debug, Default, PartialEq, Eq)]
struct GenerationChunk {
    delta: Option<String>,
    #[allow(dead_code)]
    done: bool,
    output_tokens: Option<u64>,
}

fn output_token_count(protocol: Protocol, value: &Value) -> Option<u64> {
    let paths: &[&str] = match protocol {
        Protocol::ChatCompletions => &["/usage/completion_tokens", "/usage/output_tokens"],
        Protocol::Responses => &["/response/usage/output_tokens", "/usage/output_tokens"],
        Protocol::Anthropic => &["/usage/output_tokens", "/message/usage/output_tokens"],
        Protocol::Gemini => &["/usageMetadata/candidatesTokenCount"],
        Protocol::GeminiInteractions => &[
            "/interaction/usage/output_tokens",
            "/usage/output_tokens",
            "/interaction/usage/output_token_count",
        ],
        Protocol::MinimaxVideo => &[],
    };
    paths.iter().find_map(|path| value.pointer(path).and_then(Value::as_u64))
}

fn parse_generation_chunk(
    protocol: Protocol,
    event: &str,
    data: &str,
) -> Result<GenerationChunk, String> {
    if data.trim() == "[DONE]" {
        return Ok(GenerationChunk {
            done: true,
            ..Default::default()
        });
    }
    let value: Value = serde_json::from_str(data).map_err(|_| "Invalid model response")?;
    if let Some(error) = value.get("error") {
        return Err(error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("Model request failed")
            .to_owned());
    }
    let event = value
        .get("type")
        .and_then(Value::as_str)
        .filter(|v| !v.is_empty())
        .unwrap_or(event);
    let mut chunk = GenerationChunk::default();
    chunk.output_tokens = output_token_count(protocol, &value);
    match protocol {
        Protocol::ChatCompletions => {
            let choice = value
                .get("choices")
                .and_then(Value::as_array)
                .and_then(|items| items.first());
            chunk.delta = choice
                .and_then(|item| item.get("delta"))
                .and_then(|delta| delta.get("content"))
                .and_then(|content| {
                    content.as_str().map(str::to_owned).or_else(|| {
                        content.as_array().map(|items| {
                            items
                                .iter()
                                .filter_map(|part| part.get("text").and_then(Value::as_str))
                                .collect()
                        })
                    })
                });
            chunk.done = choice
                .and_then(|item| item.get("finish_reason"))
                .is_some_and(|reason| !reason.is_null());
        }
        Protocol::Responses => {
            if event == "response.failed" || event == "response.incomplete" {
                return Err(value
                    .pointer("/response/error/message")
                    .or_else(|| value.pointer("/response/incomplete_details/reason"))
                    .and_then(Value::as_str)
                    .unwrap_or("The model response was incomplete")
                    .to_owned());
            }
            if event == "response.output_text.delta" {
                chunk.delta = value
                    .get("delta")
                    .and_then(Value::as_str)
                    .map(str::to_owned);
            }
            chunk.done = matches!(
                event,
                "response.completed" | "response.incomplete" | "response.failed"
            );
        }
        Protocol::Anthropic => {
            if event == "content_block_delta"
                && value.pointer("/delta/type").and_then(Value::as_str) == Some("text_delta")
            {
                chunk.delta = value
                    .pointer("/delta/text")
                    .and_then(Value::as_str)
                    .map(str::to_owned);
            }
            chunk.done = event == "message_stop"
                || event == "message_delta"
                    && value
                        .pointer("/delta/stop_reason")
                        .is_some_and(|v| !v.is_null());
        }
        Protocol::Gemini => {
            if let Some(reason) = value
                .pointer("/promptFeedback/blockReason")
                .or_else(|| value.pointer("/candidates/0/finishReason"))
                .and_then(Value::as_str)
            {
                if !matches!(
                    reason,
                    "STOP" | "MAX_TOKENS" | "FINISH_REASON_UNSPECIFIED" | ""
                ) {
                    return Err(format!("Gemini response stopped: {reason}"));
                }
            }
            if let Some(parts) = value
                .pointer("/candidates/0/content/parts")
                .and_then(Value::as_array)
            {
                let text = parts
                    .iter()
                    .filter(|p| p.get("thought").and_then(Value::as_bool) != Some(true))
                    .filter_map(|p| p.get("text").and_then(Value::as_str))
                    .collect::<String>();
                if !text.is_empty() {
                    chunk.delta = Some(text);
                }
            }
            chunk.done = value
                .pointer("/candidates/0/finishReason")
                .and_then(Value::as_str)
                .is_some_and(|v| !matches!(v, "" | "FINISH_REASON_UNSPECIFIED"));
        }
        Protocol::GeminiInteractions => {
            let kind = value
                .get("event_type")
                .and_then(Value::as_str)
                .filter(|v| !v.is_empty())
                .unwrap_or(event);
            if kind == "interaction.failed" {
                return Err(value
                    .pointer("/interaction/error/message")
                    .and_then(Value::as_str)
                    .unwrap_or("Gemini interaction failed")
                    .to_owned());
            }
            if kind == "step.delta"
                && value.pointer("/delta/type").and_then(Value::as_str) == Some("text")
            {
                chunk.delta = value
                    .pointer("/delta/text")
                    .and_then(Value::as_str)
                    .map(str::to_owned);
            }
            chunk.done = matches!(
                kind,
                "interaction.completed" | "interaction.failed" | "interaction.cancelled"
            );
        }
        Protocol::MinimaxVideo => {
            return Err("This protocol does not support chat generation".into());
        }
    }
    Ok(chunk)
}

fn parse_generation_response(protocol: Protocol, body: &str) -> Result<String, String> {
    let value: Value = serde_json::from_str(body).map_err(|_| "Invalid model response")?;
    if let Some(error) = value.get("error") {
        return Err(error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("Model request failed")
            .to_owned());
    }
    let text = match protocol {
        Protocol::ChatCompletions => value
            .pointer("/choices/0/message/content")
            .and_then(Value::as_str)
            .map(str::to_owned),
        Protocol::Responses => value.get("output").and_then(Value::as_array).map(|items| {
            items
                .iter()
                .filter_map(|item| item.get("content").and_then(Value::as_array))
                .flatten()
                .filter_map(|part| part.get("text").and_then(Value::as_str))
                .collect()
        }),
        Protocol::Anthropic => value.get("content").and_then(Value::as_array).map(|items| {
            items
                .iter()
                .filter(|part| part.get("type").and_then(Value::as_str) == Some("text"))
                .filter_map(|part| part.get("text").and_then(Value::as_str))
                .collect()
        }),
        Protocol::Gemini => value
            .pointer("/candidates/0/content/parts")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter(|part| part.get("thought").and_then(Value::as_bool) != Some(true))
                    .filter_map(|part| part.get("text").and_then(Value::as_str))
                    .collect()
            }),
        Protocol::GeminiInteractions => value.get("steps").and_then(Value::as_array).map(|steps| {
            steps
                .iter()
                .filter(|step| step.get("type").and_then(Value::as_str) != Some("thought"))
                .filter_map(|step| step.get("content").and_then(Value::as_array))
                .flatten()
                .filter_map(|part| part.get("text").and_then(Value::as_str))
                .collect()
        }),
        Protocol::MinimaxVideo => {
            return Err("This protocol does not support chat generation".into());
        }
    }
    .unwrap_or_default();
    Ok(text)
}

#[derive(Default)]
struct SseDecoder {
    buffer: Vec<u8>,
}
impl SseDecoder {
    fn push(&mut self, bytes: &[u8]) -> Vec<(String, String)> {
        self.buffer.extend_from_slice(bytes);
        let mut events = Vec::new();
        loop {
            let lf = self
                .buffer
                .windows(2)
                .position(|pair| pair == b"\n\n")
                .map(|index| (index, 2));
            let crlf = self
                .buffer
                .windows(4)
                .position(|pair| pair == b"\r\n\r\n")
                .map(|index| (index, 4));
            let boundary = match (lf, crlf) {
                (Some(left), Some(right)) => Some(if left.0 < right.0 { left } else { right }),
                (Some(value), None) | (None, Some(value)) => Some(value),
                (None, None) => None,
            };
            let Some((end, separator)) = boundary else {
                break;
            };
            let frame = self.buffer.drain(..end + separator).collect::<Vec<_>>();
            if let Some(event) = Self::parse(&frame) {
                events.push(event);
            }
        }
        events
    }
    fn finish(&mut self) -> Option<(String, String)> {
        if self.buffer.is_empty() {
            None
        } else {
            Self::parse(&std::mem::take(&mut self.buffer))
        }
    }
    fn parse(frame: &[u8]) -> Option<(String, String)> {
        let text = String::from_utf8_lossy(frame);
        let mut event = String::from("message");
        let mut data = Vec::new();
        for line in text.lines() {
            let line = line.strip_suffix('\r').unwrap_or(line);
            if let Some(value) = line.strip_prefix("event:") {
                event = value.trim().to_owned();
            } else if let Some(value) = line.strip_prefix("data:") {
                data.push(value.strip_prefix(' ').unwrap_or(value).to_owned());
            }
        }
        (!data.is_empty()).then(|| (event, data.join("\n")))
    }
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GenerationMessage {
    pub role: String,
    pub text: String,
    #[serde(default)]
    attachments: Vec<GenerationAttachment>,
}

#[derive(Clone, Debug, Deserialize)]
struct GenerationAttachment {
    name: String,
    mime: String,
    data: String,
}

fn generation_content(protocol: Protocol, message: &GenerationMessage) -> Value {
    if message.attachments.is_empty()
        && !matches!(protocol, Protocol::Gemini | Protocol::GeminiInteractions)
    {
        return json!(message.text);
    }
    let mut parts = Vec::new();
    if !message.text.is_empty() {
        parts.push(match protocol {
            Protocol::Responses => json!({"type":if message.role == "assistant" {"output_text"} else {"input_text"},"text":message.text}),
            Protocol::Gemini => json!({"text":message.text}),
            _ => json!({"type":"text","text":message.text}),
        });
    }
    for attachment in &message.attachments {
        let data_url = format!("data:{};base64,{}", attachment.mime, attachment.data);
        let image = attachment.mime.starts_with("image/");
        let part = match protocol {
            Protocol::ChatCompletions if image => {
                json!({"type":"image_url","image_url":{"url":data_url}})
            }
            Protocol::Responses if image => json!({"type":"input_image","image_url":data_url}),
            Protocol::Responses => {
                json!({"type":"input_file","filename":attachment.name,"file_data":data_url})
            }
            Protocol::Anthropic => {
                json!({"type":if image {"image"} else {"document"},"source":{"type":"base64","media_type":attachment.mime,"data":attachment.data}})
            }
            Protocol::Gemini => {
                json!({"inlineData":{"mimeType":attachment.mime,"data":attachment.data}})
            }
            Protocol::GeminiInteractions => {
                json!({"type":if image {"image"} else {"document"},"mime_type":attachment.mime,"data":attachment.data})
            }
            _ => json!({"type":"file","file":{"filename":attachment.name,"file_data":data_url}}),
        };
        parts.push(part);
    }
    json!(parts)
}

#[derive(Debug)]
struct BuiltGenerationRequest {
    url: reqwest::Url,
    body: Value,
}

fn generation_url(
    endpoint: &str,
    protocol: Protocol,
    model: &str,
    streaming: bool,
) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(endpoint.trim()).map_err(|_| "Invalid provider endpoint")?;
    if !matches!(url.scheme(), "http" | "https")
        || url.host().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("Invalid provider endpoint".into());
    }
    let original = url.path().trim_end_matches('/');
    let mut base = [
        "/chat/completions",
        "/responses",
        "/messages",
        "/interactions",
    ]
    .into_iter()
    .find_map(|suffix| original.strip_suffix(suffix))
    .unwrap_or(original)
    .to_owned();
    if matches!(protocol, Protocol::Gemini | Protocol::GeminiInteractions) {
        base = base
            .rsplit_once("/models/")
            .filter(|(_, name)| name.contains(':'))
            .map_or(base.clone(), |(prefix, _)| prefix.to_owned());
    }
    let path = match protocol {
        Protocol::ChatCompletions => format!("{base}/chat/completions"),
        Protocol::Responses => format!("{base}/responses"),
        Protocol::Anthropic => {
            if base.ends_with("/v1") {
                format!("{base}/messages")
            } else {
                format!("{base}/v1/messages")
            }
        }
        Protocol::Gemini => {
            let prefix = base.trim_end_matches("/models");
            let action = if streaming {
                "streamGenerateContent"
            } else {
                "generateContent"
            };
            format!(
                "{prefix}/models/{}:{action}",
                model.strip_prefix("models/").unwrap_or(model)
            )
        }
        Protocol::GeminiInteractions => format!("{base}/interactions"),
        Protocol::MinimaxVideo => {
            return Err("This protocol does not support chat generation".into());
        }
    };
    url.set_path(&path);
    url.set_fragment(None);
    if protocol == Protocol::Gemini && streaming {
        url.query_pairs_mut().append_pair("alt", "sse");
    }
    Ok(url)
}

fn effort_parameter(effort: &str) -> Result<&'static str, String> {
    match effort {
        "None" => Ok("none"),
        "Minimal" => Ok("minimal"),
        "Low" => Ok("low"),
        "Medium" => Ok("medium"),
        "High" => Ok("high"),
        "Max" => Ok("max"),
        "XHigh" => Ok("xhigh"),
        _ => Err("Invalid reasoning effort".into()),
    }
}

#[cfg(test)]
fn build_generation_request(
    protocol: Protocol,
    endpoint: &str,
    model: &str,
    messages: &[GenerationMessage],
    effort: &str,
    streaming: bool,
) -> Result<BuiltGenerationRequest, String> {
    build_generation_request_with_capability(
        protocol, endpoint, model, messages, effort, streaming, true,
    )
}

fn build_generation_request_with_capability(
    protocol: Protocol,
    endpoint: &str,
    model: &str,
    messages: &[GenerationMessage],
    effort: &str,
    streaming: bool,
    supports_reasoning: bool,
) -> Result<BuiltGenerationRequest, String> {
    let url = generation_url(endpoint, protocol, model, streaming)?;
    let chat_messages: Vec<Value> = messages
        .iter()
        .filter(|m| matches!(m.role.as_str(), "user" | "assistant"))
        .map(|m| json!({"role":m.role,"content":generation_content(protocol, m)}))
        .collect();
    let effort_value = effort_parameter(effort)?;
    let body = match protocol {
        Protocol::ChatCompletions => {
            let mut body = json!({"model":model,"messages":chat_messages,"stream":streaming});
            if streaming {
                body["stream_options"] = json!({"include_usage":true});
            }
            if supports_reasoning {
                body["reasoning_effort"] = json!(effort_value);
            }
            body
        }
        Protocol::Responses => {
            let input: Vec<Value> = messages
                .iter()
                .filter(|m| matches!(m.role.as_str(), "user" | "assistant"))
                .map(|m| json!({"role":m.role,"content":generation_content(protocol, m)}))
                .collect();
            let mut body = json!({"model":model,"input":input,"stream":streaming});
            if supports_reasoning {
                body["reasoning"] = json!({"effort":effort_value,"summary":"auto"});
            }
            body
        }
        Protocol::Anthropic => {
            let input: Vec<Value> = messages
                .iter()
                .filter(|m| matches!(m.role.as_str(), "user" | "assistant"))
                .map(|m| json!({"role":m.role,"content":generation_content(protocol, m)}))
                .collect();
            let budget = match effort {
                "None" => 0,
                "Minimal" | "Low" => 1024,
                "Medium" => 4096,
                "High" => 8192,
                _ => 16000,
            };
            let mut body = json!({"model":model,"max_tokens":if budget == 0 { 8192 } else { budget + 4096 },"messages":input,"stream":streaming});
            if supports_reasoning && budget > 0 {
                body["thinking"] = json!({"type":"enabled","budget_tokens":budget});
            }
            let adaptive = model.contains("fable")
                || [
                    "opus-4-7", "opus-4.7", "opus-4-8", "opus-4.8", "opus-5", "sonnet-5", "haiku-5",
                ]
                .iter()
                .any(|name| model.contains(name));
            if supports_reasoning && adaptive {
                body.as_object_mut().unwrap().remove("thinking");
                if effort != "None" {
                    let level = match effort {
                        "Minimal" | "Low" => "low",
                        "Medium" => "medium",
                        "High" => "high",
                        "XHigh" => "xhigh",
                        _ => "max",
                    };
                    body["thinking"] = json!({"type":"adaptive"});
                    body["output_config"] = json!({"effort":level});
                }
            }
            body
        }
        Protocol::Gemini => {
            let contents: Vec<Value> = messages.iter().filter(|m| matches!(m.role.as_str(), "user" | "assistant"))
                .map(|m| json!({"role":if m.role == "assistant" {"model"} else {"user"},"parts":generation_content(protocol, m)})).collect();
            let model_name = model
                .strip_prefix("models/")
                .unwrap_or(model)
                .to_ascii_lowercase();
            let thinking = if !supports_reasoning {
                None
            } else if model_name.starts_with("gemini-3") {
                let level = match effort {
                    "None" | "Minimal" | "Low" => "LOW",
                    "Medium"
                        if model_name.contains("pro") && !model_name.starts_with("gemini-3.1") =>
                    {
                        "HIGH"
                    }
                    "Medium" => "MEDIUM",
                    _ => "HIGH",
                };
                Some(json!({"includeThoughts":effort != "None","thinkingLevel":level}))
            } else {
                let budget = match effort {
                    "None" => {
                        if model_name.contains("pro") {
                            128
                        } else {
                            0
                        }
                    }
                    "Minimal" => {
                        if model_name.contains("pro") {
                            128
                        } else {
                            512
                        }
                    }
                    "Low" => 1024,
                    "Medium" => 4096,
                    "High" => 8192,
                    "XHigh" => 16384,
                    _ => {
                        if model_name.contains("pro") {
                            32768
                        } else {
                            24576
                        }
                    }
                };
                Some(json!({"includeThoughts":effort != "None","thinkingBudget":budget}))
            };
            let mut body = json!({"contents":contents});
            if let Some(thinking) = thinking {
                body["generationConfig"] = json!({"thinkingConfig":thinking});
            }
            body
        }
        Protocol::GeminiInteractions => {
            let input: Vec<Value> = messages.iter().filter(|m| matches!(m.role.as_str(), "user" | "assistant"))
                .map(|m| json!({"type":if m.role == "assistant" {"model_output"} else {"user_input"},"content":generation_content(protocol, m)})).collect();
            let mut body = json!({"model":model.strip_prefix("models/").unwrap_or(model),"input":input,"stream":streaming,"store":false,"generation_config":{"thinking_summaries":if effort == "None" {"none"} else {"auto"}}});
            if supports_reasoning && effort != "None" {
                let level = match effort {
                    "Minimal" => "minimal",
                    "Low" => "low",
                    "Medium" => "medium",
                    _ => "high",
                };
                body["generation_config"]["thinking_level"] = json!(level);
            }
            body
        }
        Protocol::MinimaxVideo => {
            return Err("This protocol does not support chat generation".into());
        }
    };
    Ok(BuiltGenerationRequest { url, body })
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GenerationEvent {
    conversation_id: String,
    request_id: String,
    kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    delta: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    output_tokens: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    decode_ms: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    is_streamed: Option<bool>,
}

static GENERATION_CLIENT: OnceLock<Result<reqwest::Client, String>> = OnceLock::new();

fn generation_client() -> Result<&'static reqwest::Client, String> {
    GENERATION_CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(15))
                .pool_idle_timeout(Duration::from_secs(90))
                .build()
                .map_err(|_| "Unable to initialize model service".to_owned())
        })
        .as_ref()
        .map_err(Clone::clone)
}

fn send_generation_event(
    channel: &tauri::ipc::Channel<GenerationEvent>,
    conversation_id: &str,
    request_id: &str,
    kind: &str,
    delta: Option<String>,
    error: Option<String>,
) -> Result<(), String> {
    channel
        .send(GenerationEvent {
            conversation_id: conversation_id.to_owned(),
            request_id: request_id.to_owned(),
            kind: kind.to_owned(),
            delta,
            error,
            output_tokens: None,
            decode_ms: None,
            is_streamed: (kind == "delta").then_some(true),
        })
        .map_err(|_| "The chat view disconnected".to_owned())
}

fn send_generation_usage(
    channel: &tauri::ipc::Channel<GenerationEvent>,
    conversation_id: &str,
    request_id: &str,
    output_tokens: u64,
) -> Result<(), String> {
    channel
        .send(GenerationEvent {
            conversation_id: conversation_id.to_owned(),
            request_id: request_id.to_owned(),
            kind: "usage".into(),
            delta: None,
            error: None,
            output_tokens: Some(output_tokens),
            decode_ms: None,
            is_streamed: None,
        })
        .map_err(|_| "The chat view disconnected".to_owned())
}

async fn read_response_error(mut response: reqwest::Response) -> String {
    let status = response.status();
    let mut body = Vec::new();
    while body.len() < 8192 {
        match response.chunk().await {
            Ok(Some(chunk)) => body.extend_from_slice(&chunk[..chunk.len().min(8192 - body.len())]),
            Ok(None) | Err(_) => break,
        }
    }
    let value = serde_json::from_slice::<Value>(&body).ok();
    value
        .as_ref()
        .and_then(|v| v.pointer("/error/message").or_else(|| v.get("message")))
        .and_then(Value::as_str)
        .filter(|text| !text.trim().is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| format!("Request failed ({status})"))
}

#[derive(Default)]
struct StreamMetrics {
    output_tokens: Option<u64>,
    first_text_at: Option<Instant>,
    last_text_at: Option<Instant>,
}

impl StreamMetrics {
    fn record_text(&mut self, received_at: Instant) {
        self.first_text_at.get_or_insert(received_at);
        self.last_text_at = Some(received_at);
    }

    fn decode_ms(&self) -> Option<f64> {
        let duration = self.last_text_at?.duration_since(self.first_text_at?);
        (!duration.is_zero()).then(|| duration.as_secs_f64() * 1000.0)
    }
}

async fn consume_generation_frames(
    channel: &tauri::ipc::Channel<GenerationEvent>,
    conversation_id: &str,
    request_id: &str,
    protocol: Protocol,
    frames: Vec<(String, String)>,
    metrics: &mut StreamMetrics,
) -> Result<bool, String> {
    // Frames from a single network read have no observable timing between them.
    let received_at = Instant::now();
    for (event, data) in frames {
        let chunk = match parse_generation_chunk(protocol, &event, &data) {
            Ok(chunk) => chunk,
            Err(error) => {
                send_generation_event(
                    channel,
                    conversation_id,
                    request_id,
                    "error",
                    None,
                    Some(error),
                )?;
                return Ok(true);
            }
        };
        if let Some(output_tokens) = chunk.output_tokens {
            metrics.output_tokens = Some(output_tokens);
        }
        if let Some(delta) = chunk.delta.filter(|delta| !delta.is_empty()) {
            metrics.record_text(received_at);
            send_generation_event(
                channel,
                conversation_id,
                request_id,
                "delta",
                Some(delta),
                None,
            )?;
        }
        let stream_finished = data.trim() == "[DONE]"
            || chunk.done && protocol != Protocol::ChatCompletions;
        if stream_finished {
            channel.send(GenerationEvent {
                conversation_id: conversation_id.to_owned(),
                request_id: request_id.to_owned(),
                kind: "done".into(),
                delta: None,
                error: None,
                output_tokens: metrics.output_tokens,
                decode_ms: metrics.decode_ms(),
                is_streamed: Some(true),
            }).map_err(|_| "The chat view disconnected".to_owned())?;
            return Ok(true);
        }
    }
    Ok(false)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ResponseFormat {
    Json,
    Sse,
}

fn detect_response_format(
    streaming_requested: bool,
    content_type: Option<&str>,
    preview: &[u8],
) -> ResponseFormat {
    if !streaming_requested {
        return ResponseFormat::Json;
    }
    if let Some(content_type) = content_type {
        let content_type = content_type
            .split(';')
            .next()
            .unwrap_or("")
            .trim()
            .to_ascii_lowercase();
        if content_type == "text/event-stream" {
            return ResponseFormat::Sse;
        }
        if content_type == "application/json" || content_type.ends_with("+json") {
            return ResponseFormat::Json;
        }
    }
    let prefix = String::from_utf8_lossy(preview);
    let prefix = prefix.trim_start_matches('﻿').trim_start();
    if ["data:", "event:", "id:", "retry:", ":"]
        .iter()
        .any(|marker| prefix.starts_with(marker))
    {
        ResponseFormat::Sse
    } else {
        ResponseFormat::Json
    }
}

async fn emit_json_response(
    mut response: reqwest::Response,
    channel: &tauri::ipc::Channel<GenerationEvent>,
    conversation_id: &str,
    request_id: &str,
    protocol: Protocol,
    prefix: Vec<u8>,
) -> Result<(), String> {
    let mut body = prefix;
    while body.len() <= 16 * 1024 * 1024 {
        match response.chunk().await {
            Ok(Some(chunk)) => body.extend_from_slice(&chunk),
            Ok(None) => break,
            Err(_) => return Err("Could not read the model response".into()),
        }
    }
    if body.len() > 16 * 1024 * 1024 {
        return Err("The model response is too large".into());
    }
    let body = String::from_utf8(body).map_err(|_| "The model response was not valid UTF-8")?;
    let text = parse_generation_response(protocol, &body)?;
    if let Ok(value) = serde_json::from_str::<Value>(&body) {
        if let Some(output_tokens) = output_token_count(protocol, &value) {
            send_generation_usage(channel, conversation_id, request_id, output_tokens)?;
        }
    }
    if !text.is_empty() {
        channel.send(GenerationEvent {
            conversation_id: conversation_id.to_owned(),
            request_id: request_id.to_owned(),
            kind: "delta".into(),
            delta: Some(text),
            error: None,
            output_tokens: None,
            decode_ms: None,
            is_streamed: Some(false),
        }).map_err(|_| "The chat view disconnected".to_owned())?;
    }
    send_generation_event(channel, conversation_id, request_id, "done", None, None)
}

async fn consume_generation_response(
    response: reqwest::Response,
    protocol: Protocol,
    streaming: bool,
    channel: &tauri::ipc::Channel<GenerationEvent>,
    conversation_id: &str,
    request_id: &str,
) -> Result<(), String> {
    if !response.status().is_success() {
        return Err(read_response_error(response).await);
    }
    send_generation_event(channel, conversation_id, request_id, "connected", None, None)?;
    let content_type = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    if detect_response_format(streaming, content_type.as_deref(), &[]) == ResponseFormat::Json {
        return emit_json_response(
            response,
            channel,
            conversation_id,
            request_id,
            protocol,
            Vec::new(),
        )
        .await;
    }
    let mut response = response;
    let mut decoder = SseDecoder::default();
    let mut metrics = StreamMetrics::default();
    let mut first = Vec::new();
    if content_type.is_none()
        || !content_type
            .as_deref()
            .unwrap_or("")
            .to_ascii_lowercase()
            .contains("event-stream")
    {
        let mut probe = Vec::new();
        while probe.len() < 1024 && !probe.contains(&b'\n') {
            let Some(chunk) = response
                .chunk()
                .await
                .map_err(|_| "The model response stream was interrupted".to_owned())?
            else {
                break;
            };
            probe.extend_from_slice(&chunk);
        }
        if detect_response_format(true, content_type.as_deref(), &probe) == ResponseFormat::Json {
            return emit_json_response(
                response,
                channel,
                conversation_id,
                request_id,
                protocol,
                probe,
            )
            .await;
        }
        first = probe;
    }
    if !first.is_empty()
        && consume_generation_frames(
            channel,
            conversation_id,
            request_id,
            protocol,
            decoder.push(&first),
            &mut metrics,
        )
        .await?
    {
        return Ok(());
    }
    while let Some(bytes) = response
        .chunk()
        .await
        .map_err(|_| "The model response stream was interrupted".to_owned())?
    {
        if consume_generation_frames(
            channel,
            conversation_id,
            request_id,
            protocol,
            decoder.push(&bytes),
            &mut metrics,
        )
        .await?
        {
            return Ok(());
        }
    }
    if let Some(frame) = decoder.finish() {
        if consume_generation_frames(channel, conversation_id, request_id, protocol, vec![frame], &mut metrics)
            .await?
        {
            return Ok(());
        }
    }
    Err("The model response stream ended before its completion event".into())
}

#[derive(Default)]
struct GenerationRegistry {
    running: HashMap<(String, String), futures_util::future::AbortHandle>,
    stopped: HashMap<(String, String), Instant>,
}
static GENERATION_REGISTRY: OnceLock<std::sync::Mutex<GenerationRegistry>> = OnceLock::new();
fn registry() -> &'static std::sync::Mutex<GenerationRegistry> {
    GENERATION_REGISTRY.get_or_init(Default::default)
}
fn register_generation(
    conversation: &str,
    request: &str,
) -> Result<
    (
        futures_util::future::AbortHandle,
        futures_util::future::AbortRegistration,
    ),
    String,
> {
    let mut jobs = registry()
        .lock()
        .map_err(|_| "Generation state unavailable")?;
    jobs.stopped
        .retain(|_, stopped| stopped.elapsed() < Duration::from_secs(60));
    let id = (conversation.to_owned(), request.to_owned());
    if jobs.stopped.remove(&id).is_some() {
        return Err("Generation stopped".into());
    }
    if jobs.running.contains_key(&id) {
        return Err("This request is already running".into());
    }
    let (handle, registration) = futures_util::future::AbortHandle::new_pair();
    jobs.running.insert(id, handle.clone());
    Ok((handle, registration))
}
fn stop_generation(conversation: &str, request: &str) {
    if let Ok(mut jobs) = registry().lock() {
        let id = (conversation.to_owned(), request.to_owned());
        if let Some(handle) = jobs.running.get(&id) {
            handle.abort();
        } else {
            jobs.stopped.insert(id, Instant::now());
        }
    }
}
fn finish_generation(conversation: &str, request: &str) {
    if let Ok(mut jobs) = registry().lock() {
        jobs.running
            .remove(&(conversation.to_owned(), request.to_owned()));
    }
}
#[tauri::command]
pub(crate) fn cancel_generation(conversation_id: String, request_id: String) {
    stop_generation(&conversation_id, &request_id);
}
#[tauri::command]
pub(crate) async fn generate_response(
    app: AppHandle,
    conversation_id: String,
    request_id: String,
    provider_id: String,
    key_index: usize,
    model_id: String,
    effort: String,
    streaming: bool,
    messages: Vec<GenerationMessage>,
    on_event: tauri::ipc::Channel<GenerationEvent>,
) -> Result<(), String> {
    let (_, registration) = register_generation(&conversation_id, &request_id)?;
    let result = futures_util::future::Abortable::new(
        async {
            if conversation_id.is_empty() || request_id.is_empty() {
                return Err("Invalid conversation request".into());
            }
            if messages.is_empty()
                || messages
                    .iter()
                    .any(|message| !matches!(message.role.as_str(), "user" | "assistant"))
            {
                return Err("Invalid conversation history".into());
            }
            let providers = load_provider_settings(app)?;
            let provider = providers
                .into_iter()
                .find(|item| item.id == provider_id)
                .ok_or("Provider not found")?;
            if !provider.enabled {
                return Err("This provider is disabled".into());
            }
            let key = provider
                .api_keys
                .get(key_index)
                .ok_or("API key not found")?
                .clone();
            if !key.enabled {
                return Err("This API key is disabled".into());
            }
            let cache = key
                .model_cache
                .as_ref()
                .ok_or("Refresh the model list before sending")?;
            if !cache.models.iter().any(|cached| cached == &model_id)
                || cache.disabled_models.contains(&model_id)
            {
                return Err("This model is not enabled for the selected API key".into());
            }
            let supports_reasoning = cache.metadata.get(&model_id).is_some_and(|metadata| {
                metadata
                    .capabilities
                    .iter()
                    .any(|capability| capability == "reasoning")
            });
            let request = build_generation_request_with_capability(
                provider.protocol,
                &provider.endpoint,
                &model_id,
                &messages,
                &effort,
                streaming,
                supports_reasoning,
            )?;
            let accept = if streaming {
                "text/event-stream"
            } else {
                "application/json"
            };
            let headers = generation_headers(provider.protocol, &provider, &key, accept)?;
            let response = generation_client()?
                .post(request.url)
                .headers(headers)
                .json(&request.body)
                .timeout(Duration::from_secs(180))
                .send()
                .await
                .map_err(|_| "Could not connect to the model provider".to_owned())?;
            consume_generation_response(
                response,
                provider.protocol,
                streaming,
                &on_event,
                &conversation_id,
                &request_id,
            )
            .await
        },
        registration,
    )
    .await;
    finish_generation(&conversation_id, &request_id);
    match result {
        Ok(result) => result,
        Err(_) => {
            send_generation_event(&on_event, &conversation_id, &request_id, "done", None, None)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::provider_settings::{ApiKey, Header, Provider};
    fn provider_json() -> Value {
        json!({"id":"example","name":"Example","protocol":"CHAT_COMPLETIONS","endpoint":"https://example.com","headers":[],"enabled":true})
    }
    #[test]
    fn generation_stream_parser_extracts_openai_chat_delta_and_finish() {
        let chunk = parse_generation_chunk(
            Protocol::ChatCompletions,
            "message",
            r#"{"choices":[{"delta":{"content":"hello"},"finish_reason":null}]}"#,
        )
        .unwrap();
        assert_eq!(chunk.delta.as_deref(), Some("hello"));
        assert!(!chunk.done);
        let finish = parse_generation_chunk(
            Protocol::ChatCompletions,
            "message",
            r#"{"choices":[{"delta":{},"finish_reason":"stop"}]}"#,
        )
        .unwrap();
        assert!(finish.done);
    }

    #[test]
    fn generation_stream_parser_extracts_responses_and_anthropic_deltas() {
        assert_eq!(
            parse_generation_chunk(
                Protocol::Responses,
                "message",
                r#"{"type":"response.output_text.delta","delta":"world"}"#
            )
            .unwrap()
            .delta
            .as_deref(),
            Some("world")
        );
        assert!(
            parse_generation_chunk(
                Protocol::Responses,
                "message",
                r#"{"type":"response.completed"}"#
            )
            .unwrap()
            .done
        );
        assert_eq!(
            parse_generation_chunk(
                Protocol::Anthropic,
                "message",
                r#"{"type":"content_block_delta","delta":{"type":"text_delta","text":" hi"}}"#
            )
            .unwrap()
            .delta
            .as_deref(),
            Some(" hi")
        );
        assert!(
            parse_generation_chunk(Protocol::Anthropic, "message", r#"{"type":"message_stop"}"#)
                .unwrap()
                .done
        );
    }

    #[test]
    fn generation_stream_parser_extracts_gemini_and_interactions_deltas() {
        assert_eq!(
            parse_generation_chunk(
                Protocol::Gemini,
                "message",
                r#"{"candidates":[{"content":{"parts":[{"text":"gemini"}]}}]}"#
            )
            .unwrap()
            .delta
            .as_deref(),
            Some("gemini")
        );
        assert!(
            parse_generation_chunk(
                Protocol::Gemini,
                "message",
                r#"{"candidates":[{"finishReason":"STOP"}]}"#
            )
            .unwrap()
            .done
        );
        assert_eq!(
            parse_generation_chunk(
                Protocol::GeminiInteractions,
                "step.delta",
                r#"{"delta":{"type":"text","text":"interaction"}}"#
            )
            .unwrap()
            .delta
            .as_deref(),
            Some("interaction")
        );
    }

    #[test]
    fn generation_sse_decoder_handles_partial_utf8_and_multiple_frames() {
        let mut decoder = SseDecoder::default();
        let input =
            "event: message\ndata: {\"delta\":\"café\"}\n\nevent: response.completed\ndata: {}\n\n"
                .as_bytes();
        let split = input.iter().position(|byte| *byte == 0xc3).unwrap() + 1;
        assert!(decoder.push(&input[..split]).is_empty());
        let frames = decoder.push(&input[split..]);
        assert_eq!(frames.len(), 2);
        assert_eq!(frames[0], ("message".into(), "{\"delta\":\"café\"}".into()));
        assert_eq!(frames[1], ("response.completed".into(), "{}".into()));
    }

    #[test]
    fn generation_sse_decoder_flushes_a_final_frame_without_a_separator() {
        let mut decoder = SseDecoder::default();
        assert_eq!(decoder.push(b"event: message\ndata: final"), Vec::new());
        assert_eq!(decoder.finish(), Some(("message".into(), "final".into())));
        assert_eq!(
            parse_generation_response(
                Protocol::Responses,
                r#"{"output":[{"content":[{"type":"output_text","text":"Done"}]}]}"#
            )
            .unwrap(),
            "Done"
        );
        assert!(
            parse_generation_response(
                Protocol::ChatCompletions,
                r#"{"error":{"message":"bad key"}}"#
            )
            .unwrap_err()
            .contains("bad key")
        );
    }

    #[test]
    fn generation_requests_keep_session_history_and_protocol_specific_stream_fields() {
        let messages = vec![
            GenerationMessage {
                role: "user".into(),
                text: "first turn".into(),
                attachments: vec![],
            },
            GenerationMessage {
                role: "assistant".into(),
                text: "reply".into(),
                attachments: vec![],
            },
            GenerationMessage {
                role: "user".into(),
                text: "second turn".into(),
                attachments: vec![],
            },
        ];
        let chat = build_generation_request(
            Protocol::ChatCompletions,
            "https://example.com/gateway/v1/chat/completions?tenant=one",
            "gpt-test",
            &messages,
            "High",
            true,
        )
        .unwrap();
        assert_eq!(chat.url.path(), "/gateway/v1/chat/completions");
        assert_eq!(chat.url.query(), Some("tenant=one"));
        assert_eq!(chat.body["messages"].as_array().unwrap().len(), 3);
        assert_eq!(chat.body["messages"][1]["role"], "assistant");
        assert_eq!(chat.body["reasoning_effort"], "high");
        assert_eq!(chat.body["stream"], true);
        assert_eq!(chat.body["stream_options"]["include_usage"], true);
        let responses = build_generation_request(
            Protocol::Responses,
            "https://example.com/v1",
            "gpt-test",
            &messages,
            "XHigh",
            true,
        )
        .unwrap();
        assert_eq!(responses.url.path(), "/v1/responses");
        assert_eq!(responses.body["input"].as_array().unwrap().len(), 3);
        assert_eq!(responses.body["reasoning"]["effort"], "xhigh");
        let anthropic = build_generation_request(
            Protocol::Anthropic,
            "https://example.com",
            "claude-test",
            &messages,
            "Medium",
            false,
        )
        .unwrap();
        assert_eq!(anthropic.url.path(), "/v1/messages");
        assert_eq!(anthropic.body["max_tokens"], 8192);
        assert_eq!(anthropic.body["thinking"]["budget_tokens"], 4096);
        assert_eq!(anthropic.body["messages"].as_array().unwrap().len(), 3);
        let gemini = build_generation_request(
            Protocol::Gemini,
            "https://example.com/gateway/v1beta?tenant=one",
            "gemini-test",
            &messages,
            "Low",
            true,
        )
        .unwrap();
        assert_eq!(
            gemini.url.path(),
            "/gateway/v1beta/models/gemini-test:streamGenerateContent"
        );
        assert_eq!(gemini.url.query(), Some("tenant=one&alt=sse"));
        assert_eq!(gemini.body["contents"][1]["role"], "model");
        assert_eq!(
            gemini.body["generationConfig"]["thinkingConfig"]["thinkingBudget"],
            1024
        );
        let interactions = build_generation_request(
            Protocol::GeminiInteractions,
            "https://example.com/gateway/interactions",
            "gemini-test",
            &messages,
            "High",
            true,
        )
        .unwrap();
        assert_eq!(interactions.url.path(), "/gateway/interactions");
        assert_eq!(interactions.body["store"], false);
        assert_eq!(interactions.body["stream"], true);
        assert_eq!(interactions.body["input"][1]["type"], "model_output");
        assert!(
            build_generation_request(
                Protocol::MinimaxVideo,
                "https://example.com",
                "video",
                &messages,
                "Low",
                true
            )
            .is_err()
        );
    }

    #[test]
    fn generation_headers_apply_protocol_auth_and_provider_headers() {
        use reqwest::header::{AUTHORIZATION, HeaderValue};
        let mut provider: Provider = serde_json::from_value(provider_json()).unwrap();
        let key = ApiKey {
            name: "Primary".into(),
            value: "private-key".into(),
            enabled: true,
            model_cache: None,
        };
        let headers = generation_headers(
            Protocol::ChatCompletions,
            &provider,
            &key,
            "application/json",
        )
        .unwrap();
        assert_eq!(headers.get(AUTHORIZATION).unwrap(), "Bearer private-key");
        assert!(headers.get(AUTHORIZATION).unwrap().is_sensitive());
        provider.protocol = Protocol::Anthropic;
        let headers =
            generation_headers(Protocol::Anthropic, &provider, &key, "application/json").unwrap();
        assert_eq!(headers.get("x-api-key").unwrap(), "private-key");
        assert_eq!(headers.get("anthropic-version").unwrap(), "2023-06-01");
        provider.protocol = Protocol::Gemini;
        let headers =
            generation_headers(Protocol::Gemini, &provider, &key, "application/json").unwrap();
        assert_eq!(headers.get("x-goog-api-key").unwrap(), "private-key");
        provider.headers.push(Header {
            name: "X-Workspace".into(),
            value: "studio".into(),
        });
        let headers = generation_headers(
            Protocol::GeminiInteractions,
            &provider,
            &key,
            "text/event-stream",
        )
        .unwrap();
        assert_eq!(
            headers.get("x-workspace").unwrap(),
            &HeaderValue::from_static("studio")
        );
        assert_eq!(headers.get("x-goog-api-key").unwrap(), "private-key");
    }

    #[test]
    fn generation_sse_decoder_accepts_crlf_frames() {
        let mut decoder = SseDecoder::default();
        let frames = decoder.push(b"event: message\r\ndata: {\"delta\":\"ok\"}\r\n\r\n");
        assert_eq!(
            frames,
            vec![("message".into(), "{\"delta\":\"ok\"}".into())]
        );
    }

    #[test]
    fn generation_cancellation_is_scoped_to_exact_request_and_handles_early_stop() {
        let (a, _) = register_generation("test-conv", "request-a").unwrap();
        let (b, _) = register_generation("test-conv", "request-b").unwrap();
        stop_generation("test-conv", "request-a");
        assert!(a.is_aborted());
        assert!(!b.is_aborted());
        stop_generation("early-conv", "early-request");
        assert!(register_generation("early-conv", "early-request").is_err());
        finish_generation("test-conv", "request-a");
        finish_generation("test-conv", "request-b");
    }

    #[test]
    fn generation_request_serializes_image_attachments_per_protocol() {
        let messages: Vec<GenerationMessage> = serde_json::from_value(json!([
            {"role":"user","text":"look","attachments":[{"name":"screen.png","mime":"image/png","data":"aGVsbG8="}]}
        ])).unwrap();
        let chat = build_generation_request(
            Protocol::ChatCompletions,
            "https://example.com/v1",
            "vision",
            &messages,
            "None",
            true,
        )
        .unwrap();
        assert_eq!(
            chat.body["messages"][0]["content"][1]["image_url"]["url"],
            "data:image/png;base64,aGVsbG8="
        );
        let response = build_generation_request(
            Protocol::Responses,
            "https://example.com/v1",
            "vision",
            &messages,
            "None",
            false,
        )
        .unwrap();
        assert_eq!(
            response.body["input"][0]["content"][1]["type"],
            "input_image"
        );
        let claude = build_generation_request(
            Protocol::Anthropic,
            "https://example.com",
            "claude",
            &messages,
            "None",
            true,
        )
        .unwrap();
        assert_eq!(
            claude.body["messages"][0]["content"][1]["source"]["data"],
            "aGVsbG8="
        );
        let gemini = build_generation_request(
            Protocol::Gemini,
            "https://example.com/v1beta",
            "vision",
            &messages,
            "None",
            true,
        )
        .unwrap();
        assert_eq!(
            gemini.body["contents"][0]["parts"][1]["inlineData"]["mimeType"],
            "image/png"
        );
    }
    fn fixture_response(
        content_type: &str,
        body: &'static [u8],
    ) -> (String, std::thread::JoinHandle<()>) {
        use std::io::{BufRead, BufReader, Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/chat", listener.local_addr().unwrap());
        let content_type = content_type.to_owned();
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut reader = BufReader::new(socket.try_clone().unwrap());
            let mut length = 0;
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                if line == "\r\n" {
                    break;
                }
                if let Some(value) = line.to_ascii_lowercase().strip_prefix("content-length:") {
                    length = value.trim().parse().unwrap();
                }
            }
            let mut request = vec![0; length];
            reader.read_exact(&mut request).unwrap();
            write!(socket, "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len()).unwrap();
            socket.write_all(body).unwrap();
        });
        (url, server)
    }

    #[test]
    fn generation_http_transport_handles_streaming_and_non_streaming_on_real_sockets() {
        for (streaming, content_type, body) in [
            (true, "text/event-stream", b"data: {\"choices\":[{\"delta\":{\"content\":\"first\"}}]}\r\n\r\ndata: [DONE]\r\n\r\n".as_slice()),
            (false, "application/json", b"{\"choices\":[{\"message\":{\"content\":\"whole\"}}]}".as_slice()),
        ] {
            let (url, server) = fixture_response(content_type, body);
            let events = std::sync::Arc::new(std::sync::Mutex::new(Vec::<Value>::new()));
            let received = events.clone();
            let channel = tauri::ipc::Channel::<GenerationEvent>::new(move |body| {
                if let tauri::ipc::InvokeResponseBody::Json(text) = body {
                    received.lock().unwrap().push(serde_json::from_str(&text).unwrap());
                }
                Ok(())
            });
            tauri::async_runtime::block_on(async {
                let response = generation_client().unwrap().post(url).json(&json!({"stream":streaming})).send().await.unwrap();
                consume_generation_response(response, Protocol::ChatCompletions, streaming, &channel, "chat-fixture", "request-fixture").await.unwrap();
            });
            server.join().unwrap();
            let values = events.lock().unwrap();
            assert_eq!(values[0]["kind"], "connected");
            assert_eq!(values[1]["delta"], if streaming { "first" } else { "whole" });
            assert_eq!(values[0]["conversationId"], "chat-fixture");
            assert_eq!(values[2]["kind"], "done");
        }
    }

    #[test]
    fn generation_http_transport_keeps_partial_text_and_rejects_missing_completion() {
        let (url, server) = fixture_response(
            "text/event-stream",
            b"data: {\"choices\":[{\"delta\":{\"content\":\"partial\"}}]}\n\n",
        );
        let events = std::sync::Arc::new(std::sync::Mutex::new(Vec::<Value>::new()));
        let received = events.clone();
        let channel = tauri::ipc::Channel::<GenerationEvent>::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(text) = body {
                received
                    .lock()
                    .unwrap()
                    .push(serde_json::from_str(&text).unwrap());
            }
            Ok(())
        });
        let result = tauri::async_runtime::block_on(async {
            let response = generation_client().unwrap().post(url).send().await.unwrap();
            consume_generation_response(
                response,
                Protocol::ChatCompletions,
                true,
                &channel,
                "chat",
                "request",
            )
            .await
        });
        server.join().unwrap();
        assert!(result.unwrap_err().contains("completion"));
        assert_eq!(events.lock().unwrap()[1]["delta"], "partial");
    }
    #[test]
    fn generation_completion_errors_are_not_saved_as_success() {
        assert!(
            parse_generation_chunk(
                Protocol::Responses,
                "response.failed",
                r#"{"response":{"error":{"message":"context full"}}}"#
            )
            .is_err()
        );
        assert!(
            parse_generation_chunk(
                Protocol::Responses,
                "response.incomplete",
                r#"{"response":{"incomplete_details":{"reason":"max_output_tokens"}}}"#
            )
            .is_err()
        );
        assert!(
            parse_generation_chunk(
                Protocol::Gemini,
                "message",
                r#"{"candidates":[{"finishReason":"SAFETY"}]}"#
            )
            .is_err()
        );
        assert!(
            parse_generation_chunk(
                Protocol::GeminiInteractions,
                "interaction.failed",
                r#"{"interaction":{"error":{"message":"failed"}}}"#
            )
            .is_err()
        );
    }
    #[test]
    fn generation_non_stream_and_json_fallback_retain_complete_text() {
        let (url, server) = fixture_response(
            "text/plain",
            b"{\"choices\":[{\"message\":{\"content\":\"json fallback\"}}]}",
        );
        let events = std::sync::Arc::new(std::sync::Mutex::new(Vec::<Value>::new()));
        let got = events.clone();
        let channel = tauri::ipc::Channel::<GenerationEvent>::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(text) = body {
                got.lock()
                    .unwrap()
                    .push(serde_json::from_str(&text).unwrap());
            }
            Ok(())
        });
        tauri::async_runtime::block_on(async {
            let response = generation_client().unwrap().post(url).send().await.unwrap();
            consume_generation_response(
                response,
                Protocol::ChatCompletions,
                true,
                &channel,
                "chat",
                "request",
            )
            .await
            .unwrap();
        });
        server.join().unwrap();
        assert_eq!(events.lock().unwrap()[1]["delta"], "json fallback");
    }
    #[test]
    fn generation_reasoning_respects_current_model_protocol_constraints() {
        let m = vec![GenerationMessage {
            role: "user".into(),
            text: "hi".into(),
            attachments: vec![],
        }];
        let r = build_generation_request(
            Protocol::Anthropic,
            "https://example.com",
            "claude-opus-4-7",
            &m,
            "High",
            true,
        )
        .unwrap();
        assert_eq!(r.body["thinking"]["type"], "adaptive");
        assert_eq!(r.body["output_config"]["effort"], "high");
        let r = build_generation_request(
            Protocol::Gemini,
            "https://example.com/v1beta",
            "gemini-3-pro-preview",
            &m,
            "Medium",
            true,
        )
        .unwrap();
        assert_eq!(
            r.body["generationConfig"]["thinkingConfig"]["thinkingLevel"],
            "HIGH"
        );
        let r = build_generation_request(
            Protocol::Gemini,
            "https://example.com/v1beta",
            "gemini-2.5-pro",
            &m,
            "None",
            true,
        )
        .unwrap();
        assert_eq!(
            r.body["generationConfig"]["thinkingConfig"]["thinkingBudget"],
            128
        );
        let r = build_generation_request(
            Protocol::GeminiInteractions,
            "https://example.com/v1beta",
            "gemini-3-flash",
            &m,
            "XHigh",
            true,
        )
        .unwrap();
        assert_eq!(r.body["generation_config"]["thinking_level"], "high");
        let r = build_generation_request(
            Protocol::ChatCompletions,
            "https://example.com/v1",
            "gpt-test",
            &m,
            "Max",
            true,
        )
        .unwrap();
        assert_eq!(r.body["reasoning_effort"], "max");
    }
    #[test]
    fn generation_first_delta_is_delivered_before_the_server_finishes() {
        use std::io::{BufRead, BufReader, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/chat", listener.local_addr().unwrap());
        let (release, gate) = std::sync::mpsc::channel();
        let server = std::thread::spawn(move || {
            let (mut socket, _) = listener.accept().unwrap();
            socket
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            let mut reader = BufReader::new(socket.try_clone().unwrap());
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                if line == "\r\n" {
                    break;
                }
            }
            let first = b"data: {\"choices\":[{\"delta\":{\"content\":\"early\"}}]}\n\n";
            let last = b"data: [DONE]\n\n";
            write!(socket, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", first.len() + last.len()).unwrap();
            socket.write_all(first).unwrap();
            socket.flush().unwrap();
            gate.recv_timeout(Duration::from_secs(5))
                .expect("first delta was buffered until EOF");
            socket.write_all(last).unwrap();
        });
        let first_received = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let saw_first = first_received.clone();
        let channel = tauri::ipc::Channel::<GenerationEvent>::new(move |body| {
            if let tauri::ipc::InvokeResponseBody::Json(text) = body {
                let value: Value = serde_json::from_str(&text).unwrap();
                if value["delta"] == "early" {
                    saw_first.store(true, std::sync::atomic::Ordering::SeqCst);
                    release.send(()).unwrap();
                }
            }
            Ok(())
        });
        tauri::async_runtime::block_on(async {
            let response = generation_client().unwrap().get(url).send().await.unwrap();
            consume_generation_response(
                response,
                Protocol::ChatCompletions,
                true,
                &channel,
                "chat",
                "request",
            )
            .await
            .unwrap();
        });
        server.join().unwrap();
        assert!(first_received.load(std::sync::atomic::Ordering::SeqCst));
    }
    #[test]
    fn response_streaming_mode_follows_response_content_type_not_a_user_toggle() {
        assert_eq!(
            detect_response_format(false, Some("text/event-stream"), b""),
            ResponseFormat::Json
        );
        assert_eq!(
            detect_response_format(true, Some("application/json; charset=utf-8"), b"data: x\n"),
            ResponseFormat::Json
        );
        assert_eq!(
            detect_response_format(true, None, b"data: x\n"),
            ResponseFormat::Sse
        );
        assert_eq!(
            detect_response_format(true, Some("text/plain"), b"event: message\n"),
            ResponseFormat::Sse
        );
        assert_eq!(
            detect_response_format(true, None, b"{\"choices\":[]}"),
            ResponseFormat::Json
        );
    }

    #[test]
    fn response_format_detection_uses_headers_then_body_signature() {
        assert_eq!(
            detect_response_format(false, None, b"data: x\n"),
            ResponseFormat::Json
        );
        assert_eq!(
            detect_response_format(true, Some("application/json; charset=utf-8"), b"data: x\n"),
            ResponseFormat::Json
        );
        assert_eq!(
            detect_response_format(true, Some("text/event-stream; charset=utf-8"), b"{}"),
            ResponseFormat::Sse
        );
        assert_eq!(
            detect_response_format(true, None, b"data: x\n"),
            ResponseFormat::Sse
        );
        assert_eq!(
            detect_response_format(true, Some("text/plain"), b"event: message\n"),
            ResponseFormat::Sse
        );
        assert_eq!(
            detect_response_format(true, None, b"{\"choices\":[]}"),
            ResponseFormat::Json
        );
    }

    #[test]
    fn generation_omits_reasoning_fields_for_models_without_reasoning_capability() {
        let messages = vec![GenerationMessage {
            role: "user".into(),
            text: "hello".into(),
            attachments: vec![],
        }];
        let chat = build_generation_request_with_capability(
            Protocol::ChatCompletions,
            "https://example.com/v1",
            "gpt-4o",
            &messages,
            "Medium",
            false,
            false,
        )
        .unwrap();
        assert!(chat.body.get("reasoning_effort").is_none());
        let responses = build_generation_request_with_capability(
            Protocol::Responses,
            "https://example.com/v1",
            "gpt-4o",
            &messages,
            "High",
            false,
            false,
        )
        .unwrap();
        assert!(responses.body.get("reasoning").is_none());
        let anthropic = build_generation_request_with_capability(
            Protocol::Anthropic,
            "https://example.com",
            "claude-3-5-sonnet",
            &messages,
            "Medium",
            false,
            false,
        )
        .unwrap();
        assert!(anthropic.body.get("thinking").is_none());
        let capable = build_generation_request_with_capability(
            Protocol::ChatCompletions,
            "https://example.com/v1",
            "gpt-5",
            &messages,
            "High",
            false,
            true,
        )
        .unwrap();
        assert_eq!(capable.body["reasoning_effort"], "high");
    }
    #[test]
    fn unsupported_models_do_not_receive_reasoning_request_fields() {
        let messages = vec![GenerationMessage {role:"user".into(),text:"hi".into(),attachments:vec![]}];
        let chat = build_generation_request_with_capability(Protocol::ChatCompletions,"https://example.com/v1","gpt-4o",&messages,"Medium",false,false).unwrap();
        assert!(chat.body.get("reasoning_effort").is_none());
        let responses = build_generation_request_with_capability(Protocol::Responses,"https://example.com/v1","gpt-4o",&messages,"High",false,false).unwrap();
        assert!(responses.body.get("reasoning").is_none());
        let anthropic = build_generation_request_with_capability(Protocol::Anthropic,"https://example.com","claude-3-5-sonnet",&messages,"Medium",false,false).unwrap();
        assert!(anthropic.body.get("thinking").is_none());
        let gemini = build_generation_request_with_capability(Protocol::Gemini,"https://example.com/v1beta","gemini-2.0-flash",&messages,"High",false,false).unwrap();
        assert!(gemini.body.get("generationConfig").is_none());
        let capable = build_generation_request_with_capability(Protocol::ChatCompletions,"https://example.com/v1","gpt-5",&messages,"High",false,true).unwrap();
        assert_eq!(capable.body["reasoning_effort"],"high");
    }

}
