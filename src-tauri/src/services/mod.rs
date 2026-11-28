pub mod assets;
pub mod backup;
pub mod bootstrap;
pub mod categories;
#[cfg(target_os = "macos")]
pub mod dock_menu;
pub mod export;
pub mod file_clipboard;
mod file_formats;
pub mod imports;
pub mod notes;
pub mod search;
pub mod security;
pub mod settings;
pub mod shutdown;
#[cfg(target_os = "macos")]
pub mod status_menu;
pub mod tags;
pub mod trash;
pub mod window;

#[cfg(test)]
mod performance_tests;
