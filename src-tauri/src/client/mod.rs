//! `HermesClient`: the one place the overlay talks to Hermes.
//!
//! - **Transport:** the dashboard server (`hermes serve`, default port 9119) for
//!   all chat: REST for lists and history, one WebSocket (`/api/ws`) for sends,
//!   the reply stream, stop, approvals, clarify and other devices' live turns.
//! - **Auth:** the app's own dashboard login (R-KB-05 tokens or the basic-login
//!   cookie) from its keyring. No per-bot API key. A 401 refreshes once.
//! - **Profiles:** one server for every bot. REST takes `?profile=`, RPC a
//!   `profile` param (`session.create`, `session.resume`, `session.list`, `complete.slash`).
//! - **Paths:** [`endpoints`]. **Socket and backoff:** [`ws`]. **Event mapping:** [`turn`].
//! - The old gateway API is not used for chat. See REQUIREMENTS R-CL-01.

pub mod attach;
pub mod endpoints;
pub mod kanban;
pub mod turn;
pub mod ws;

use crate::hermes::{
    self, CatalogFetch, ClarifyOutcome, CronList, HermesError, MessagePage, OverlayCommand,
    SessionSummary, StopOutcome, SteerOutcome, TurnEvent, UiMessage,
};
use kanban::KanbanSecrets;
use endpoints::{event, query, rest, rpc};
use reqwest::header::{AUTHORIZATION, COOKIE};
use reqwest::{Client, Method};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, Weak};
use std::time::Duration;
use turn::{Step, TurnMapper};
use ws::{WsEvent, WsHub};

const RPC_WAIT: Duration = Duration::from_secs(30);
/// One attachment upload (up to 10 MB of base64 over the shared socket).
const ATTACH_WAIT: Duration = Duration::from_secs(120);
const REST_WAIT: Duration = Duration::from_secs(20);
/// REST `GET /api/sessions` caps `limit` at 100 on 0.22.5.
const LIST_LIMIT: &str = "100";

/// One `GET /api/sessions/{id}`.
#[derive(Debug, Clone, PartialEq)]
pub enum SessionGet {
    Found(SessionSummary),
    /// The server said this id does not exist (HTTP 404).
    Missing,
}

/// What to do with a pin after a by-id fetch. A transport or other error
/// retries; only a definitive miss or an archived row unpins.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PinRestore {
    Show,
    Unpin,
    Retry,
}

pub fn pin_restore_from(result: &Result<SessionGet, HermesError>) -> PinRestore {
    match result {
        Ok(SessionGet::Missing) => PinRestore::Unpin,
        Ok(SessionGet::Found(session)) if session.archived => PinRestore::Unpin,
        Ok(SessionGet::Found(_)) => PinRestore::Show,
        Err(_) => PinRestore::Retry,
    }
}

/// List-seed retry. 1s, 2s, 4s, 8s, 16s, then 30s.
pub fn seed_backoff_ms(attempt: u32) -> u64 {
    let shift = u32::min(attempt, 5);
    1000u64.saturating_mul(1u64 << shift).min(30_000)
}

/// Another device's turn on a session the overlay shows (R-CL-03).
#[derive(Debug, Clone, PartialEq)]
pub enum RemoteTurn {
    Start,
    Delta(String),
    Done,
}

pub type RemoteSink = Arc<dyn Fn(&str, &str, RemoteTurn) + Send + Sync>;
pub type SecretStore = Arc<dyn Fn(&KanbanSecrets) + Send + Sync>;
pub type SecretLoad = Arc<dyn Fn() -> KanbanSecrets + Send + Sync>;

#[derive(Debug, Clone)]
struct RunInfo {
    profile: String,
    live: String,
    done: bool,
}

pub struct HermesClient {
    http: Client,
    origin: Mutex<String>,
    secrets: Mutex<Option<KanbanSecrets>>,
    load: SecretLoad,
    store: SecretStore,
    ws: WsHub,
    /// (profile, stored id) → (socket generation, live sid).
    live: Mutex<HashMap<(String, String), (u64, String)>>,
    /// live sid → (profile, stored id), for sessions shown in a panel.
    watched: Mutex<HashMap<String, (String, String)>>,
    /// live sids with an own send in flight.
    own: Mutex<HashSet<String>>,
    runs: Mutex<HashMap<String, RunInfo>>,
    remote: Mutex<Option<RemoteSink>>,
    watcher: AtomicBool,
    me: Weak<HermesClient>,
}

fn json_text(value: Option<&Value>) -> String {
    value.and_then(Value::as_str).unwrap_or("").trim().to_string()
}

/// Prefer a row that is already `waiting` when several live rows share the stored id.
fn live_row_for<'a>(rows: &'a [Value], stored: &str) -> Option<&'a Value> {
    let mut fallback = None;
    for row in rows {
        let key = json_text(row.get("session_key"));
        let id = json_text(row.get("id"));
        if key != stored && id != stored {
            continue;
        }
        if json_text(row.get("status")) == "waiting" {
            return Some(row);
        }
        if fallback.is_none() {
            fallback = Some(row);
        }
    }
    fallback
}

/// The live `(sid, status)` for a stored session in `session.active_list` rows.
fn live_run_in(rows: &[Value], stored: &str) -> Option<(String, String)> {
    let row = live_row_for(rows, stored)?;
    let live = json_text(row.get("id"));
    let status = json_text(row.get("status"));
    if live.is_empty() || !turn::session_run_is_live(&status) {
        return None;
    }
    Some((live, status))
}

impl HermesClient {
    pub fn new(http: Client, load: SecretLoad, store: SecretStore) -> Arc<Self> {
        Arc::new_cyclic(|weak: &Weak<HermesClient>| {
            let weak_me = weak.clone();
            let weak = weak.clone();
            let connect: ws::Connector = Arc::new(move || {
                let weak = weak.clone();
                Box::pin(async move {
                    let Some(client) = weak.upgrade() else {
                        return Err(HermesError::Protocol("client gone".into()));
                    };
                    client.ws_url().await
                })
            });
            HermesClient {
                http,
                origin: Mutex::new(String::new()),
                secrets: Mutex::new(None),
                load,
                store,
                ws: WsHub::new(connect),
                live: Mutex::new(HashMap::new()),
                watched: Mutex::new(HashMap::new()),
                own: Mutex::new(HashSet::new()),
                runs: Mutex::new(HashMap::new()),
                remote: Mutex::new(None),
                watcher: AtomicBool::new(false),
                me: weak_me,
            }
        })
    }

    // ---- configuration -------------------------------------------------

