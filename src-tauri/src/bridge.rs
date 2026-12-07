// The bundled WebView keeps its stable storage origin. A per-login loopback URL carries
// streaming fetches, media range requests and terminal WebSockets through the same transport.
use crate::ssh::SshHandle;
use anyhow::{Context, Result, ensure};
use axum::{
  Router,
  body::Body,
  extract::{Request, State},
  http::{HeaderMap, HeaderValue, Method, StatusCode, header},
  response::{IntoResponse, Response},
};
use hyper_util::rt::TokioIo;
use std::{
  sync::{Arc, RwLock},
  time::Duration,
};
use tokio::net::TcpListener;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::device_proxy;
pub enum Target {
  Ssh(SshHandle, u16),
  Http(url::Url),
}
struct Session {
  secret: String,
  views: RwLock<std::collections::HashMap<String, std::time::Instant>>,
  target: Target,
  stop: CancellationToken,
}
#[derive(Clone)]
pub struct Bridge {
  authority: String,
  pub proxy: Option<url::Url>,
  current: Arc<RwLock<Option<Arc<Session>>>>,
}
impl Bridge {
  pub async fn start(proxy: Option<url::Url>) -> Result<Self> {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
    let bridge = Self {
      proxy,
      authority: listener.local_addr()?.to_string(),
      current: Default::default(),
    };
    let app = Router::new().fallback(dispatch).with_state(bridge.clone());
    tauri::async_runtime::spawn(async move {
      let _ = axum::serve(listener, app).await;
    });
    Ok(bridge)
  }
  fn preview_label<'a>(&self, host: &'a str) -> Option<&'a str> {
    let (label, port) = host.split_once(".localhost:")?;
    (site_label(label) && self.authority.rsplit_once(':')?.1 == port).then_some(label)
  }
  pub fn owns_url(&self, url: &url::Url) -> bool {
    let host = &url[url::Position::BeforeHost..url::Position::AfterPort];
    url.scheme() == "http" && (host == self.authority || self.preview_label(host).is_some())
  }
  pub fn base(&self) -> Option<String> {
    self
      .current
      .read()
      .unwrap()
      .as_ref()
      .filter(|s| match &s.target {
        Target::Ssh(h, _) => !h.is_closed(),
        _ => true,
      })
      .map(|s| format!("http://{}/{}/api", self.authority, s.secret))
  }
  // In-flight stream retries and media URLs retain the capability for this login.
  // A late reconnect must never replace a newer login or undo logout.
  pub fn resume_ssh(&self, expected: &str, handle: SshHandle, port: u16) -> Result<()> {
    let mut current = self.current.write().unwrap();
    let old = current.as_ref().context("SSH session ended")?;
    ensure!(
      matches!(&old.target, Target::Ssh(_, p) if *p == port)
        && format!("http://{}/{}/api", self.authority, old.secret) == expected,
      "SSH session changed"
    );
    let views = old.views.read().unwrap().clone();
    old.stop.cancel();
    *current = Some(Arc::new(Session {
      secret: old.secret.clone(),
      views: RwLock::new(views),
      target: Target::Ssh(handle, port),
      stop: CancellationToken::new(),
    }));
    Ok(())
  }
  pub fn close(&self) {
    if let Some(old) = self.current.write().unwrap().take() {
      old.stop.cancel();
    }
  }
  pub fn install(&self, target: Target) -> String {
    let session = Arc::new(Session {
      secret: Uuid::new_v4().to_string(),
      views: Default::default(),
      target,
      stop: CancellationToken::new(),
    });
    let base = format!("http://{}/{}/api", self.authority, session.secret);
    if let Some(old) = self.current.write().unwrap().replace(session) {
      old.stop.cancel();
    }
    base
  }
}
fn app_origin(s: &str) -> bool {
  matches!(
    s,
    "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost"
  )
}
const SITE_HOP: &str = "x-wish-site-hop";
const PREVIEW_LOOPBACK: &str = "x-wish-preview-loopback";
const FETCH_SITE: &str = "sec-fetch-site";

