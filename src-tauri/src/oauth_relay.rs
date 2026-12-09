// The system browser redirects to this device even when Wish Core runs on another host.
use crate::bridge::Bridge;
use anyhow::{Context, Result, ensure};
use axum::{
  Router,
  body::{Body, Bytes},
  extract::{Query, State},
  http::{HeaderMap, Method, StatusCode, Uri, header},
  response::{Html, IntoResponse, Response},
  routing::get,
};
use serde::Deserialize;
use std::{
  convert::Infallible,
  io::ErrorKind,
  net::{Ipv4Addr, Ipv6Addr},
  pin::Pin,
  sync::{Arc, Mutex},
  task::{Context as TaskContext, Poll},
  time::Duration,
};
use tauri::ipc::Channel;
use tokio::{net::TcpListener, sync::{Mutex as AsyncMutex, mpsc}, task::JoinHandle};
use tokio_util::sync::CancellationToken;
use url::Url;

const API_CONTRACT: u32 = 4;
const CONTRACT_HEADER: &str = "X-Wish-Api-Contract";
const CALLBACK: &str = "/auth/callback";
const LIFETIME: Duration = Duration::from_secs(600);
const STYLE: &str = "<style>:root{color-scheme:light dark;--bg:#f6f5f2;--fg:#2e2d2a;--muted:#6d6862;--card:#fbfaf8;--line:#e3dfd7}@media(prefers-color-scheme:dark){:root{--bg:#1c1c1c;--fg:#e8e8e8;--muted:#a5a5a5;--card:#222;--line:#323232}}body{margin:0;min-height:100svh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--fg);font:15px/1.6 system-ui,-apple-system,sans-serif}main{max-width:26rem;width:100%;padding:24px;border-radius:16px;background:var(--card);border:1px solid var(--line);box-sizing:border-box}h1{margin:0 0 8px;font-size:18px;font-weight:600}p{margin:0;color:var(--muted);font-size:14px}</style>";

struct ChannelBody(mpsc::Receiver<Bytes>);
impl hyper::body::Body for ChannelBody {
  type Data = Bytes;
  type Error = Infallible;
  fn poll_frame(
    mut self: Pin<&mut Self>,
    cx: &mut TaskContext<'_>,
  ) -> Poll<Option<Result<hyper::body::Frame<Self::Data>, Self::Error>>> {
    self
      .0
      .poll_recv(cx)
      .map(|item| item.map(|chunk| Ok(hyper::body::Frame::data(chunk))))
  }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
  Chatgpt,
  Google,
}

struct Grant {
  redirect: Url,
  state: String,
  endpoint: Url,
  authorization: Option<String>,
}

