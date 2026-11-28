use tauri::{AppHandle, Manager, State};

use crate::domain::bootstrap::{BootstrapCommandError, BootstrapSnapshot};
#[cfg(target_os = "macos")]
use crate::domain::settings::AppLanguage;
use crate::services::bootstrap::BootstrapService;
#[cfg(target_os = "macos")]
use crate::services::dock_menu::DockMenu;
use crate::services::shutdown::ShutdownState;
#[cfg(target_os = "macos")]
use crate::services::status_menu::StatusMenu;
use crate::services::window;

#[tauri::command]
pub async fn bootstrap_app(app: AppHandle) -> Result<BootstrapSnapshot, BootstrapCommandError> {
    let data_directory = app
        .path()
        .app_data_dir()
        .map_err(|error| BootstrapCommandError::data_directory_unavailable(error.to_string()))?;

    let snapshot = tauri::async_runtime::spawn_blocking(move || {
        BootstrapService::new(data_directory).bootstrap()
    })
    .await
    .map_err(|_| BootstrapCommandError::bootstrap_failed())?
    .map_err(BootstrapCommandError::from)?;

    #[cfg(target_os = "macos")]
    DockMenu::refresh(&app).await;

    Ok(snapshot)
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) -> Result<(), BootstrapCommandError> {
    window::show_main_window(&app)
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn hide_main_window(app: AppHandle) -> Result<(), BootstrapCommandError> {
    window::hide_main_window(&app)
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn take_new_note_request(status_menu: State<'_, StatusMenu>) -> bool {
    status_menu.take_new_note_request()
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn take_open_note_request(dock_menu: State<'_, DockMenu>) -> Option<String> {
    dock_menu.take_open_note_request()
}

#[cfg(target_os = "macos")]
#[tauri::command]
pub fn set_status_menu_language(
    status_menu: State<'_, StatusMenu>,
    dock_menu: State<'_, DockMenu>,
    language: AppLanguage,
) -> Result<(), BootstrapCommandError> {
    dock_menu.set_language(language);
    status_menu
        .set_language(language)
        .map_err(|_| BootstrapCommandError::bootstrap_failed())
}

#[tauri::command]
pub async fn exit_application(
    app: AppHandle,
    shutdown: State<'_, ShutdownState>,
) -> Result<(), BootstrapCommandError> {
    shutdown.inner().clone().exit(app).await
}