fn lowercase_hex(value: &str, len: usize) -> bool {
  value.len() == len
    && value
      .bytes()
      .all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f'))
}
fn site_label(label: &str) -> bool {
  label
    .strip_prefix("ws-")
    .is_some_and(|id| lowercase_hex(id, 32))
}
enum WebsiteRoute<'a> {
  Open,
  Close(&'a str),
}
fn website_route(path: &str) -> Option<WebsiteRoute<'_>> {
  let mut parts = path.strip_prefix("/sessions/")?.split('/');
  if parts.next()?.is_empty() || parts.next()? != "blobs" {
    return None;
  }
  let blob = parts.next()?;
  if blob.len() != 64 || !blob.bytes().all(|c| c.is_ascii_hexdigit()) || parts.next()? != "website"
  {
    return None;
  }
  match (parts.next(), parts.next()) {
    (None, _) => Some(WebsiteRoute::Open),
    (Some(label), None) if site_label(label) => Some(WebsiteRoute::Close(label)),
    _ => None,
  }
}
fn singleton<'a>(
  headers: &'a HeaderMap,
  name: impl header::AsHeaderName,
) -> Result<Option<&'a HeaderValue>, StatusCode> {
  let mut values = headers.get_all(name).into_iter();
  let value = values.next();
  if values.next().is_some() {
    return Err(StatusCode::FORBIDDEN);
  }
  Ok(value)
}
fn bridge_origin(headers: &HeaderMap) -> Result<Option<&HeaderValue>, StatusCode> {
  let origin = singleton(headers, header::ORIGIN)?;
  // Origin-less API calls still need the login capability (e.g. native OAuth relay
  // and media requests). An explicit origin must be one of the packaged WebViews.
  if origin.is_some_and(|h| !h.to_str().is_ok_and(app_origin)) {
    return Err(StatusCode::FORBIDDEN);
  }
  Ok(origin)
}
fn request_upgrade(req: &Request) -> Result<bool, StatusCode> {
  let connection_upgrade = req
    .headers()
    .get_all(header::CONNECTION)
    .iter()
    .filter_map(|value| value.to_str().ok())
    .flat_map(|value| value.split(','))
    .any(|name| name.trim().eq_ignore_ascii_case("upgrade"));
  match singleton(req.headers(), header::UPGRADE)? {
    None if !connection_upgrade => Ok(false),
    Some(value)
      if connection_upgrade
        && req.method() == Method::GET
        && value.as_bytes().eq_ignore_ascii_case(b"websocket") =>
    {
      Ok(true)
    }
    _ => Err(StatusCode::FORBIDDEN),
  }
}

#[derive(Clone, Copy)]
struct Preview<'a> {
  host: &'a str,
  label: &'a str,
}
impl Preview<'_> {
  fn admit(self, req: &Request, upgrade: bool) -> Result<(), StatusCode> {
    let origin = singleton(req.headers(), header::ORIGIN)?;
    let expected = format!("http://{}", self.host);
    if req.headers().contains_key("service-worker")
      || origin.is_some_and(|value| value != expected.as_str())
    {
      return Err(StatusCode::FORBIDDEN);
    }
    if !upgrade && matches!(*req.method(), Method::GET | Method::HEAD | Method::OPTIONS) {
      // Embedding and subresource reads often do not send Origin.
      return Ok(());
    }
    let site = singleton(req.headers(), FETCH_SITE)?;
    if site.is_some_and(|value| value != "same-origin" && value != "none") {
      return Err(StatusCode::FORBIDDEN);
    }
    // WebSocket is GET but is not a read: require its exact browser Origin.
    // For ordinary writes support WebViews that omit Origin on same-origin requests.
    let allowed = if upgrade {
      origin.is_some()
    } else {
      matches!(
        *req.method(),
        Method::POST | Method::PUT | Method::PATCH | Method::DELETE
      ) && (origin.is_some() || site.is_some_and(|value| value == "same-origin"))
    };
    if !allowed {
      return Err(StatusCode::FORBIDDEN);
    }
    Ok(())
  }
}