impl Grant {
  fn from_login(
    base: &str,
    provider: &str,
    kind: Kind,
    url: Url,
    authorization: Option<String>,
  ) -> Result<Self> {
    let param = |key: &str| {
      url
        .query_pairs()
        .find(|(k, _)| k == key)
        .map(|(_, v)| v.into_owned())
    };
    let redirect = Url::parse(&param("redirect_uri").context("Missing redirect URI")?)?;
    let (route, ports): (&str, &[u16]) = match kind {
      Kind::Chatgpt => ("chatgpt-login", &[1455, 1457]),
      Kind::Google => ("google-login", &[51121, 51122, 51123]),
    };
    ensure!(
      redirect.scheme() == "http"
        && matches!(redirect.host_str(), Some("localhost" | "127.0.0.1"))
        && redirect.port().is_some_and(|p| ports.contains(&p))
        && redirect.path() == CALLBACK
        && redirect.username().is_empty()
        && redirect.password().is_none()
        && redirect.query().is_none()
        && redirect.fragment().is_none(),
      "Unsupported callback URI"
    );
    let state = param("state")
      .filter(|s| !s.is_empty())
      .context("Missing OAuth state")?;
    ensure!(!matches!(provider, "" | "." | ".."), "Missing provider ID");
    let mut endpoint = Url::parse(base)?;
    endpoint
      .path_segments_mut()
      .expect("HTTP bridge URL")
      .extend(["providers", provider, route, "complete"]);
    Ok(Self {
      redirect,
      state,
      endpoint,
      authorization,
    })
  }
  async fn complete(mut self, query: &str) -> Result<()> {
    self.redirect.set_query(Some(query));
    let client = reqwest::Client::builder()
      .no_proxy()
      .redirect(reqwest::redirect::Policy::none())
      .connect_timeout(Duration::from_secs(5))
      .timeout(Duration::from_secs(45))
      .build()?;
    let payload = serde_json::json!({"callback_url": self.redirect.as_str()});
    for attempt in 0..2 {
      let mut request = client.post(self.endpoint.clone()).header(CONTRACT_HEADER, API_CONTRACT);
      if let Some(auth) = &self.authorization {
        request = request.header(header::AUTHORIZATION, auth);
      }
      match request.json(&payload).send().await {
        Ok(response) if response.status().is_success() => {
          let reply: serde_json::Value = response.json().await?;
          ensure!(reply["status"] == "complete", "Sign-in did not complete");
          return Ok(());
        }
        Ok(response)
          if attempt == 0
            && matches!(
              response.status(),
              StatusCode::BAD_GATEWAY | StatusCode::SERVICE_UNAVAILABLE | StatusCode::GATEWAY_TIMEOUT
            ) =>
        {
          tokio::time::sleep(Duration::from_millis(350)).await;
        }
        Ok(_) => anyhow::bail!("Callback not accepted"),
        Err(_) if attempt == 0 => {
          tokio::time::sleep(Duration::from_millis(350)).await;
        }
        Err(error) => return Err(error.into()),
      }
    }
    anyhow::bail!("Callback not accepted")
  }
}

#[derive(Clone)]
struct Callback {
  confirmed: Channel<()>,
  grant: Arc<Mutex<Option<Grant>>>,
  stop: CancellationToken,
}
#[derive(Deserialize)]
struct CallbackParams {
  state: Option<String>,
  code: Option<String>,
  error: Option<String>,
}

fn page(ok: bool) -> Response {
  let (status, title, detail) = if ok {
    (
      StatusCode::OK,
      "登录成功，请返回 Wish",
      "可以关闭此页面并返回 Wish。",
    )
  } else {
    (
      StatusCode::BAD_REQUEST,
      "未能自动完成登录",
      "请复制地址栏中的完整链接，返回 Wish 粘贴并完成登录。如果已取消授权，请重新开始登录。",
    )
  };
  (
    status,
    [
      (header::CACHE_CONTROL, "no-store"),
      (header::REFERRER_POLICY, "no-referrer"),
    ],
    Html(format!(
      "<!doctype html><html lang=zh-CN><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>{title}</title>{STYLE}<main><h1>{title}</h1><p>{detail}</p></main></html>"
    )),
  )
    .into_response()
}

fn pending_head() -> Bytes {
  Bytes::from(format!(
    "<!doctype html><html lang=zh-CN><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>正在完成登录…</title>{STYLE}<main id=s><h1>正在完成登录…</h1><p>正在将授权提交给 Wish，请稍候…</p></main>"
  ))
}

