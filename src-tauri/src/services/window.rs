use tauri::{AppHandle, Manager, WebviewWindow};

use crate::domain::bootstrap::BootstrapCommandError;
use crate::services::shutdown::ShutdownState;

pub const MAIN_WINDOW_LABEL: &str = "main";

#[cfg(target_os = "macos")]
pub const HIDE_WINDOW_REQUESTED_EVENT: &str = "notex-hide-window-requested";

fn main_window(app: &AppHandle) -> Result<WebviewWindow, BootstrapCommandError> {
    app.get_webview_window(MAIN_WINDOW_LABEL)
        .ok_or_else(BootstrapCommandError::bootstrap_failed)
}

pub fn show_main_window(app: &AppHandle) -> Result<(), BootstrapCommandError> {
    if app.state::<ShutdownState>().is_shutting_down() {
        return Ok(());
    }

    let window = main_window(app)?;
    (|| {
        if window.is_minimized()? {
            window.unminimize()?;
        }
        window.show()?;
        window.set_focus()
    })()
    .map_err(|_| BootstrapCommandError::bootstrap_failed())
}

#[cfg(target_os = "macos")]
pub fn hide_main_window(app: &AppHandle) -> Result<(), BootstrapCommandError> {
    main_window(app)?
        .hide()
        .map_err(|_| BootstrapCommandError::bootstrap_failed())
}