async fn dispatch(State(bridge): State<Bridge>, req: Request) -> Response {
  // Core sets this on requests leaving a preview for its opted-in local website.
  // Do not enter either branch if that hop lands back on this bridge.
  if req.headers().contains_key(SITE_HOP) || req.method() == Method::CONNECT {
    return StatusCode::FORBIDDEN.into_response();
  }
  if req.uri().scheme().is_some()
    || req.uri().authority().is_some()
    || !req.uri().path().starts_with('/')
  {
    return StatusCode::BAD_REQUEST.into_response();
  }
  let Ok(Some(host)) = singleton(req.headers(), header::HOST).map(|h| h.cloned()) else {
    return StatusCode::MISDIRECTED_REQUEST.into_response();
  };
  let Ok(host) = host.to_str() else {
    return StatusCode::MISDIRECTED_REQUEST.into_response();
  };
  let upgrade = match request_upgrade(&req) {
    Ok(value) => value,
    Err(status) => return status.into_response(),
  };
  if let Some(label) = bridge.preview_label(host) {
    let preview = Preview { host, label };
    if let Err(status) = preview.admit(&req, upgrade) {
      return status.into_response();
    }
    let Some(session) = bridge.current.read().unwrap().clone() else {
      return StatusCode::UNAUTHORIZED.into_response();
    };
    if !session
      .views
      .read()
      .unwrap()
      .get(label)
      .is_some_and(|end| *end > std::time::Instant::now())
    {
      return StatusCode::GONE.into_response();
    }
    let path = req
      .uri()
      .path_and_query()
      .map_or("/", |p| p.as_str())
      .to_owned();
    return match forward(
      &session,
      req,
      path,
      bridge.proxy.as_ref(),
      Some(preview),
      upgrade,
    )
    .await
    {
      Ok(res) => res,
      Err(_) => StatusCode::BAD_GATEWAY.into_response(),
    };
  }
  if host != bridge.authority {
    return StatusCode::MISDIRECTED_REQUEST.into_response();
  }
  let origin = match bridge_origin(req.headers()) {
    Ok(value) => value.cloned(),
    Err(status) => return status.into_response(),
  };
  let Some(session) = bridge.current.read().unwrap().clone() else {
    return StatusCode::UNAUTHORIZED.into_response();
  };
  let prefix = format!("/{}/api", session.secret);
  let Some(suffix) = req.uri().path().strip_prefix(&prefix) else {
    return StatusCode::FORBIDDEN.into_response();
  };
  if !suffix.is_empty() && !suffix.starts_with('/') {
    return StatusCode::NOT_FOUND.into_response();
  }
  let path = match req.uri().query() {
    Some(q) => format!("{suffix}?{q}"),
    None => suffix.to_owned(),
  };
  let (opening_view, closing_view) = match (req.method(), website_route(suffix)) {
    (&Method::POST, Some(WebsiteRoute::Open)) => (true, None),
    (&Method::DELETE, Some(WebsiteRoute::Close(label))) => (false, Some(label.to_owned())),
    _ => (false, None),
  };
  let mut res = if req.method() == Method::OPTIONS {
    StatusCode::NO_CONTENT.into_response()
  } else {
    match forward(&session, req, path, bridge.proxy.as_ref(), None, upgrade).await {
      Ok(res) => res,
      Err(_) => StatusCode::BAD_GATEWAY.into_response(),
    }
  };
  if opening_view
    && res.status().is_success()
    && let Ok(Some(label)) = singleton(res.headers(), "x-wish-site")
    && let Ok(label) = label.to_str()
    && site_label(label)
  {
    let now = std::time::Instant::now();
    let mut views = session.views.write().unwrap();
    views.retain(|_, until| *until > now);
    views.insert(label.to_owned(), now + Duration::from_secs(3600));
  }
  if res.status().is_success()
    && let Some(label) = closing_view
  {
    session.views.write().unwrap().remove(&label);
  }
  let h = res.headers_mut();
  if let Some(origin) = origin {
    h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    h.insert(
      header::ACCESS_CONTROL_ALLOW_METHODS,
      HeaderValue::from_static("GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS"),
    );
    h.insert(
      header::ACCESS_CONTROL_ALLOW_HEADERS,
      HeaderValue::from_static("*, Authorization, X-Wish-Api-Contract"),
    );
    h.insert(
      header::ACCESS_CONTROL_EXPOSE_HEADERS,
      HeaderValue::from_static("*"),
    );
  }
  res
}
async fn transport(
  target: &Target,
  preview_origin: Option<&url::Url>,
  proxy: Option<&url::Url>,
) -> Result<device_proxy::Socket> {
  match target {
    Target::Ssh(h, port) => Ok(Box::new(
      h.channel_open_direct_tcpip("localhost", u32::from(*port), "127.0.0.1", 0)
        .await?
        .into_stream(),
    )),
    Target::Http(url) => {
      let url = preview_origin.unwrap_or(url);
      let host = url
        .host_str()
        .context("missing host")?
        .trim_matches(['[', ']']);
      let tcp = device_proxy::connect(
        proxy,
        host,
        url.port_or_known_default().context("missing port")?,
      )
      .await?;
      if url.scheme() == "https" {
        static TLS: std::sync::LazyLock<tokio_rustls::TlsConnector> =
          std::sync::LazyLock::new(|| {
            let roots =
              rustls::RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
            tokio_rustls::TlsConnector::from(Arc::new(
              rustls::ClientConfig::builder()
                .with_root_certificates(roots)
                .with_no_client_auth(),
            ))
          });
        let name = rustls::pki_types::ServerName::try_from(host.to_owned())?;
        Ok(Box::new(TLS.connect(name, tcp).await?))
      } else {
        Ok(tcp)
      }
    }
  }
}
fn preview_auth_cookie(name: &str) -> bool {
  matches!(name, "wish_view" | "wish_view_partitioned")
}
fn preview_site_cookie(name: &str) -> bool {
  name
    .strip_prefix("wish_up_")
    .is_some_and(|name| !name.is_empty())
}
fn cookie_name(pair: &str) -> Option<&str> {
  pair.split_once('=').map(|(name, _)| name.trim_ascii())
}
fn isolate_request_cookies(headers: &mut HeaderMap) {
  // Core's preview protocol namespaces development-site cookies. Do not send
  // unrelated cookies from the WebView's jar to the configured backend.
  let cookies = headers
    .get_all(header::COOKIE)
    .iter()
    .filter_map(|value| value.to_str().ok())
    .flat_map(|value| value.split(';'))
    .map(str::trim_ascii)
    .filter(|pair| {
      cookie_name(pair).is_some_and(|name| preview_auth_cookie(name) || preview_site_cookie(name))
    })
    .collect::<Vec<_>>()
    .join("; ");
  headers.remove(header::COOKIE);
  if !cookies.is_empty()
    && let Ok(value) = cookies.parse()
  {
    headers.insert(header::COOKIE, value);
  }
}
fn preview_set_cookie(value: &HeaderValue, bootstrap: bool) -> Option<HeaderValue> {
  let mut parts = value.to_str().ok()?.split(';');
  let pair = parts.next()?.trim_ascii();
  let name = cookie_name(pair)?;
  if !(preview_site_cookie(name) || bootstrap && preview_auth_cookie(name)) {
    return None;
  }
  // Never let an upstream cookie escape this label. Keep other attributes
  // (notably Path, HttpOnly, SameSite, Secure and Partitioned) intact.
  let mut cookie = pair.to_owned();
  for part in parts {
    let attr = part.split_once('=').map_or(part, |(attr, _)| attr);
    if !attr.trim_ascii().eq_ignore_ascii_case("domain") {
      cookie.push(';');
      cookie.push_str(part);
    }
  }
  cookie.parse().ok()
}
#[derive(Clone, Copy)]
enum ResponseCookies {
  None,
  Site,
  Bootstrap,
}
fn isolate_response(headers: &mut HeaderMap, cookies: ResponseCookies) {
  // Only the bridge can grant browser access to the native API. Neither the API
  // nor a preview may set cookies on other hosts / clear the shared cookie jar.
  for name in [
    "access-control-allow-origin",
    "access-control-allow-credentials",
    "set-cookie2",
    "clear-site-data",
  ] {
    headers.remove(name);
  }
  let filtered = headers
    .get_all(header::SET_COOKIE)
    .iter()
    .filter_map(|value| match cookies {
      ResponseCookies::None => None,
      ResponseCookies::Site => preview_set_cookie(value, false),
      ResponseCookies::Bootstrap => preview_set_cookie(value, true),
    })
    .collect::<Vec<_>>();
  headers.remove(header::SET_COOKIE);
  for value in filtered {
    headers.append(header::SET_COOKIE, value);
  }
}
fn prepare_headers(
  headers: &mut HeaderMap,
  target: &Target,
  preview: Option<Preview<'_>>,
  bootstrap: bool,
) -> Result<Option<url::Url>> {
  headers.remove(PREVIEW_LOOPBACK);
  for name in [
    "referer",
    "accept-encoding",
    "proxy-authorization",
    "forwarded",
  ] {
    headers.remove(name);
  }
  let forwarded = headers
    .keys()
    .filter(|name| name.as_str().starts_with("x-forwarded-"))
    .cloned()
    .collect::<Vec<_>>();
  for name in forwarded {
    headers.remove(name);
  }
  let Some(preview) = preview else {
    headers.remove(header::ORIGIN);
    headers.remove(header::COOKIE);
    headers.remove(FETCH_SITE);
    let host = match target {
      Target::Ssh(_, port) => format!("localhost:{port}").parse()?,
      Target::Http(url) => url[url::Position::BeforeHost..url::Position::AfterPort].parse()?,
    };
    headers.insert(header::HOST, host);
    return Ok(None);
  };
  isolate_request_cookies(headers);
  headers.remove(header::AUTHORIZATION);
  headers.remove("x-wish-api-contract");
  if let Target::Http(url) = target
    && let Some(url::Host::Domain(domain)) = url.host()
    && !domain.eq_ignore_ascii_case("localhost")
  {
    let mut upstream = url.clone();
    upstream.set_host(Some(&format!("{}.{domain}", preview.label)))?;
    // Both dial and Host use the virtual hostname. Origin has already been
    // validated on the client-facing authority, regardless of transport.
    if headers.contains_key(header::ORIGIN) {
      headers.insert(
        header::ORIGIN,
        upstream.origin().ascii_serialization().parse()?,
      );
    }
    if bootstrap {
      headers.insert(PREVIEW_LOOPBACK, HeaderValue::from_static("1"));
    }
    headers.insert(
      header::HOST,
      upstream[url::Position::BeforeHost..url::Position::AfterPort].parse()?,
    );
    return Ok(Some(upstream));
  }
  headers.insert(header::HOST, preview.host.parse()?);
  Ok(None)
}
async fn forward(
  session: &Session,
  mut req: Request,
  path: String,
  proxy: Option<&url::Url>,
  preview: Option<Preview<'_>>,
  upgrade: bool,
) -> Result<Response> {
  *req.uri_mut() = if preview.is_some() {
    path.parse()?
  } else {
    let base = match &session.target {
      Target::Ssh(_, _) => "/api",
      Target::Http(url) => url.path().trim_end_matches('/'),
    };
    format!("{base}{path}").parse()?
  };
  let downstream = upgrade.then(|| hyper::upgrade::on(&mut req));
  let bootstrap = preview.is_some()
    && req.method() == Method::GET
    && !upgrade
    && req
      .uri()
      .path()
      .strip_prefix("/.wish-open/")
      .is_some_and(|secret| lowercase_hex(secret, 32));
  let preview_origin = prepare_headers(req.headers_mut(), &session.target, preview, bootstrap)?;
  let stream = tokio::time::timeout(
    Duration::from_secs(20),
    transport(&session.target, preview_origin.as_ref(), proxy),
  )
  .await??;
  let (mut sender, connection) =
    hyper::client::conn::http1::handshake(TokioIo::new(stream)).await?;
  let stop = session.stop.clone();
  tokio::spawn(async move {
    tokio::select! { _=stop.cancelled()=>{}, _=connection.with_upgrades()=>{} }
  });
  let mut res = sender.send_request(req).await?;
  let cookies = if bootstrap && res.status().is_success() {
    ResponseCookies::Bootstrap
  } else if preview.is_some() {
    ResponseCookies::Site
  } else {
    ResponseCookies::None
  };
  isolate_response(res.headers_mut(), cookies);
  if res.status() == StatusCode::SWITCHING_PROTOCOLS {
    let downstream = downstream.context("unexpected upgrade")?;
    let upstream = hyper::upgrade::on(&mut res);
    let stop = session.stop.clone();
    tokio::spawn(async move {
      if let Ok((local, remote)) = tokio::try_join!(downstream, upstream) {
        let (mut local, mut remote) = (TokioIo::new(local), TokioIo::new(remote));
        tokio::select! {_=stop.cancelled()=>{},_=tokio::io::copy_bidirectional(&mut local,&mut remote)=>{}}
      }
    });
  }
  Ok(res.map(Body::new))
}
pub fn http_target(address: &str) -> Result<Target> {
  let mut url = url::Url::parse(address)?;
  ensure!(
    matches!(url.scheme(), "http" | "https")
      && url.has_host()
      && url.username().is_empty()
      && url.password().is_none()
      && url.query().is_none()
      && url.fragment().is_none(),
    "Expected an HTTP(S) server address"
  );
  let path = url.path().trim_end_matches('/');
  if !path.ends_with("/api") {
    url.set_path(&format!("{path}/api"));
  }
  Ok(Target::Http(url))
}