fn finish_chunk(ok: bool) -> Bytes {
  if ok {
    Bytes::from_static(
      b"<script>document.title='\xe7\x99\xbb\xe5\xbd\x95\xe6\x88\x90\xe5\x8a\x9f\xef\xbc\x8c\xe8\xaf\xb7\xe8\xbf\x94\xe5\x9b\x9e Wish';document.getElementById('s').innerHTML='<h1>\xe7\x99\xbb\xe5\xbd\x95\xe6\x88\x90\xe5\x8a\x9f\xef\xbc\x8c\xe8\xaf\xb7\xe8\xbf\x94\xe5\x9b\x9e Wish</h1><p>\xe5\x8f\xaf\xe4\xbb\xa5\xe5\x85\xb3\xe9\x97\xad\xe6\xad\xa4\xe9\xa1\xb5\xe9\x9d\xa2\xe5\xb9\xb6\xe8\xbf\x94\xe5\x9b\x9e Wish\xe3\x80\x82</p>';</script><noscript><p>\xe7\x99\xbb\xe5\xbd\x95\xe6\x88\x90\xe5\x8a\x9f\xef\xbc\x8c\xe8\xaf\xb7\xe8\xbf\x94\xe5\x9b\x9e Wish\xe3\x80\x82</p></noscript></html>",
    )
  } else {
    Bytes::from_static(
      b"<script>document.title='\xe6\x9c\xaa\xe8\x83\xbd\xe8\x87\xaa\xe5\x8a\xa8\xe5\xae\x8c\xe6\x88\x90\xe7\x99\xbb\xe5\xbd\x95';document.getElementById('s').innerHTML='<h1>\xe6\x9c\xaa\xe8\x83\xbd\xe8\x87\xaa\xe5\x8a\xa8\xe5\xae\x8c\xe6\x88\x90\xe7\x99\xbb\xe5\xbd\x95</h1><p>\xe8\xaf\xb7\xe5\xa4\x8d\xe5\x88\xb6\xe5\x9c\xb0\xe5\x9d\x80\xe6\xa0\x8f\xe4\xb8\xad\xe7\x9a\x84\xe5\xae\x8c\xe6\x95\xb4\xe9\x93\xbe\xe6\x8e\xa5\xef\xbc\x8c\xe8\xbf\x94\xe5\x9b\x9e Wish \xe7\xb2\x98\xe8\xb4\xb4\xe5\xb9\xb6\xe5\xae\x8c\xe6\x88\x90\xe7\x99\xbb\xe5\xbd\x95\xe3\x80\x82\xe5\xa6\x82\xe6\x9e\x9c\xe5\xb7\xb2\xe5\x8f\x96\xe6\xb6\x88\xe6\x8e\x88\xe6\x9d\x83\xef\xbc\x8c\xe8\xaf\xb7\xe9\x87\x8d\xe6\x96\xb0\xe5\xbc\x80\xe5\xa7\x8b\xe7\x99\xbb\xe5\xbd\x95\xe3\x80\x82</p>';</script><noscript><p>\xe6\x9c\xaa\xe8\x83\xbd\xe8\x87\xaa\xe5\x8a\xa8\xe5\xae\x8c\xe6\x88\x90\xe7\x99\xbb\xe5\xbd\x95\xef\xbc\x8c\xe8\xaf\xb7\xe8\xbf\x94\xe5\x9b\x9e Wish \xe7\xb2\x98\xe8\xb4\xb4\xe5\xae\x8c\xe6\x95\xb4\xe9\x93\xbe\xe6\x8e\xa5\xe3\x80\x82</p></noscript></html>",
    )
  }
}

async fn callback(
  State(callback): State<Callback>,
  method: Method,
  headers: HeaderMap,
  uri: Uri,
  Query(params): Query<CallbackParams>,
) -> Response {
  let grant = {
    let mut slot = callback.grant.lock().unwrap();
    let Some(grant) = slot.as_ref() else {
      return page(false);
    };
    let authority = &grant.redirect[url::Position::BeforeHost..url::Position::AfterPort];
    if callback.stop.is_cancelled()
      || method != Method::GET
      || !headers
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .is_some_and(|h| h.eq_ignore_ascii_case(authority))
      || params.state.as_deref() != Some(&grant.state)
      || (params.code.as_deref().unwrap_or("").is_empty() && params.error.is_none())
    {
      return page(false);
    }
    slot.take().unwrap()
  };
  // Stop accepting connections as soon as the grant is claimed. Let this HTTP
  // response finish even if Wish observes "complete" and disposes the relay first.
  callback.stop.cancel();
  if params.error.is_some() {
    return page(false);
  }
  let query = uri.query().unwrap_or_default().to_owned();
  let confirmed = callback.confirmed.clone();
  let (tx, rx) = mpsc::channel(4);
  let _ = tx.try_send(pending_head());
  tokio::spawn(async move {
    let ok = grant.complete(&query).await.is_ok();
    if ok {
      let _ = confirmed.send(());
    }
    let _ = tx.send(finish_chunk(ok)).await;
  });
  Response::builder()
    .status(StatusCode::OK)
    .header(header::CONTENT_TYPE, "text/html; charset=utf-8")
    .header(header::CACHE_CONTROL, "no-store")
    .header(header::REFERRER_POLICY, "no-referrer")
    .body(Body::new(ChannelBody(rx)))
    .unwrap()
}