    /// Dashboard address from Settings. A change drops the socket.
    pub fn set_origin(&self, origin: &str) {
        let origin = origin.trim().trim_end_matches('/').to_string();
        let mut guard = self.origin.lock().unwrap_or_else(|e| e.into_inner());
        if *guard != origin {
            *guard = origin;
            drop(guard);
            self.live.lock().unwrap_or_else(|e| e.into_inner()).clear();
            self.ws.reset();
        }
    }

    pub fn origin(&self) -> String {
        self.origin.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// Re-read the login from the keyring (after sign-in or sign-out).
    pub fn reload_login(&self) {
        *self.secrets.lock().unwrap_or_else(|e| e.into_inner()) = None;
        self.ws.reset();
    }

    pub fn set_remote_sink(&self, sink: RemoteSink) {
        *self.remote.lock().unwrap_or_else(|e| e.into_inner()) = Some(sink);
    }

    /// Plain line when the socket is down, empty when up.
    pub fn link_hint(&self) -> String {
        if self.ws.generation() != 0 {
            String::new()
        } else {
            self.ws.down_reason()
        }
    }

    fn current_secrets(&self) -> KanbanSecrets {
        let mut guard = self.secrets.lock().unwrap_or_else(|e| e.into_inner());
        if guard.is_none() {
            *guard = Some((self.load)());
        }
        guard.clone().unwrap_or_default()
    }

    fn keep_secrets(&self, next: KanbanSecrets) {
        (self.store)(&next);
        *self.secrets.lock().unwrap_or_else(|e| e.into_inner()) = Some(next);
    }

    fn authed(&self, builder: reqwest::RequestBuilder, secrets: &KanbanSecrets) -> reqwest::RequestBuilder {
        let builder = builder.header("Accept", "application/json");
        if !secrets.access_token.trim().is_empty() {
            builder.header(AUTHORIZATION, format!("Bearer {}", secrets.access_token.trim()))
        } else if !secrets.session_cookie.trim().is_empty() {
            builder.header(COOKIE, secrets.session_cookie.trim().to_string())
        } else {
            builder
        }
    }

    /// One REST call with the login. A 401/403 renews once and retries.
    async fn rest(&self, method: Method, path: &str, body: Option<Value>, wait: Duration) -> Result<Value, HermesError> {
        let origin = self.origin();
        if origin.is_empty() {
            return Err(HermesError::Connect("未設定 Hermes Dashboard 地址".into()));
        }
        let url = format!("{origin}{path}");
        let mut secrets = self.current_secrets();
        let mut renewed = false;
        loop {
            let mut builder = self.http.request(method.clone(), &url).timeout(wait);
            if let Some(body) = &body {
                builder = builder.json(body);
            }
            let resp = match self.authed(builder, &secrets).send().await {
                Ok(resp) => resp,
                Err(err) => {
                    let err = hermes::map_reqwest_pub(err);
                    ws::debug(format!("hc-rest {path} send-failed"));
                    // R-CL-04: say the dashboard, never the old gateway port.
                    return Err(match err {
                        HermesError::Connect(_) => HermesError::Protocol(ws::DOWN_LINE.into()),
                        other => other,
                    });
                }
            };
            let status = resp.status().as_u16();
            if (status == 401 || status == 403) && !renewed {
                renewed = true;
                // A sign-in elsewhere may have stored newer tokens.
                let fresh = (self.load)();
                if fresh != secrets {
                    secrets = fresh;
                    *self.secrets.lock().unwrap_or_else(|e| e.into_inner()) = Some(secrets.clone());
                    continue;
                }
                if kanban::renew_login(&self.http, &origin, &mut secrets).await.unwrap_or(false) {
                    self.keep_secrets(secrets.clone());
                    continue;
                }
            }
            let text = resp.text().await.unwrap_or_default();
            if status == 401 || status == 403 {
                // R-CL-01: chat needs only the dashboard login, never a per-bot key.
                return Err(HermesError::Protocol(ws::LOGIN_LINE.into()));
            }
            if !(200..300).contains(&status) {
                return Err(HermesError::Http { status, body: hermes::clip(&text, 300) });
            }
            if text.trim().is_empty() {
                return Ok(Value::Null);
            }
            return serde_json::from_str(&text)
                .map_err(|err| HermesError::Protocol(format!("Dashboard 回應唔係 JSON：{err}")));
        }
    }

    async fn ws_url(&self) -> Result<String, HermesError> {
        let value = self.rest(Method::POST, rest::WS_TICKET, Some(json!({})), Duration::from_secs(10)).await?;
        let ticket = json_text(value.get("ticket"));
        if ticket.is_empty() {
            return Err(HermesError::Protocol("Dashboard 冇俾連線票".into()));
        }
        Ok(endpoints::ws_url(&self.origin(), &ticket))
    }

    async fn call(&self, method: &str, params: Value) -> Result<Value, HermesError> {
        self.ws.call(method, params, RPC_WAIT).await
    }

    // ---- health and profiles ---------------------------------------------

    /// `GET /api/health` → version line. No login needed.
    pub async fn probe(&self) -> Result<String, HermesError> {
        let value = self.rest(Method::GET, rest::HEALTH, None, Duration::from_secs(8)).await?;
        let version = json_text(value.get("displayVersion"));
        Ok(if version.is_empty() { json_text(value.get("version")) } else { version })
    }

    // ---- sessions ------------------------------------------------------

    pub async fn list_sessions(&self, profile: &str) -> Result<Vec<SessionSummary>, HermesError> {
        // Keep kanban and cron rows. Auto-spawn is filtered in the client (R-SO-06).
        // exclude_sources would hide them from the session menu (R-SO-10).
        let path = format!(
            "{}{}",
            rest::SESSIONS,
            query(profile, &[("limit", LIST_LIMIT), ("archived", "include"), ("order", "recent")])
        );
        let value = self.rest(Method::GET, &path, None, REST_WAIT).await?;
        Ok(hermes::parse_session_list(&value))
    }

    /// The list plus the exact-title Bot Chat lookup (`session.list {title}` finds hidden rows).
    pub async fn list_sessions_for_bot_chat(&self, profile: &str) -> Result<Vec<SessionSummary>, HermesError> {
        let sessions = self.list_sessions(profile).await?;
        let titled = self
            .call(rpc::SESSION_LIST, json!({"title": crate::config::BOT_CHAT_TITLE, "profile": profile}))
            .await;
        match titled {
            Ok(value) => {
                let mut rows = hermes::parse_session_list(&value);
                // RPC rows omit flags; keep the REST row when both have it.
                rows.retain(|row| !sessions.iter().any(|have| have.id == row.id));
                Ok(hermes::merge_sessions(sessions, rows))
            }
            Err(_) => Ok(sessions),
        }
    }

    /// `GET /api/sessions/{id}` for a pin the recent list did not include.
    /// HTTP 404 is [`SessionGet::Missing`]. Any other failure stays an error
    /// so the caller can keep the pin and retry. The body is not logged here.
    pub async fn get_session(&self, profile: &str, session_id: &str) -> Result<SessionGet, HermesError> {
        let id = session_id.trim();
        if id.is_empty() {
            return Err(HermesError::Protocol("未有 session".into()));
        }
        let path = format!("{}{}", rest::session(id), query(profile, &[]));
        match self.rest(Method::GET, &path, None, REST_WAIT).await {
            Ok(value) => match hermes::parse_session_value(&value) {
                Some(session) => Ok(SessionGet::Found(session)),
                None => Err(HermesError::Protocol("session 回應冇 id".into())),
            },
            Err(HermesError::Http { status: 404, .. }) => Ok(SessionGet::Missing),
            Err(err) => Err(err),
        }
    }

    /// R-PL-10: the text of one plan file, `GET /api/fs/read-text?path=` (read only).
    /// Only an absolute `.hermes/plans/*.md` path is asked for. A truncated or binary
    /// answer is a failure. The body is never logged. `profile` stays off the query:
    /// the path is already absolute on this server, and history's read uses the same URL.
    pub async fn read_plan_text(&self, path: &str) -> Result<String, HermesError> {
        if !hermes::is_readable_plan_path(path) {
            return Err(HermesError::Protocol("唔係計劃檔路徑".into()));
        }
        let url_path = format!("{}{}", rest::FS_READ_TEXT, query("", &[("path", path.trim())]));
        let value = self.rest(Method::GET, &url_path, None, REST_WAIT).await?;
        plan_text_from_value(&value)
    }

    pub async fn ensure_bot_chat(&self, profile: &str) -> Result<hermes::BotChatPick, HermesError> {
        let sessions = self.list_sessions_for_bot_chat(profile).await?;
        if let Some(found) = hermes::canonical_bot_chat(&sessions) {
            return Ok(hermes::BotChatPick::from_session(found));
        }
        // R-CL-07: the dashboard keeps no Bot Chat of its own, so the first
        // send of a profile without one makes it (never on startup or open).
        let id = self.create_session(profile, Some(crate::config::BOT_CHAT_TITLE)).await?;
        Ok(hermes::BotChatPick {
            id,
            source: String::new(),
            read_only: false,
            read_only_reason: String::new(),
        })
    }

    pub async fn fetch_message_page(&self, profile: &str, session_id: &str, offset: u64, limit: u64) -> Result<MessagePage, HermesError> {
        let limit = limit.clamp(1, 500).to_string();
        let offset = offset.to_string();
        let path = format!(
            "{}{}",
            rest::session_messages(session_id),
            query(profile, &[("order", "oldest"), ("limit", &limit), ("offset", &offset), ("inline_images", "false")])
        );
        let value = self.rest(Method::GET, &path, None, Duration::from_secs(30)).await?;
        Ok(hermes::message_page_from(&value))
    }

    pub async fn fetch_messages(&self, profile: &str, session_id: &str) -> Result<Vec<UiMessage>, HermesError> {
        Ok(self.fetch_message_page(profile, session_id, 0, 500).await?.messages)
    }

    pub async fn fetch_counted_messages(&self, profile: &str, session_id: &str, count: Option<u64>) -> Result<Vec<UiMessage>, HermesError> {
        let mut out = Vec::new();
        for (offset, limit) in hermes::transcript_windows(count) {
            let page = self.fetch_message_page(profile, session_id, offset, limit).await?;
            if page.returned == 0 {
                break;
            }
            out.extend(page.messages);
        }
        Ok(out)
    }

    /// Newest rows, for the R-ST-05 check (latest first page).
    pub async fn fetch_latest_rows(&self, profile: &str, session_id: &str, limit: u64) -> Result<Vec<Value>, HermesError> {
        let limit = limit.to_string();
        let path = format!(
            "{}{}",
            rest::session_messages(session_id),
            query(profile, &[("order", "latest"), ("limit", &limit), ("inline_images", "false")])
        );
        let value = self.rest(Method::GET, &path, None, REST_WAIT).await?;
        Ok(value.get("messages").and_then(Value::as_array).cloned().unwrap_or_default())
    }

    /// `session.create {profile, title}` → the stored id. The new chat is live on our socket.
    pub async fn create_session(&self, profile: &str, title: Option<&str>) -> Result<String, HermesError> {
        let mut params = json!({"profile": profile});
        if let Some(title) = title.map(str::trim).filter(|t| !t.is_empty()) {
            params["title"] = json!(title);
        }
        let value = self.call(rpc::SESSION_CREATE, params).await?;
        let live = json_text(value.get("session_id"));
        let stored = json_text(value.get("stored_session_id"));
        if stored.is_empty() {
            return Err(HermesError::Protocol("開新對話冇回 id".into()));
        }
        if !live.is_empty() {
            self.remember_live(profile, &stored, &live);
        }
        Ok(stored)
    }

    /// Branch a stored chat (`session.branch_stored`). Its params are
    /// `extra="forbid"` with no `title` (0.22.5 contracts/sessions.py), so a
    /// title goes on afterwards with `session.title` on the new live session.
    pub async fn fork_session(&self, profile: &str, session_id: &str, title: &str) -> Result<String, HermesError> {
        let params = json!({"profile": profile, "parent_session_id": session_id});
        let value = self.call(rpc::SESSION_BRANCH, params).await.map_err(not_found)?;
        let stored = json_text(value.get("stored_session_id"));
        if stored.is_empty() {
            return Err(HermesError::Protocol("分支回應冇 id".into()));
        }
        let live = json_text(value.get("session_id"));
        if !live.is_empty() {
            self.remember_live(profile, &stored, &live);
        }
        if !title.trim().is_empty() {
            self.patch_session_title(profile, &stored, title.trim()).await?;
        }
        Ok(stored)
    }

    /// `/title` (`session.title` on the live session). REST `PATCH /api/sessions/{id}`
    /// needs a revision fence on 0.22.5 (409 `client_upgrade_required` without one).
    pub async fn patch_session_title(&self, profile: &str, session_id: &str, title: &str) -> Result<(), HermesError> {
        let live = self.attach(profile, session_id).await.map_err(not_found)?;
        self.call(rpc::SESSION_TITLE, json!({"session_id": live, "title": title, "profile": profile}))
            .await
            .map(|_| ())
            .map_err(not_found)
    }

    /// Archive (`session.archive`, takes the stored id; Desktop PATCH parity).
    pub async fn patch_session_archived(&self, profile: &str, session_id: &str) -> Result<(), HermesError> {
        self.call(rpc::SESSION_ARCHIVE, json!({"session_id": session_id, "archived": true, "profile": profile}))
            .await
            .map(|_| ())
            .map_err(not_found)
    }

    fn remember_live(&self, profile: &str, stored: &str, live: &str) {
        let gen = self.ws.generation();
        self.live
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert((profile.to_string(), stored.to_string()), (gen, live.to_string()));
    }

    /// Attach to a stored chat (`session.resume`) → live sid on this socket.
    /// Several clients (phone, Desktop, overlay) attach to one live session.
    pub async fn attach(&self, profile: &str, stored: &str) -> Result<String, HermesError> {
        let gen = self.ws.wait_up(Duration::from_secs(10)).await?;
        let key = (profile.to_string(), stored.to_string());
        if let Some((have_gen, live)) = self.live.lock().unwrap_or_else(|e| e.into_inner()).get(&key) {
            if *have_gen == gen {
                return Ok(live.clone());
            }
        }
        let value = self
            .call(rpc::SESSION_RESUME, json!({"session_id": stored, "profile": profile}))
            .await?;
        let live = json_text(value.get("session_id"));
        if live.is_empty() {
            return Err(HermesError::Protocol("接唔上對話".into()));
        }
        self.remember_live(profile, stored, &live);
        Ok(live)
    }

    /// Stage chat attachments on stored chat `stored` before the send (R-AT-02).
    /// Images: `image.attach_bytes`; other files: `file.attach` with a data URL.
    /// One failure unstages the images already queued (`image.detach`) and
    /// returns the server's reason, so the page keeps every chip and the text.
    pub async fn attach_files(
        &self,
        profile: &str,
        stored: &str,
        items: &[attach::AttachIn],
    ) -> Result<Vec<attach::AttachOut>, attach::AttachFailure> {
        attach::check_batch(items).map_err(|message| attach::AttachFailure { index: None, message })?;
        let live = self
            .attach(profile, stored)
            .await
            .map_err(|err| attach::AttachFailure { index: None, message: crate::hermes::explain(&err) })?;
        let mut done: Vec<attach::AttachOut> = Vec::with_capacity(items.len());
        for (index, item) in items.iter().enumerate() {
            let (method, params) = attach::attach_call(&live, item);
            let reply = self.ws.call(method, params, ATTACH_WAIT).await;
            let outcome = match reply {
                Ok(value) => attach::attach_result(item, &value),
                Err(HermesError::Http { status, body }) => Err(if body.trim().is_empty() {
                    format!("伺服器拒絕（{status}）")
                } else {
                    format!("伺服器拒絕（{status}）：{body}")
                }),
                Err(err) => Err(crate::hermes::explain(&err)),
            };
            match outcome {
                Ok(out) => {
                    ws::debug(format!("hc-attach ok kind={} bytes={}", out.kind, attach::decoded_len(&item.data)));
                    done.push(out);
                }
                Err(reason) => {
                    ws::debug(format!("hc-attach failed kind={} reason={reason}", item.kind));
                    self.detach_images(&live, &done).await;
                    return Err(attach::AttachFailure { index: Some(index), message: reason });
                }
            }
        }
        Ok(done)
    }

    /// Best effort: take staged images back off live session `live`.
    async fn detach_images(&self, live: &str, staged: &[attach::AttachOut]) {
        for out in staged.iter().filter(|out| out.kind == "image" && !out.path.is_empty()) {
            let _ = self.call(attach::IMAGE_DETACH, json!({"session_id": live, "path": out.path})).await;
        }
    }

    /// Keep `stored` attached so other devices' turns stream in (R-CL-03).
    pub async fn watch(&self, profile: &str, stored: &str) -> Result<(), HermesError> {
        self.start_watcher();
        let live = self.attach(profile, stored).await?;
        let mut watched = self.watched.lock().unwrap_or_else(|e| e.into_inner());
        watched.retain(|_, (p, _)| p != profile);
        watched.insert(live, (profile.to_string(), stored.to_string()));
        Ok(())
    }

    fn start_watcher(&self) {
        if self.watcher.swap(true, Ordering::AcqRel) {
            return;
        }
        let mut rx = self.ws.subscribe();
        let watched = self.watched_handle();
        tauri::async_runtime::spawn(async move {
            let mut in_turn: HashSet<String> = HashSet::new();
            loop {
                let item = match rx.recv().await {
                    Ok(item) => item,
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(_) => break,
                };
                let Some(client) = watched.upgrade() else { break };
                match item {
                    WsEvent::Link { up: false } => {
                        client.watched.lock().unwrap_or_else(|e| e.into_inner()).clear();
                        in_turn.clear();
                    }
                    WsEvent::Event { kind, session_id, payload } => {
                        let target = client.watched.lock().unwrap_or_else(|e| e.into_inner()).get(&session_id).cloned();
                        let Some((profile, stored)) = target else { continue };
                        if client.own.lock().unwrap_or_else(|e| e.into_inner()).contains(&session_id) {
                            in_turn.remove(&session_id);
                            continue;
                        }
                        let sink = client.remote.lock().unwrap_or_else(|e| e.into_inner()).clone();
                        let Some(sink) = sink else { continue };
                        match kind.as_str() {
                            event::MESSAGE_START => {
                                in_turn.insert(session_id.clone());
                                sink(&profile, &stored, RemoteTurn::Start);
                            }
                            event::MESSAGE_DELTA => {
                                if in_turn.insert(session_id.clone()) {
                                    sink(&profile, &stored, RemoteTurn::Start);
                                }
                                let text = json_text(payload.get("text"));
                                let raw = payload.get("text").and_then(Value::as_str).unwrap_or("");
                                if !text.is_empty() {
                                    sink(&profile, &stored, RemoteTurn::Delta(raw.to_string()));
                                }
                            }
                            event::MESSAGE_COMPLETE | event::ERROR => {
                                if in_turn.remove(&session_id) {
                                    sink(&profile, &stored, RemoteTurn::Done);
                                }
                            }
                            _ => {}
                        }
                    }
                    _ => {}
                }
            }
        });
    }

    fn watched_handle(&self) -> Weak<HermesClient> {
        self.me.clone()
    }

    // ---- turns -----------------------------------------------------------

    /// Send `text` into stored chat `session_id` and stream the reply as [`TurnEvent`]s.
    /// `hint`: say 「手機嗰邊行緊，排緊隊」 when the send waits behind another client.
    /// Returns the stored id the turn landed in.
    pub async fn stream_turn_watched<F>(
        &self,
        profile: &str,
        session_id: &str,
        text: &str,
        stop: &AtomicBool,
        stop_requested: &AtomicBool,
        hint: bool,
        mut on_event: F,
    ) -> Result<String, HermesError>
    where
        F: FnMut(TurnEvent),
    {
        let mut rx = self.ws.subscribe();
        let live = self.attach(profile, session_id).await.map_err(|err| {
            ws::debug(format!("hc-turn attach-failed {err:?}"));
            err
        })?;
        // Slash commands: prompt.submit would hand them to the model as text.
        let mut text = text.to_string();
        match turn::classify_slash(&text) {
            turn::Slash::Plain => {}
            turn::Slash::Btw(question) => {
                return self.side_question(&mut rx, &live, &question, stop, &mut on_event).await.map(|_| session_id.to_string());
            }
            turn::Slash::Command { name, arg } => {
                match self.dispatch_slash(&live, &name, &arg, &text).await? {
                    turn::Dispatched::Send { message, display } => {
                        // `message` is the model-facing skill/plan body. Submit it
                        // unchanged. Compose-mode wrapping already ran on the typed
                        // line in the page; wrapping this body (it does not start
                        // with `/`) would prefix `/plan` a second time.
                        if let Some(shown) = turn::bubble_override(&display) {
                            on_event(TurnEvent::UserShown(shown));
                        }
                        text = message;
                    }
                    turn::Dispatched::Show(shown) => {
                        let run_id = turn::run_id_for(&live, &format!("cmd{}", self.cmd_seq()));
                        on_event(TurnEvent::Started { run_id: run_id.clone() });
                        on_event(TurnEvent::Delta(shown));
                        on_event(TurnEvent::Finished { outcome: "completed".into(), detail: String::new(), run_id });
                        return Ok(session_id.to_string());
                    }
                }
            }
        }
        let text = text.as_str();
        // `queued: true`: a send while another device's turn runs waits in line
        // instead of redirecting that turn (display.busy_input_mode = interrupt).
        let accepted = self
            .call(rpc::PROMPT_SUBMIT, json!({"session_id": live, "text": text, "queued": true}))
            .await
            .map_err(|err| {
                ws::debug(format!("hc-turn submit-failed {err:?}"));
                err
            })?;
        let status = json_text(accepted.get("status"));
        ws::debug(format!("hc-turn submitted status={status}"));
        let row = accepted
            .get("user_row_id")
            .map(|v| v.to_string().trim_matches('"').to_string())
            .unwrap_or_default();
        let run_id = turn::run_id_for(&live, if row.is_empty() { "0" } else { &row });
        self.runs.lock().unwrap_or_else(|e| e.into_inner()).insert(
            run_id.clone(),
            RunInfo { profile: profile.to_string(), live: live.clone(), done: false },
        );
        self.own.lock().unwrap_or_else(|e| e.into_inner()).insert(live.clone());
        let _guard = OwnTurn { client: self, live: live.clone(), run_id: run_id.clone() };
        let mut mapper = TurnMapper::new(run_id, live.clone(), &status, hint);
        for item in mapper.opening() {
            on_event(item);
        }
        let mut interrupted = false;
        loop {
            if stop.load(Ordering::Acquire) && !interrupted {
                interrupted = true;
                let _ = self.call(rpc::SESSION_INTERRUPT, json!({"session_id": live})).await;
                return Err(HermesError::Cancelled);
            }
            let item = tokio::time::timeout(Duration::from_millis(250), rx.recv()).await;
            let item = match item {
                Err(_) => continue,
                Ok(Ok(item)) => item,
                Ok(Err(tokio::sync::broadcast::error::RecvError::Lagged(_))) => continue,
                Ok(Err(_)) => return Err(HermesError::Transport("同 Hermes 嘅連線斷咗".into())),
            };
            let step = match &item {
                WsEvent::Event { kind, session_id, payload } => mapper.on_event(kind, session_id, payload),
                WsEvent::Request { id, method, params } => mapper.on_request(id, method, params),
                WsEvent::Link { up: false } => {
                    return Err(HermesError::Transport("同 Hermes 嘅連線斷咗，回覆中斷咗。".into()));
                }
                WsEvent::Link { .. } => Step::Ignore,
            };
            match step {
                Step::Ignore => {}
                Step::Emit(items) => items.into_iter().for_each(&mut on_event),
                Step::Done { events, failed } => {
                    if stop_requested.load(Ordering::Acquire) {
                        return Err(HermesError::Cancelled);
                    }
                    if let Some(line) = failed {
                        return Err(HermesError::Protocol(if line.trim().is_empty() {
                            "回覆失敗".into()
                        } else {
                            line
                        }));
                    }
                    events.into_iter().for_each(&mut on_event);
                    return Ok(session_id.to_string());
                }
            }
        }
    }

    fn cmd_seq(&self) -> u64 {
        static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        SEQ.fetch_add(1, Ordering::Relaxed)
    }

    /// `command.dispatch {name, arg}`; a "use slash.exec" refusal (4018) tries `slash.exec`.
    async fn dispatch_slash(&self, live: &str, name: &str, arg: &str, line: &str) -> Result<turn::Dispatched, HermesError> {
        match self.call(rpc::COMMAND_DISPATCH, json!({"session_id": live, "name": name, "arg": arg})).await {
            Ok(value) => Ok(turn::dispatched(&value)),
            Err(HermesError::Http { status: 4018, .. }) => {
                let value = self.call(rpc::SLASH_EXEC, json!({"session_id": live, "command": line.trim()})).await?;
                Ok(turn::dispatched(&value))
            }
            Err(err) => Err(err),
        }
    }

    /// 旁問 `/btw`: `prompt.btw` over a snapshot; the answer comes in `btw.complete`
    /// and is not stored in the session, so the main turn and history stay alone.
    async fn side_question<F>(
        &self,
        rx: &mut tokio::sync::broadcast::Receiver<WsEvent>,
        live: &str,
        question: &str,
        stop: &AtomicBool,
        on_event: &mut F,
    ) -> Result<(), HermesError>
    where
        F: FnMut(TurnEvent),
    {
        let started = self.call(rpc::PROMPT_BTW, json!({"session_id": live, "text": question})).await?;
        let task = json_text(started.get("task_id"));
        let run_id = turn::run_id_for(live, &format!("btw{}", self.cmd_seq()));
        on_event(TurnEvent::Started { run_id: run_id.clone() });
        let deadline = tokio::time::Instant::now() + Duration::from_secs(300);
        loop {
            if stop.load(Ordering::Acquire) {
                return Err(HermesError::Cancelled);
            }
            if tokio::time::Instant::now() > deadline {
                return Err(HermesError::Timeout("旁問冇回應".into()));
            }
            let item = match tokio::time::timeout(Duration::from_millis(250), rx.recv()).await {
                Err(_) => continue,
                Ok(Ok(item)) => item,
                Ok(Err(tokio::sync::broadcast::error::RecvError::Lagged(_))) => continue,
                Ok(Err(_)) => return Err(HermesError::Transport("同 Hermes 嘅連線斷咗".into())),
            };
            match item {
                WsEvent::Event { kind, payload, .. } if kind == event::BTW_COMPLETE => {
                    if !task.is_empty() && json_text(payload.get("task_id")) != task {
                        continue;
                    }
                    let error = json_text(payload.get("error"));
                    if !error.is_empty() {
                        return Err(HermesError::Protocol(error));
                    }
                    on_event(TurnEvent::Delta(json_text(payload.get("text"))));
                    on_event(TurnEvent::Finished { outcome: "completed".into(), detail: String::new(), run_id });
                    return Ok(());
                }
                WsEvent::Link { up: false } => {
                    return Err(HermesError::Transport("同 Hermes 嘅連線斷咗，回覆中斷咗。".into()));
                }
                _ => {}
            }
        }
    }

    fn run(&self, run_id: &str) -> Option<RunInfo> {
        self.runs.lock().unwrap_or_else(|e| e.into_inner()).get(run_id).cloned()
    }

    /// Model picker list (`model.options`, same payload as the old route).
    pub async fn list_model_options(&self, profile: &str) -> Result<Vec<String>, HermesError> {
        let value = self.call(rpc::MODEL_OPTIONS, json!({"profile": profile})).await?;
        Ok(hermes::parse_model_options(&value))
    }

    /// Lock this session's model (`config.set` key `model`, session scoped).
    pub async fn lock_session_model(
        &self,
        profile: &str,
        session_id: &str,
        model: &str,
        provider: &str,
    ) -> Result<(), HermesError> {
        let live = self.attach(profile, session_id).await?;
        let value = if provider.trim().is_empty() {
            model.trim().to_string()
        } else {
            format!("{} --provider {}", model.trim(), provider.trim())
        };
        self.call(
            rpc::CONFIG_SET,
            json!({"session_id": live, "key": "model", "value": value, "profile": profile}),
        )
        .await?;
        Ok(())
    }

    /// 「停止」: `session.interrupt` on the run's live session.
    pub async fn stop_run(&self, _profile: &str, run_id: &str) -> Result<StopOutcome, HermesError> {
        let live = match self.run(run_id) {
            Some(info) if info.done => return Ok(StopOutcome::NotActive),
            Some(info) => info.live,
            None => match turn::live_sid_of(run_id) {
                Some(live) => live,
                None => return Ok(StopOutcome::NotActive),
            },
        };
        let value = self.call(rpc::SESSION_INTERRUPT, json!({"session_id": live})).await?;
        Ok(if json_text(value.get("status")) == "interrupted" {
            StopOutcome::Stopping
        } else {
            StopOutcome::NotActive
        })
    }

    /// Live run for a stored session, if Hermes 0.22.5 already has one.
    /// `session.active_list` does not create a session. `session.resume` would.
    /// Returns `(run_id, status)`. Both empty when nothing is live.
    pub async fn bind_live_run(&self, profile: &str, stored: &str) -> (String, String) {
        match self.live_session_run(profile, stored).await {
            Ok(Some((live, status))) => (self.ensure_open_run(profile, &live), status),
            _ => (String::new(), String::new()),
        }
    }

    /// `(live sid, status)` when `session.active_list` has a live turn for this
    /// stored session; `None` when it has none. An RPC failure is an error, so a
    /// caller can keep its busy state instead of reading "none" (R-SO-05).
    /// Read-only: no run is minted and nothing is resumed.
    pub async fn live_session_run(&self, profile: &str, stored: &str) -> Result<Option<(String, String)>, HermesError> {
        let stored = stored.trim();
        if stored.is_empty() {
            return Ok(None);
        }
        let listed = self.call(rpc::SESSION_ACTIVE_LIST, json!({"profile": profile})).await?;
        let Some(rows) = listed.get("sessions").and_then(Value::as_array) else {
            return Err(HermesError::Protocol("session.active_list 冇 sessions".into()));
        };
        Ok(live_run_in(rows, stored))
    }

    /// Reuse the unfinished run for this live sid, or mint `run_ws_<sid>_0`.
    fn ensure_open_run(&self, profile: &str, live: &str) -> String {
        let mut runs = self.runs.lock().unwrap_or_else(|err| err.into_inner());
        if let Some((id, _)) = runs.iter().find(|(_, info)| info.live == live && !info.done) {
            return id.clone();
        }
        let run_id = turn::run_id_for(live, "0");
        runs.insert(
            run_id.clone(),
            RunInfo {
                profile: profile.to_string(),
                live: live.to_string(),
                done: false,
            },
        );
        run_id
    }

    /// `{run_id, status, pending_controls}` for a run.
    /// A run this process still has open is read from `session.events.since`
    /// (`open_requests`). `last_seen` is past any live seq so the event ring is not copied.
    /// Unknown or finished runs are `completed` with no cards.
    /// An open run with no pending card asks `session.active_list` (`live_session_run`).
    /// No user turn there is `completed`, so a stuck busy flag can clear (HO-BUG-001).
    /// A failed lookup stays `running`. Pending cards stay `waiting_for_approval`.
    pub async fn fetch_run(&self, profile: &str, run_id: &str) -> Result<Value, HermesError> {
        let Some(info) = self.run(run_id) else {
            return Ok(json!({"run_id": run_id, "status": "completed", "pending_controls": []}));
        };
        if info.done {
            return Ok(json!({"run_id": run_id, "status": "completed", "pending_controls": []}));
        }
        let profile = if profile.trim().is_empty() {
            info.profile.as_str()
        } else {
            profile
        };
        let listed = self
            .call(
                rpc::SESSION_EVENTS_SINCE,
                // Past any live seq, and still an exact JSON integer.
                json!({"session_id": info.live, "last_seen": (1_i64 << 53) - 1}),
            )
            .await;
        let controls = match listed {
            Ok(value) => {
                let Some(open) = value.get("open_requests").filter(|item| item.is_array()) else {
                    return Err(HermesError::Protocol("讀唔到未答嘅卡。".into()));
                };
                turn::pending_controls_from_open_requests(Some(open))
            }
            Err(err) => match self.live_session_run(profile, &info.live).await {
                // The event read failed, but the server has no user turn.
                // A restarted or idle session must not stay busy.
                Ok(None) => {
                    return Ok(json!({
                        "run_id": run_id,
                        "status": turn::open_run_status(false, Some(false)),
                        "pending_controls": [],
                    }));
                }
                _ => return Err(err),
            },
        };
        if !controls.is_empty() {
            return Ok(json!({
                "run_id": run_id,
                "status": turn::open_run_status(true, None),
                "pending_controls": controls,
            }));
        }
        let server_live = match self.live_session_run(profile, &info.live).await {
            Ok(Some(_)) => Some(true),
            Ok(None) => Some(false),
            Err(_) => None,
        };
        Ok(json!({
            "run_id": run_id,
            "status": turn::open_run_status(false, server_live),
            "pending_controls": controls,
        }))
    }

    /// A correction into the running turn: `prompt.submit` without `queued`.
    /// Hermes steers or redirects by `display.busy_input_mode`.
    pub async fn steer_run(&self, _profile: &str, run_id: &str, text: &str) -> Result<SteerOutcome, HermesError> {
        let Some(info) = self.run(run_id).filter(|info| !info.done) else {
            return Ok(SteerOutcome::Rejected);
        };
        // `session.steer` injects into the running turn (AIAgent.steer). A bare
        // prompt.submit would interrupt it under the default busy_input_mode.
        let value = match self.call(rpc::SESSION_STEER, json!({"session_id": info.live, "text": text})).await {
            Ok(value) => value,
            // 4010: agent cannot steer; the overlay then queues the line normally.
            Err(HermesError::Http { .. }) => return Ok(SteerOutcome::Rejected),
            Err(err) => return Err(err),
        };
        Ok(match json_text(value.get("status")).as_str() {
            "queued" | "steered" => SteerOutcome::Joined,
            _ => SteerOutcome::Rejected,
        })
    }

    /// 批准／拒絕: answer the `approval` server request. Only `once` / `deny` reach here.
    pub async fn submit_approval(&self, _profile: &str, _run_id: &str, request_id: &str, choice: &str) -> Result<(), HermesError> {
        self.ws.answer(request_id, json!({"choice": choice}))
    }

    /// A clarify answer: `clarify.lock {request_id, question_id, answer}`.
    pub async fn submit_clarify(&self, _profile: &str, _run_id: &str, prompt_id: &str, answer: &str) -> Result<ClarifyOutcome, HermesError> {
        let Some((request_id, qid)) = turn::split_clarify_prompt_id(prompt_id) else {
            return Ok(ClarifyOutcome::Stale);
        };
        match self
            .call(rpc::CLARIFY_LOCK, json!({"request_id": request_id, "question_id": qid, "answer": answer}))
            .await
        {
            Ok(value) if json_text(value.get("status")) == "ok" => Ok(ClarifyOutcome::Resolved),
            Ok(_) => Ok(ClarifyOutcome::AlreadyResolved),
            Err(HermesError::Http { .. }) => Ok(ClarifyOutcome::Stale),
            Err(err) => Err(err),
        }
    }

    // ---- menus, models, cron --------------------------------------------

    /// The / menu from `complete.slash` (native on 9119; no overlay-slash needed).
    pub async fn fetch_overlay_commands(&self, profile: &str) -> Result<CatalogFetch, HermesError> {
        let value = self.call(rpc::COMPLETE_SLASH, json!({"text": "/", "profile": profile})).await?;
        let commands = parse_slash_items(&value);
        let etag = format!("ws-{}", commands.len());
        Ok(CatalogFetch::Fresh { etag, commands })
    }

    pub async fn fetch_cron_jobs(&self, profile: &str) -> Result<CronList, HermesError> {
        let path = format!("{}{}", rest::CRON_JOBS, query(profile, &[]));
        let value = self.rest(Method::GET, &path, None, Duration::from_secs(8)).await?;
        Ok(hermes::parse_cron_list(&value))
    }
}

/// JSON-RPC 4001 "session not found" reads as REST 404, so callers keep one
/// missing-session path.
fn not_found(err: HermesError) -> HermesError {
    match err {
        HermesError::Http { status: 4001, body } => HermesError::Http { status: 404, body },
        other => other,
    }
}

/// Clears the own-turn marks when a send ends, however it ends.
struct OwnTurn<'a> {
    client: &'a HermesClient,
    live: String,
    run_id: String,
}