#[cfg(test)]
mod tests {
  use super::*;
  use tokio::io::{AsyncReadExt, AsyncWriteExt};
  use tokio::net::TcpStream;

  async fn call(host: &str, path: &str, origin: &str) -> String {
    let mut tcp = TcpStream::connect(host).await.unwrap();
    tcp.write_all(format!("GET {path} HTTP/1.1\r\nHost: {host}\r\nOrigin: {origin}\r\nCookie: device-only=test\r\nConnection: close\r\n\r\n").as_bytes()).await.unwrap();
    let mut out = String::new();
    tcp.read_to_string(&mut out).await.unwrap();
    out
  }

  #[tokio::test]
  async fn only_the_current_local_app_session_reaches_the_configured_backend() {
    let api = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let target = format!("http://{}/mount", api.local_addr().unwrap());
    let bridge = Bridge::start(None).await.unwrap();
    bridge.install(http_target(&target).unwrap());
    let first = bridge.base().unwrap();
    bridge.install(http_target(&target).unwrap());
    let url = url::Url::parse(&bridge.base().unwrap()).unwrap();
    let old = url::Url::parse(&first).unwrap();
    let host = &bridge.authority;
    assert!(
      call(host, old.path(), "tauri://localhost")
        .await
        .starts_with("HTTP/1.1 403")
    );
    assert!(
      call(host, url.path(), "https://unrelated.invalid")
        .await
        .starts_with("HTTP/1.1 403")
    );
    let server = tokio::spawn(async move {
      let (mut socket, _) = api.accept().await.unwrap();
      let mut bytes = Vec::new();
      while !bytes.ends_with(b"\r\n\r\n") {
        bytes.push(socket.read_u8().await.unwrap());
      }
      let request = String::from_utf8(bytes).unwrap().to_lowercase();
      assert!(request.starts_with("get /mount/api/version?source=app http/1.1"));
      assert!(!request.contains("cookie:") && !request.contains("origin:"));
      socket
        .write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 4\r\nSet-Cookie: upstream=x\r\n\r\nwish")
        .await
        .unwrap();
    });
    let res = call(
      host,
      &format!("{}/version?source=app", url.path()),
      "tauri://localhost",
    )
    .await;
    assert!(res.ends_with("wish") && !res.to_lowercase().contains("set-cookie"));
    assert!(res.contains("tauri://localhost"));
    server.await.unwrap();
    bridge.close();
    assert!(
      call(host, url.path(), "tauri://localhost")
        .await
        .starts_with("HTTP/1.1 401")
    );
  }
  #[tokio::test]
  async fn streams_events_and_relays_app_and_preview_upgrades() {
    let api = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let bridge = Bridge::start(None).await.unwrap();
    bridge.install(http_target(&format!("http://{}", api.local_addr().unwrap())).unwrap());
    let base = url::Url::parse(&bridge.base().unwrap()).unwrap();
    let (_, port) = bridge.authority.rsplit_once(':').unwrap();
    let host = format!("{LABEL}.localhost:{port}");
    bridge
      .current
      .read()
      .unwrap()
      .as_ref()
      .unwrap()
      .views
      .write()
      .unwrap()
      .insert(
        LABEL.to_owned(),
        std::time::Instant::now() + Duration::from_secs(60),
      );
    let (release, wait) = tokio::sync::oneshot::channel();
    let server = tokio::spawn(async move {
      let (mut sse, _) = api.accept().await.unwrap();
      read_head(&mut sse).await;
      sse.write_all(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\ndata: ready\n\n").await.unwrap();
      wait.await.unwrap();
      drop(sse);
      for expected in ["/api/sessions/id/terminal/socket", "/site/socket"] {
        let (mut ws, _) = api.accept().await.unwrap();
        let head = read_head(&mut ws).await.to_ascii_lowercase();
        assert!(head.starts_with(&format!("get {expected} http/1.1\r\n")));
        assert!(head.contains("upgrade: websocket"));
        assert_eq!(
          head.contains("cookie: wish_view=grant"),
          expected == "/site/socket"
        );
        ws.write_all(
          b"HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n",
        )
        .await
        .unwrap();
        let mut ping = [0; 4];
        ws.read_exact(&mut ping).await.unwrap();
        assert_eq!(&ping, b"ping");
        ws.write_all(b"pong").await.unwrap();
      }
    });
    tokio::time::timeout(Duration::from_secs(5), async {
      let mut sse = TcpStream::connect(&bridge.authority).await.unwrap();
      sse.write_all(format!("GET {}/events HTTP/1.1\r\nHost: {}\r\nConnection: close\r\n\r\n",base.path(),bridge.authority).as_bytes()).await.unwrap();
      assert!(read_head(&mut sse).await.contains("200 OK"));
      let mut event = Vec::new();
      while !event.ends_with(b"data: ready\n\n") {
        event.push(sse.read_u8().await.unwrap())
      }
      release.send(()).unwrap();
      for (path, authority, origin) in [
        (format!("{}/sessions/id/terminal/socket", base.path()), &bridge.authority, "tauri://localhost".to_owned()),
        ("/site/socket".to_owned(), &host, format!("http://{host}")),
      ] {
        let mut ws = TcpStream::connect(&bridge.authority).await.unwrap();
        ws.write_all(format!("GET {path} HTTP/1.1\r\nHost: {authority}\r\nOrigin: {origin}\r\nCookie: wish_view=grant\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n").as_bytes()).await.unwrap();
        assert!(read_head(&mut ws).await.contains("101 Switching Protocols"));
        ws.write_all(b"ping").await.unwrap();
        let mut out = [0; 4];
        ws.read_exact(&mut out).await.unwrap();
        assert_eq!(&out, b"pong");
      }
      server.await.unwrap();
    }).await.expect("local streams should make progress before EOF");
  }
  async fn read_head(socket: &mut TcpStream) -> String {
    let mut bytes = Vec::new();
    while !bytes.ends_with(b"\r\n\r\n") {
      bytes.push(socket.read_u8().await.unwrap());
    }
    String::from_utf8(bytes).unwrap()
  }

  const LABEL: &str = "ws-0123456789abcdef0123456789abcdef";
  const HOST: &str = "ws-0123456789abcdef0123456789abcdef.localhost:8888";
  const ORIGIN: &str = "http://ws-0123456789abcdef0123456789abcdef.localhost:8888";
  const PREVIEW: Preview<'_> = Preview {
    host: HOST,
    label: LABEL,
  };