struct ActiveRelay {
  id: String,
  stop: CancellationToken,
  server: JoinHandle<()>,
}
#[derive(Default)]
pub struct OAuthRelay(AsyncMutex<Option<ActiveRelay>>);

impl ActiveRelay {
  async fn stop(self) {
    self.stop.cancel();
    let _ = self.server.await;
  }
}
impl OAuthRelay {
  pub async fn stop(&self, id: Option<&str>) {
    let mut slot = self.0.lock().await;
    if slot
      .as_ref()
      .is_some_and(|relay| id.is_none_or(|id| relay.id == id))
    {
      slot.take().unwrap().stop().await;
    }
  }
  async fn start(
    &self,
    id: String,
    grant: Grant,
    lifetime: Duration,
    confirmed: Channel<()>,
  ) -> Result<bool> {
    let mut slot = self.0.lock().await;
    if let Some(previous) = slot.take() {
      previous.stop().await;
    }
    let port = grant.redirect.port().expect("Validated callback port");
    let v4 = match TcpListener::bind((Ipv4Addr::LOCALHOST, port)).await {
      Ok(socket) => socket,
      Err(e) if e.kind() == ErrorKind::AddrInUse => return Ok(false),
      Err(e) => return Err(e.into()),
    };
    let v6 = if grant.redirect.host_str() == Some("localhost") {
      match TcpListener::bind((Ipv6Addr::LOCALHOST, port)).await {
        Ok(socket) => Some(socket),
        Err(e) if e.kind() == ErrorKind::AddrInUse => return Ok(false),
        Err(_) => None, // IPv6 loopback is optional.
      }
    } else {
      None
    };
    let stop = CancellationToken::new();
    let app = Router::new()
      .route(CALLBACK, get(callback))
      .with_state(Callback {
        confirmed,
        grant: Arc::new(Mutex::new(Some(grant))),
        stop: stop.clone(),
      });
    let shutdown = stop.clone();
    let server = tokio::spawn(async move {
      let serve = |socket| {
        axum::serve(socket, app.clone()).with_graceful_shutdown(shutdown.clone().cancelled_owned())
      };
      let listen = async {
        let _ = tokio::join!(serve(v4), async {
          if let Some(socket) = v6 {
            let _ = serve(socket).await;
          }
        });
      };
      // Dropping the listener futures releases both ports; graceful shutdown
      // allows accepted HTTP connections to deliver their final response.
      tokio::select! {
        _ = listen => {},
        _ = shutdown.cancelled() => {},
        _ = tokio::time::sleep(lifetime) => shutdown.cancel(),
      }
    });
    *slot = Some(ActiveRelay { id, stop, server });
    Ok(true)
  }
}

