use crate::bridge::Bridge;
use tauri::{App, AppHandle, Manager, WebviewWindowBuilder, webview::NewWindowResponse};
use tauri_plugin_opener::OpenerExt;
use url::{Position, Url};

fn web_url(url: &Url) -> bool {
  matches!(url.scheme(), "http" | "https") && url.host().is_some()
}

async fn open_url(app: AppHandle, url: String, in_app: bool) -> Result<(), String> {
  #[cfg(target_os = "ios")]
  {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let opener_app = app.clone();
    let with = in_app.then_some("inAppBrowser");
    app
      .run_on_main_thread(move || {
        let _ = tx.send(
          opener_app
            .opener()
            .open_url(url, with)
            .map_err(|e| e.to_string()),
        );
      })
      .map_err(|e| e.to_string())?;
    return rx.await.map_err(|e| e.to_string())?;
  }
  #[cfg(not(target_os = "ios"))]
  {
    let _ = in_app;
    tauri::async_runtime::spawn_blocking(move || app.opener().open_url(url, None::<&str>))
      .await
      .map_err(|e| e.to_string())?
      .map_err(|e| e.to_string())
  }
}

#[tauri::command]
pub async fn open_external_url(
  app: AppHandle,
  url: Url,
  in_app: Option<bool>,
) -> Result<(), String> {
  if !web_url(&url) || app.state::<Bridge>().owns_url(&url) {
    return Err("Expected an external HTTP or HTTPS link".into());
  }
  open_url(app, url.to_string(), in_app.unwrap_or(false)).await
}

#[cfg(desktop)]
#[tauri::command]
pub fn focus_main_window(app: AppHandle) -> Result<(), String> {
  if let Some(window) = app.get_webview_window("main") {
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
  }
  Ok(())
}

fn open_navigation(app: &AppHandle, url: &Url) {
  if web_url(url) {
    let app = app.clone();
    let url = url.clone();
    tauri::async_runtime::spawn(async move {
      if let Err(error) = open_external_url(app, url, None).await {
        eprintln!("Could not open external browser: {error}");
      }
    });
  }
}

pub fn create_main_window(app: &App) -> tauri::Result<()> {
  let handle = app.handle().clone();
  let bridge = app.state::<Bridge>().inner().clone();
  let config = &app.config().app.windows[0];
  let window = WebviewWindowBuilder::from_config(app, config)?.on_navigation(move |url| {
    let origin = &url[..Position::BeforePath];
    if matches!(
      origin,
      "tauri://localhost" | "http://tauri.localhost" | "https://tauri.localhost"
    ) || bridge.owns_url(url)
      || matches!(url.as_str(), "about:blank" | "about:srcdoc")
    {
      return true;
    }
    open_navigation(&handle, url);
    false
  });
  let handle = app.handle().clone();
  let _main = window
    .on_new_window(move |url, _| {
      open_navigation(&handle, &url);
      NewWindowResponse::Deny
    })
    .build()?;
  #[cfg(target_os = "ios")]
  _main.with_webview(|webview| {
    // SAFETY: Tauri runs this callback on the main thread with a live WKWebView.
    // Let WebKit own the interactive gesture, including cancellation and previews.
    unsafe {
      let view = webview.inner().cast::<objc2::runtime::AnyObject>();
      let _: () = objc2::msg_send![view, setAllowsBackForwardNavigationGestures: true];
    }
  })?;
  Ok(())
}