  #[test]
  fn api_accepts_only_the_existing_webview_origins_or_no_origin() {
    for (origin, allowed) in [
      (None, true),
      (Some("tauri://localhost"), true),
      (Some("http://tauri.localhost"), true),
      (Some("https://tauri.localhost"), true),
      (Some("null"), false),
      (Some(ORIGIN), false),
      (Some("tauri://localhost https://other.invalid"), false),
      (Some("http://tauri.localhost.invalid"), false),
    ] {
      let mut headers = HeaderMap::new();
      if let Some(origin) = origin {
        headers.append(header::ORIGIN, HeaderValue::from_static(origin));
      }
      assert_eq!(bridge_origin(&headers).is_ok(), allowed, "{origin:?}");
    }
    let mut headers = HeaderMap::new();
    for _ in 0..2 {
      headers.append(
        header::ORIGIN,
        HeaderValue::from_static("tauri://localhost"),
      );
    }
    assert_eq!(bridge_origin(&headers), Err(StatusCode::FORBIDDEN));
  }

  #[test]
  fn preview_distinguishes_embed_reads_and_same_origin_writes_and_websockets() {
    let sibling = "http://ws-fedcba9876543210fedcba9876543210.localhost:8888";
    for (method, ws, origin, site, allowed) in [
      (Method::GET, false, None, Some("cross-site"), true),
      (Method::HEAD, false, None, None, true),
      (Method::OPTIONS, false, Some(ORIGIN), None, true),
      (Method::OPTIONS, false, Some(sibling), None, false),
      (Method::POST, false, Some(ORIGIN), None, true),
      (Method::POST, false, Some(ORIGIN), Some("same-origin"), true),
      (Method::PUT, false, None, Some("same-origin"), true),
      (Method::PATCH, false, Some(ORIGIN), Some("none"), true),
      (
        Method::DELETE,
        false,
        Some(ORIGIN),
        Some("same-site"),
        false,
      ),
      (Method::POST, false, Some(sibling), Some("same-site"), false),
      (
        Method::POST,
        false,
        Some("null"),
        Some("same-origin"),
        false,
      ),
      (Method::POST, false, Some("tauri://localhost"), None, false),
      (Method::POST, false, None, None, false),
      (Method::POST, false, None, Some("none"), false),
      (Method::TRACE, false, Some(ORIGIN), None, false),
      (Method::GET, true, Some(ORIGIN), Some("same-origin"), true),
      (Method::GET, true, Some(ORIGIN), None, true),
      (Method::GET, true, None, Some("same-origin"), false),
      (Method::GET, true, Some(sibling), Some("same-site"), false),
      (Method::GET, true, Some(ORIGIN), Some("cross-site"), false),
    ] {
      let mut req = Request::builder().method(method.clone()).uri("/site");
      if let Some(origin) = origin {
        req = req.header(header::ORIGIN, origin);
      }
      if let Some(site) = site {
        req = req.header(FETCH_SITE, site);
      }
      if ws {
        req = req
          .header(header::CONNECTION, "keep-alive, Upgrade")
          .header(header::UPGRADE, "websocket");
      }
      let req = req.body(Body::empty()).unwrap();
      assert_eq!(request_upgrade(&req), Ok(ws));
      assert_eq!(
        PREVIEW.admit(&req, ws).is_ok(),
        allowed,
        "{method} {ws} {origin:?} {site:?}"
      );
    }
    let mut req = Request::builder()
      .method(Method::POST)
      .header(FETCH_SITE, "same-origin")
      .header(FETCH_SITE, "same-origin")
      .body(Body::empty())
      .unwrap();
    assert_eq!(PREVIEW.admit(&req, false), Err(StatusCode::FORBIDDEN));
    req.headers_mut().remove(FETCH_SITE);
    for _ in 0..2 {
      req
        .headers_mut()
        .append(header::ORIGIN, HeaderValue::from_static(ORIGIN));
    }
    assert_eq!(PREVIEW.admit(&req, false), Err(StatusCode::FORBIDDEN));
  }

