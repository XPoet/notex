mod macos;

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};

use crate::domain::notes::RecentNote;
use crate::domain::settings::AppLanguage;
use crate::services::notes::NotesService;
use crate::services::security::AccessState;
use crate::services::shutdown::ShutdownState;
use crate::services::window::{MAIN_WINDOW_LABEL, show_main_window};

const OPEN_NOTE_REQUESTED_EVENT: &str = "notex-open-note-requested";

#[derive(Default)]
struct MenuState {
    generation: u64,
    language: Option<AppLanguage>,
    notes: Vec<RecentNote>,
    displayed_note_ids: Vec<String>,
    pending_note_id: Option<String>,
}

#[derive(Default)]
pub(crate) struct DockMenu(Mutex<MenuState>);

impl DockMenu {
    pub(crate) fn install(app: &AppHandle) {
        app.manage(Self::default());
        if let Err(error) = macos::install(app) {
            eprintln!("NoteX: {error}");
        }
    }

    pub(crate) async fn refresh(app: &AppHandle) {
        if !Self::can_show(app) {
            return;
        }
        let Ok(directory) = app.path().app_data_dir() else {
            return;
        };
        let dock = app.state::<Self>();
        let Some(generation) = dock.0.lock().ok().map(|mut state| {
            state.generation += 1;
            state.generation
        }) else {
            return;
        };

        let notes = tauri::async_runtime::spawn_blocking(move || {
            NotesService::new(&directory).recent_edited()
        })
        .await
        .ok()
        .and_then(Result::ok)
        .unwrap_or_default();

        if let Some(mut state) = dock
            .0
            .lock()
            .ok()
            .filter(|state| state.generation == generation)
        {
            state.notes = notes;
        }
    }

    pub(crate) fn set_language(&self, language: AppLanguage) {
        if let Ok(mut state) = self.0.lock() {
            state.language = Some(language);
        }
    }

    pub(crate) fn take_open_note_request(&self) -> Option<String> {
        self.0.lock().ok()?.pending_note_id.take()
    }

    fn snapshot(app: &AppHandle) -> Option<(AppLanguage, Vec<RecentNote>)> {
        if !Self::can_show(app) {
            return None;
        }
        let dock = app.state::<Self>();
        let mut state = dock.0.lock().ok()?;
        state.displayed_note_ids = state.notes.iter().map(|note| note.id.clone()).collect();
        Some((
            state.language.unwrap_or(AppLanguage::English),
            state.notes.clone(),
        ))
    }

    fn open_note(app: &AppHandle, index: usize) {
        if !Self::can_show(app) || show_main_window(app).is_err() {
            return;
        }
        let dock = app.state::<Self>();
        if let Ok(mut state) = dock.0.lock() {
            state.pending_note_id = state.displayed_note_ids.get(index).cloned();
        }
        let _ = app.emit_to(MAIN_WINDOW_LABEL, OPEN_NOTE_REQUESTED_EVENT, ());
    }

    fn can_show(app: &AppHandle) -> bool {
        app.state::<AccessState>().is_unlocked() && !app.state::<ShutdownState>().is_shutting_down()
    }
}