#[tauri::command]
pub async fn start_oauth_callback_relay(
  relay: tauri::State<'_, OAuthRelay>,
  bridge: tauri::State<'_, Bridge>,
  id: String,
  provider: String,
  kind: Kind,
  authorization_url: Url,
  api_contract: u32,
  confirmed: Channel<()>,
  authorization: Option<String>,
) -> Result<bool, String> {
  if api_contract != API_CONTRACT {
    return Err("Unsupported Wish pairing contract".into());
  }
  let base = bridge.base().ok_or("No active Wish connection")?;
  let grant = Grant::from_login(&base, &provider, kind, authorization_url, authorization)
    .map_err(|e| e.to_string())?;
  relay
    .start(id, grant, LIFETIME, confirmed)
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn stop_oauth_callback_relay(
  relay: tauri::State<'_, OAuthRelay>,
  id: Option<String>,
) -> Result<(), String> {
  relay.stop(id.as_deref()).await;
  Ok(())
}

#[cfg(test)]
mod tests {
  use super::*;
  use crate::bridge::http_target;
  use axum::{Json, routing::post};
  use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

  fn authorization(redirect: &str) -> Url {
    let mut url = Url::parse("https://issuer.example/authorize").unwrap();
    url
      .query_pairs_mut()
      .append_pair("redirect_uri", redirect)
      .append_pair("state", "attempt");
    url
  }

  #[test]
  fn accepts_only_the_expected_provider_loopback_redirects() {
    for (kind, address, ok) in [
      (Kind::Google, "http://localhost:51121/auth/callback", true),
      (Kind::Google, "http://localhost:51122/auth/callback", true),
      (Kind::Google, "http://127.0.0.1:51123/auth/callback", true),
      (Kind::Chatgpt, "http://localhost:1455/auth/callback", true),
      (Kind::Chatgpt, "http://localhost:1457/auth/callback", true),
      (Kind::Chatgpt, "http://localhost:51121/auth/callback", false),
      (
        Kind::Google,
        "http://localhost.example:51121/auth/callback",
        false,
      ),
      (Kind::Chatgpt, "http://localhost:1455/other", false),
      (Kind::Chatgpt, "https://localhost:1455/auth/callback", false),
    ] {
      assert_eq!(
        Grant::from_login(
          "http://127.0.0.1:99/secret/api",
          "account:test",
          kind,
          authorization(address),
          None
        )
        .is_ok(),
        ok
      );
    }
  }

  #[tokio::test]
  async fn relays_once_through_the_active_bridge_without_a_webview() {
    let backend = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    let bridge = Bridge::start(None).await.unwrap();
    bridge.install(http_target(&format!("http://{}/api", backend.local_addr().unwrap())).unwrap());
    let calls = Arc::new(Mutex::new(Vec::new()));
    let received = calls.clone();
    let fail_once = Arc::new(AtomicBool::new(false));
    let transient = fail_once.clone();
    let release_response = Arc::new(tokio::sync::Notify::new());
    let respond = release_response.clone();
    let forwarded = Arc::new(tokio::sync::Notify::new());
    let backend_received = forwarded.clone();
    let upstream = Router::new().fallback(post(
      move |uri: Uri, headers: HeaderMap, Json(body): Json<serde_json::Value>| async move {
        received.lock().unwrap().push((
          uri.path().to_owned(),
          headers[header::AUTHORIZATION].clone(),
          headers[CONTRACT_HEADER].clone(),
          body,
        ));
        if transient.swap(false, Ordering::SeqCst) {
          return StatusCode::SERVICE_UNAVAILABLE.into_response();
        }
        backend_received.notify_one();
        respond.notified().await;
        Json(serde_json::json!({"status":"complete"})).into_response()
      },
    ));
    tokio::spawn(async move {
      axum::serve(backend, upstream).await.unwrap();
    });

    // Substitute an ephemeral port after production redirect validation so parallel CI and a
    // local Core listening on its normal OAuth ports can coexist with this test.
    let occupied = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
    let port = occupied.local_addr().unwrap().port();
    let grant = || {
      let mut grant = Grant::from_login(
        &bridge.base().unwrap(),
        "account:work/qa",
        Kind::Chatgpt,
        authorization("http://localhost:1455/auth/callback"),
        Some("Bearer fixture".into()),
      )
      .unwrap();
      grant.redirect.set_port(Some(port)).unwrap();
      grant
    };
    let notifications = Arc::new(AtomicUsize::new(0));
    let count = notifications.clone();
    let confirmed = Channel::new(move |_| {
      count.fetch_add(1, Ordering::SeqCst);
      Ok(())
    });
    let relay = OAuthRelay::default();
    assert!(
      !relay
        .start("local".into(), grant(), LIFETIME, confirmed.clone())
        .await
        .unwrap()
    );
    drop(occupied);
    assert!(
      relay
        .start(
          "expires".into(),
          grant(),
          Duration::from_millis(5),
          confirmed.clone()
        )
        .await
        .unwrap()
    );
    let expired = relay.0.lock().await.take().unwrap();
    tokio::time::timeout(Duration::from_secs(1), expired.server)
      .await
      .unwrap()
      .unwrap();
    assert!(
      tokio::net::TcpStream::connect((Ipv4Addr::LOCALHOST, port))
        .await
        .is_err()
    );
    assert!(
      relay
        .start("old".into(), grant(), LIFETIME, confirmed.clone())
        .await
        .unwrap()
    );
    assert!(
      relay
        .start("current".into(), grant(), LIFETIME, confirmed.clone())
        .await
        .unwrap()
    );
    relay.stop(Some("old")).await;
    let browser = reqwest::Client::builder().no_proxy().build().unwrap();
    let address = format!("http://localhost:{port}/auth/callback");
    let wrong = browser
      .get(format!("{address}?code=test&state=wrong"))
      .send()
      .await
      .unwrap();
    assert_eq!(wrong.status(), StatusCode::BAD_REQUEST);
    assert!(calls.lock().unwrap().is_empty());
    assert_eq!(notifications.load(Ordering::SeqCst), 0);

    // Valid callback streams an immediate pending screen before upstream finishes.
    let callback = format!("{address}?code=sample%2Bvalue&state=attempt");
    let mut response = browser.get(&callback).send().await.unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let first = tokio::time::timeout(Duration::from_secs(2), response.chunk())
      .await
      .unwrap()
      .unwrap()
      .unwrap();
    assert!(String::from_utf8_lossy(&first).contains("正在完成登录"));
    tokio::time::timeout(Duration::from_secs(3), forwarded.notified())
      .await
      .unwrap();
    relay.stop(Some("current")).await;
    release_response.notify_one();
    let mut rest = Vec::new();
    while let Some(chunk) = response.chunk().await.unwrap() {
      rest.extend_from_slice(&chunk);
    }
    assert!(String::from_utf8_lossy(&rest).contains("登录成功，请返回 Wish"));
    assert_eq!(notifications.load(Ordering::SeqCst), 1);
    relay.stop(None).await;
    assert!(
      tokio::net::TcpStream::connect((Ipv4Addr::LOCALHOST, port))
        .await
        .is_err()
    );
    let recorded = calls.lock().unwrap().clone();
    assert_eq!(recorded.len(), 1);
    assert_eq!(
      recorded[0].0,
      "/api/providers/account:work%2Fqa/chatgpt-login/complete"
    );
    assert_eq!(recorded[0].1, "Bearer fixture");
    assert_eq!(recorded[0].2, "4");
    assert_eq!(recorded[0].3["callback_url"], callback);

    // A transient 503 during background wake retries once and still succeeds.
    fail_once.store(true, Ordering::SeqCst);
    assert!(
      relay
        .start("retry".into(), grant(), LIFETIME, confirmed.clone())
        .await
        .unwrap()
    );
    let retried = tokio::spawn(browser.get(&callback).send());
    tokio::time::timeout(Duration::from_secs(3), forwarded.notified())
      .await
      .unwrap();
    release_response.notify_one();
    let retried_text = retried.await.unwrap().unwrap().text().await.unwrap();
    assert!(retried_text.contains("登录成功，请返回 Wish"));
    assert_eq!(notifications.load(Ordering::SeqCst), 2);
    assert_eq!(calls.lock().unwrap().len(), 3);

    // Closed bridge updates the streamed page with manual paste instructions without confirming.
    assert!(
      relay
        .start("disconnected".into(), grant(), LIFETIME, confirmed.clone())
        .await
        .unwrap()
    );
    bridge.close();
    let failed = browser.get(&callback).send().await.unwrap();
    let failed_text = failed.text().await.unwrap();
    assert!(failed_text.contains("未能自动完成登录"));
    assert!(failed_text.contains("返回 Wish 粘贴"));
    assert_eq!(notifications.load(Ordering::SeqCst), 2);
    assert_eq!(calls.lock().unwrap().len(), 3);
  }
}