  #[test]
  fn http_preview_uses_remote_virtual_host_and_origin() {
    // Test the authority transformation without DNS, a proxy, or an upstream connection.
    let target = http_target("https://wish.invalid:8443/base/api").unwrap();
    let req = Request::builder()
      .method(Method::POST)
      .header(header::HOST, HOST)
      .header(header::ORIGIN, ORIGIN)
      .header(FETCH_SITE, "same-origin")
      .header(
        header::COOKIE,
        "device=private; wish_view_partitioned=grant",
      )
      .header(header::COOKIE, "wish_up_preferences=a=b; unrelated=private")
      .header(header::AUTHORIZATION, "Bearer private")
      .header("x-wish-api-contract", "1")
      .header("x-forwarded-proto", "https")
      .header(PREVIEW_LOOPBACK, "user input")
      .body(Body::empty())
      .unwrap();
    PREVIEW.admit(&req, false).unwrap();
    let mut headers = req.headers().clone();
    let upstream = prepare_headers(&mut headers, &target, Some(PREVIEW), false)
      .unwrap()
      .unwrap();
    let authority = format!("{LABEL}.wish.invalid:8443");
    assert_eq!(
      upstream.host_str().unwrap(),
      format!("{LABEL}.wish.invalid")
    );
    assert_eq!(headers[header::HOST], authority.as_str());
    assert_eq!(
      headers[header::ORIGIN],
      format!("https://{authority}").as_str()
    );
    assert_eq!(headers[FETCH_SITE], "same-origin");
    assert_eq!(
      headers[header::COOKIE],
      "wish_view_partitioned=grant; wish_up_preferences=a=b"
    );
    for name in [
      "authorization",
      "x-wish-api-contract",
      "x-forwarded-proto",
      PREVIEW_LOOPBACK,
    ] {
      assert!(!headers.contains_key(name), "{name}");
    }
    let mut headers = HeaderMap::new();
    prepare_headers(&mut headers, &target, Some(PREVIEW), true).unwrap();
    assert_eq!(headers[PREVIEW_LOOPBACK], "1");
    assert!(!headers.contains_key(header::ORIGIN));
  }

