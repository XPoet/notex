use std::sync::atomic::{AtomicBool, Ordering};

use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, MenuItemKind, PredefinedMenuItem, WINDOW_SUBMENU_ID};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::domain::settings::AppLanguage;
use crate::services::shutdown::ShutdownState;
use crate::services::window::{MAIN_WINDOW_LABEL, show_main_window};

const NEW_NOTE_ID: &str = "status-menu-new-note";
const SHOW_ID: &str = "status-menu-show";
const QUIT_ID: &str = "status-menu-quit";
const NEW_NOTE_REQUESTED_EVENT: &str = "notex-new-note-requested";

pub struct StatusMenu {
    new_note: MenuItem<Wry>,
    show: MenuItem<Wry>,
    quit: MenuItem<Wry>,
    pending_new_note: AtomicBool,
}

impl StatusMenu {
    pub fn install(app: &AppHandle) -> tauri::Result<()> {
        let (new_note, show, quit) = Self::labels(AppLanguage::English);
        let new_note = MenuItem::with_id(app, NEW_NOTE_ID, new_note, true, Some("Cmd+N"))?;
        let show = MenuItem::with_id(app, SHOW_ID, show, true, Some("Cmd+Shift+O"))?;
        let quit = MenuItem::with_id(app, QUIT_ID, quit, true, Some("Cmd+Q"))?;
        let separator = PredefinedMenuItem::separator(app)?;
        let menu = Menu::with_items(app, &[&new_note, &show, &separator, &quit])?;

        // 状态栏菜单收起时，AppKit 从应用菜单派发快捷键。
        if let Some(app_menu) = app.menu() {
            if let Some(window_menu) = app_menu
                .get(WINDOW_SUBMENU_ID)
                .as_ref()
                .and_then(MenuItemKind::as_submenu)
            {
                window_menu.insert_items(&[&new_note, &show, &separator], 0)?;
            }

            // Tauri 默认应用子菜单位于首位，末项是 AppKit 的直接退出命令。
            let items = app_menu.items()?;
            if let Some(application) = items.first().and_then(MenuItemKind::as_submenu) {
                if let Some(default_quit) = application
                    .items()?
                    .last()
                    .and_then(MenuItemKind::as_predefined_menuitem)
                {
                    application.remove(default_quit)?;
                }
                application.append(&quit)?;
            }
        }

        let icon = image::load_from_memory_with_format(
            include_bytes!("../../icons/tray-template.png"),
            image::ImageFormat::Png,
        )
        .map_err(|error| tauri::Error::InvalidIcon(std::io::Error::other(error)))?
        .into_rgba8();
        let (width, height) = icon.dimensions();

        app.manage(Self {
            new_note,
            show,
            quit,
            pending_new_note: AtomicBool::default(),
        });
        TrayIconBuilder::with_id("notex-status-menu")
            .icon(Image::new_owned(icon.into_raw(), width, height))
            .icon_as_template(true)
            .tooltip("NoteX")
            .menu(&menu)
            .show_menu_on_left_click(true)
            .on_menu_event(|app, event| match event.id().as_ref() {
                NEW_NOTE_ID if !app.state::<ShutdownState>().is_shutting_down() => {
                    if show_main_window(app).is_ok() {
                        app.state::<Self>()
                            .pending_new_note
                            .store(true, Ordering::Release);
                        let _ = app.emit_to(MAIN_WINDOW_LABEL, NEW_NOTE_REQUESTED_EVENT, ());
                    }
                }
                SHOW_ID => {
                    let _ = show_main_window(app);
                }
                QUIT_ID => app.state::<ShutdownState>().request(app),
                _ => {}
            })
            .build(app)?;
        Ok(())
    }

    pub fn take_new_note_request(&self) -> bool {
        self.pending_new_note.swap(false, Ordering::AcqRel)
    }

    pub fn set_language(&self, language: AppLanguage) -> tauri::Result<()> {
        let (new_note, show, quit) = Self::labels(language);
        self.new_note.set_text(new_note)?;
        self.show.set_text(show)?;
        self.quit.set_text(quit)
    }

    fn labels(language: AppLanguage) -> (&'static str, &'static str, &'static str) {
        match language {
            AppLanguage::SimplifiedChinese => ("新建笔记", "显示 NoteX", "退出 NoteX"),
            AppLanguage::TraditionalChinese => ("新增筆記", "顯示 NoteX", "結束 NoteX"),
            AppLanguage::English => ("New Note", "Show NoteX", "Quit NoteX"),
        }
    }
}