impl Drop for OwnTurn<'_> {
    fn drop(&mut self) {
        self.client.own.lock().unwrap_or_else(|e| e.into_inner()).remove(&self.live);
        if let Some(info) = self.client.runs.lock().unwrap_or_else(|e| e.into_inner()).get_mut(&self.run_id) {
            info.done = true;
        }
        let _ = &self.client.ws;
    }
}

/// Commands the overlay runs itself (R-SL): the frontend calls `client_command`
/// for rows with `kind: "client"`, so these must not go to `command.dispatch`.
const CLIENT_HANDLED: &[(&str, &str)] = &[
    ("new", "session.create"),
    ("reset", "session.create"),
    ("title", "PATCH /api/sessions/{id}"),
    ("branch", "session.branch_stored"),
    ("fork", "session.branch_stored"),
    ("model", "config.set model"),
    ("stop", "session.interrupt"),
];

/// `complete.slash` items → menu rows. `kind: command|skill`, or `client` for
/// the commands in [`CLIENT_HANDLED`].
pub fn parse_slash_items(value: &Value) -> Vec<OverlayCommand> {
    let items = value.get("items").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut out: Vec<OverlayCommand> = Vec::new();
    for item in items {
        let name = json_text(item.get("text")).trim_start_matches('/').to_string();
        if name.is_empty() || out.iter().any(|have| have.name == name) {
            continue;
        }
        let kind = json_text(item.get("kind"));
        let meta = json_text(item.get("meta"));
        let (description, args_hint) = match meta.find("(usage:") {
            Some(at) => (
                meta[..at].trim().to_string(),
                meta[at + 7..].trim_end_matches(')').trim().trim_start_matches(&format!("/{name}")).trim().to_string(),
            ),
            None => (meta.clone(), String::new()),
        };
        let client = CLIENT_HANDLED.iter().find(|(n, _)| *n == name).map(|(_, to)| to.to_string());
        out.push(OverlayCommand {
            kind: if client.is_some() {
                "client".into()
            } else if kind.is_empty() {
                "command".into()
            } else {
                kind.clone()
            },
            name,
            category: if kind == "skill" { "技能".into() } else { "指令".into() },
            description,
            args_hint,
            aliases: Vec::new(),
            enabled: true,
            maps_to: client,
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_live_session_run_needs_a_live_status_for_that_stored_id() {
        let rows = vec![
            json!({"id": "sid-a", "session_key": "stored-a", "status": "working"}),
            json!({"id": "sid-b", "session_key": "stored-b", "status": "idle"}),
        ];
        assert_eq!(live_run_in(&rows, "stored-a"), Some(("sid-a".into(), "working".into())));
        // idle is not a run (R-SO-05): the sub-orb arc must stop.
        assert_eq!(live_run_in(&rows, "stored-b"), None);
        assert_eq!(live_run_in(&rows, "stored-c"), None);
        assert_eq!(live_run_in(&[], "stored-a"), None);
        // Background skill curation is not a user turn (HO-BUG-001).
        let curator = vec![
            json!({"id": "sid-a", "session_key": "stored-a", "status": "organising"}),
            json!({"id": "sid-b", "session_key": "stored-b", "status": "curating"}),
        ];
        assert_eq!(live_run_in(&curator, "stored-a"), None);
        assert_eq!(live_run_in(&curator, "stored-b"), None);
    }

    #[test]
    fn the_session_list_request_does_not_exclude_sources() {
        let src = include_str!("mod.rs");
        let start = src.find("pub async fn list_sessions(").expect("list_sessions");
        let rest = &src[start..];
        let end = rest.find("pub async fn list_sessions_for_bot_chat").expect("next");
        let body = &rest[..end];
        let query_line = body.lines().find(|line| line.contains("query(profile")).expect("query");
        assert!(!query_line.contains("exclude_sources"));
        assert!(query_line.contains("(\"archived\", \"include\")"));
        assert!(query_line.contains("(\"order\", \"recent\")"));
        assert!(query_line.contains("LIST_LIMIT"));
    }

    fn sample_session(id: &str, archived: bool) -> SessionSummary {
        SessionSummary {
            id: id.into(),
            title: id.into(),
            hidden: None,
            last_active: 2.0,
            preview: String::new(),
            source: "api_server".into(),
            created_source: String::new(),
            started_at: 1.0,
            message_count: Some(3),
            delivery: false,
            parent_session_id: String::new(),
            archived,
            ended: false,
            end_reason: String::new(),
            session_key: String::new(),
            busy: false,
        }
    }

    #[test]
    fn a_pin_fetch_unpins_only_on_404_or_archived() {
        let live = Ok(SessionGet::Found(sample_session("20261110_221455_d3abe7", false)));
        assert_eq!(pin_restore_from(&live), PinRestore::Show);
        let archived = Ok(SessionGet::Found(sample_session("api_1794591121_502fdcfc", true)));
        assert_eq!(pin_restore_from(&archived), PinRestore::Unpin);
        let missing: Result<SessionGet, HermesError> = Ok(SessionGet::Missing);
        assert_eq!(pin_restore_from(&missing), PinRestore::Unpin);
        let offline: Result<SessionGet, HermesError> = Err(HermesError::Connect("down".into()));
        assert_eq!(pin_restore_from(&offline), PinRestore::Retry);
        let http: Result<SessionGet, HermesError> = Err(HermesError::Http { status: 500, body: "nope".into() });
        assert_eq!(pin_restore_from(&http), PinRestore::Retry);
        assert_eq!(seed_backoff_ms(0), 1_000);
        assert_eq!(seed_backoff_ms(1), 2_000);
        assert_eq!(seed_backoff_ms(4), 16_000);
        assert_eq!(seed_backoff_ms(5), 30_000);
        assert_eq!(seed_backoff_ms(9), 30_000);
    }

    #[test]
    fn rpc_session_not_found_maps_to_404() {
        let err = not_found(HermesError::Http { status: 4001, body: "session not found".into() });
        assert!(matches!(err, HermesError::Http { status: 404, .. }));
        let err = not_found(HermesError::Http { status: 4000, body: "bad".into() });
        assert!(matches!(err, HermesError::Http { status: 4000, .. }));
    }

    #[test]
    fn slash_items_become_menu_rows() {
        let value = json!({"items": [
            {"text": "new", "display": "/new", "meta": "Start a new session (usage: /new [name])", "kind": "command"},
            {"text": "plan", "display": "/plan", "meta": "Plan first", "kind": "skill"},
            {"text": "new", "display": "/new", "meta": "dup", "kind": "command"}
        ]});
        let rows = parse_slash_items(&value);
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].name, "new");
        assert_eq!(rows[0].description, "Start a new session");
        assert_eq!(rows[0].args_hint, "[name]");
        assert_eq!(rows[1].category, "技能");
        assert_eq!(rows[0].kind, "client", "/new is run by the overlay, not command.dispatch");
        assert_eq!(rows[1].kind, "skill");
    }

    #[test]
    fn the_client_module_has_no_gateway_paths() {
        for src in [include_str!("mod.rs"), include_str!("endpoints.rs"), include_str!("ws.rs"), include_str!("turn.rs"), include_str!("kanban.rs")] {
            let code = src.split("#[cfg(test)]").next().unwrap_or("");
            assert!(!code.contains("/v1/runs"), "no 8642 run paths");
            assert!(!code.contains("8642"), "no gateway port");
            assert!(!code.contains(":9119"), "port only in config defaults");
            assert!(!code.contains("/v1/overlay"), "no gateway kanban proxy (R-AR-04)");
        }
        // R-AR-02: string paths only in endpoints.rs.
        for src in [include_str!("mod.rs"), include_str!("kanban.rs")] {
            let code = src.split("#[cfg(test)]").next().unwrap_or("");
            assert!(!code.contains("\"/api/"), "paths live in endpoints.rs");
            assert!(!code.contains("\"/auth/"), "paths live in endpoints.rs");
        }
    }
}

/// The `text` of a read-text answer, or an error when it was cut short or is not text.
pub fn plan_text_from_value(value: &Value) -> Result<String, HermesError> {
    if value.get("truncated").and_then(Value::as_bool) == Some(true) {
        return Err(HermesError::Protocol("計劃檔太大，讀唔晒".into()));
    }
    if value.get("binary").and_then(Value::as_bool) == Some(true) {
        return Err(HermesError::Protocol("計劃檔唔係文字".into()));
    }
    match value.get("text").and_then(Value::as_str) {
        Some(text) if !text.trim().is_empty() => Ok(text.to_string()),
        _ => Err(HermesError::Protocol("計劃檔冇內容".into())),
    }
}

#[cfg(test)]
mod plan_read_tests {
    use super::*;

    #[test]
    fn read_text_answer_is_checked() {
        assert_eq!(plan_text_from_value(&json!({"text": "# A", "truncated": false, "binary": false})).unwrap(), "# A");
        assert!(plan_text_from_value(&json!({"text": "# A", "truncated": true})).is_err());
        assert!(plan_text_from_value(&json!({"text": "# A", "binary": true})).is_err());
        assert!(plan_text_from_value(&json!({"text": "  "})).is_err());
        assert!(plan_text_from_value(&json!({"nope": 1})).is_err());
    }

    #[test]
    fn read_text_path_is_urlencoded_and_has_no_profile() {
        let path = r"C:\Users\freez\Desktop\MetaTrader Workbench\.hermes\plans\2026-11-20_202713-compile-spec-reconcile.md";
        let q = format!("{}{}", rest::FS_READ_TEXT, query("", &[("path", path)]));
        assert!(q.starts_with("/api/fs/read-text?path=C%3A%5CUsers%5Cfreez%5CDesktop%5CMetaTrader%20Workbench%5C.hermes"));
        assert!(!q.contains("profile="));
    }
}