  #[test]
  fn response_cookies_are_host_only_and_grant_cookies_are_bootstrap_only() {
    let mut headers = HeaderMap::new();
    for value in [
      "wish_view=grant; Path=/; HttpOnly; SameSite=Lax",
      "wish_view_partitioned=grant; Path=/; HttpOnly; SameSite=None; Secure; Partitioned",
      "wish_up_pref=dark; Path=/demo; DoMaIn = localhost; Expires=Wed, 01 Jan 2030 00:00:00 GMT",
      "device=private; Path=/",
    ] {
      headers.append(header::SET_COOKIE, HeaderValue::from_static(value));
    }
    for name in [
      "set-cookie2",
      "clear-site-data",
      "access-control-allow-origin",
      "access-control-allow-credentials",
    ] {
      headers.insert(name, HeaderValue::from_static("unused"));
    }
    let mut api = headers.clone();
    let mut site = headers.clone();
    isolate_response(&mut api, ResponseCookies::None);
    isolate_response(&mut site, ResponseCookies::Site);
    isolate_response(&mut headers, ResponseCookies::Bootstrap);
    let site_cookie = "wish_up_pref=dark; Path=/demo; Expires=Wed, 01 Jan 2030 00:00:00 GMT";
    assert!(api.is_empty());
    assert_eq!(
      site.get_all(header::SET_COOKIE).iter().collect::<Vec<_>>(),
      [site_cookie]
    );
    assert_eq!(
      headers
        .get_all(header::SET_COOKIE)
        .iter()
        .collect::<Vec<_>>(),
      [
        "wish_view=grant; Path=/; HttpOnly; SameSite=Lax",
        "wish_view_partitioned=grant; Path=/; HttpOnly; SameSite=None; Secure; Partitioned",
        site_cookie,
      ]
    );
    assert!(headers.keys().all(|name| name == header::SET_COOKIE));
  }

  #[tokio::test]
  async fn local_preview_opens_for_the_current_session_and_keeps_its_own_credentials() {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let bridge = Bridge::start(None).await.unwrap();
    let base = bridge
      .install(http_target(&format!("http://{}/mount", listener.local_addr().unwrap())).unwrap());
    let api = url::Url::parse(&base).unwrap();
    let (_, port) = bridge.authority.rsplit_once(':').unwrap();
    let host = format!("{LABEL}.localhost:{port}");
    let origin = format!("http://{host}");
    let route = format!("/sessions/demo/blobs/{}/website", "f".repeat(64));
    let open = format!("{}{route}", api.path());
    let close = format!("{open}/{LABEL}");
    let bootstrap = format!("/.wish-open/{}?secure=0", "e".repeat(32));
    let upstream = Router::new().fallback({
      let route = format!("/mount/api{route}");
      let close = format!("{route}/{LABEL}");
      let host = host.clone();
      let origin = origin.clone();
      let bootstrap = bootstrap.clone();
      move |req: Request| {
        let (route, close, host, origin, bootstrap) = (
          route.clone(),
          close.clone(),
          host.clone(),
          origin.clone(),
          bootstrap.clone(),
        );
        async move {
          match (req.method(), req.uri().path_and_query().unwrap().as_str()) {
            (&Method::POST, path) if path == route => {
              assert!(!req.headers().contains_key(header::COOKIE));
              assert!(!req.headers().contains_key(header::ORIGIN));
              assert_eq!(req.headers()[header::AUTHORIZATION], "Bearer fixture");
              ([("x-wish-site", LABEL)], "grant").into_response()
            }
            (&Method::GET, path) if path == bootstrap => {
              assert_eq!(req.headers()[header::HOST], host.as_str());
              assert!(!req.headers().contains_key(PREVIEW_LOOPBACK));
              (
                [(
                  header::SET_COOKIE,
                  "wish_view=grant; Path=/; HttpOnly; SameSite=Lax",
                )],
                "frame",
              )
                .into_response()
            }
            (&Method::POST, "/site?keep=query") => {
              assert_eq!(req.headers()[header::HOST], host.as_str());
              assert_eq!(req.headers()[header::ORIGIN], origin.as_str());
              assert_eq!(
                req.headers()[header::COOKIE],
                "wish_view=grant; wish_up_theme=dark"
              );
              assert!(!req.headers().contains_key(header::AUTHORIZATION));
              assert_eq!(
                axum::body::to_bytes(req.into_body(), 32)
                  .await
                  .unwrap()
                  .as_ref(),
                b"changes"
              );
              (
                [(
                  header::SET_COOKIE,
                  "wish_up_theme=light; Domain=localhost; Path=/",
                )],
                "saved",
              )
                .into_response()
            }
            (&Method::DELETE, path) if path == close => StatusCode::NO_CONTENT.into_response(),
            _ => panic!("unexpected mock upstream request"),
          }
        }
      }
    });
    let server = tokio::spawn(async move { axum::serve(listener, upstream).await.unwrap() });
    let app_req = |method, path: &str| {
      Request::builder()
        .method(method)
        .uri(path)
        .header(header::HOST, &bridge.authority)
        .header(header::ORIGIN, "tauri://localhost")
        .header(header::AUTHORIZATION, "Bearer fixture")
        .header(header::COOKIE, "device=app")
    };
    let site_req = |method, path: &str| {
      Request::builder()
        .method(method)
        .uri(path)
        .header(header::HOST, &host)
    };
    let get_bootstrap = || {
      site_req(Method::GET, &bootstrap)
        .header(FETCH_SITE, "cross-site")
        .header(PREVIEW_LOOPBACK, "user input")
        .body(Body::empty())
        .unwrap()
    };
    let dispatch = |req| dispatch(State(bridge.clone()), req);
    tokio::time::timeout(Duration::from_secs(5), async {
      assert_eq!(dispatch(get_bootstrap()).await.status(), StatusCode::GONE);
      let app = dispatch(app_req(Method::POST, &open).body(Body::empty()).unwrap()).await;
      assert_eq!(app.status(), StatusCode::OK);
      assert_eq!(
        app.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN],
        "tauri://localhost"
      );
      let frame = dispatch(get_bootstrap()).await;
      assert_eq!(frame.status(), StatusCode::OK);
      assert_eq!(
        frame.headers()[header::SET_COOKIE],
        "wish_view=grant; Path=/; HttpOnly; SameSite=Lax"
      );
      let changed = dispatch(
        site_req(Method::POST, "/site?keep=query")
          .header(header::ORIGIN, &origin)
          .header(FETCH_SITE, "same-origin")
          .header(
            header::COOKIE,
            "wish_view=grant; device=unrelated; wish_up_theme=dark",
          )
          .header(header::AUTHORIZATION, "Bearer unrelated")
          .body(Body::from("changes"))
          .unwrap(),
      )
      .await;
      assert_eq!(changed.status(), StatusCode::OK);
      assert_eq!(
        changed.headers()[header::SET_COOKIE],
        "wish_up_theme=light; Path=/"
      );
      for req in [
        app_req(Method::POST, &open).header(SITE_HOP, "1"),
        site_req(Method::GET, "/site").header(SITE_HOP, "1"),
        site_req(Method::GET, "/site")
          .header(SITE_HOP, "1")
          .header(header::ORIGIN, &origin)
          .header(header::CONNECTION, "upgrade")
          .header(header::UPGRADE, "websocket"),
      ] {
        assert_eq!(
          dispatch(req.body(Body::empty()).unwrap()).await.status(),
          StatusCode::FORBIDDEN
        );
      }
      let closed = dispatch(app_req(Method::DELETE, &close).body(Body::empty()).unwrap()).await;
      assert_eq!(closed.status(), StatusCode::NO_CONTENT);
      assert_eq!(dispatch(get_bootstrap()).await.status(), StatusCode::GONE);
    })
    .await
    .expect("isolated loopback requests timed out");
    server.abort();
  }
}
