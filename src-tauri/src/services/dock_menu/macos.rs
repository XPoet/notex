use std::ffi::{CStr, CString, c_char, c_void};
use std::ptr::null_mut;
use std::sync::OnceLock;

use tauri::AppHandle;
use thiserror::Error;

use super::DockMenu;
use crate::domain::notes::RECENT_NOTE_LIMIT;
use crate::domain::settings::AppLanguage;

type Object = *mut c_void;
type Selector = *mut c_void;

static APP: OnceLock<AppHandle> = OnceLock::new();

// Dock 派发动作时不传菜单项，因此用不同的 selector 对应本次显示的笔记位置。
const NOTE_ACTIONS: [&CStr; RECENT_NOTE_LIMIT as usize] = [
    c"notexOpenRecentNote0:",
    c"notexOpenRecentNote1:",
    c"notexOpenRecentNote2:",
    c"notexOpenRecentNote3:",
    c"notexOpenRecentNote4:",
    c"notexOpenRecentNote5:",
    c"notexOpenRecentNote6:",
    c"notexOpenRecentNote7:",
    c"notexOpenRecentNote8:",
    c"notexOpenRecentNote9:",
];

#[link(name = "objc")]
unsafe extern "C" {
    fn objc_getClass(name: *const c_char) -> Object;
    fn object_getClass(object: Object) -> Object;
    fn sel_registerName(name: *const c_char) -> Selector;
    fn class_addMethod(
        class: Object,
        name: Selector,
        implementation: *const c_void,
        types: *const c_char,
    ) -> bool;
    fn objc_msgSend();
}

#[derive(Debug, Error)]
#[error("无法注册 macOS 程序坞菜单。")]
pub(super) struct DockMenuUnavailable;

pub(super) fn install(app: &AppHandle) -> Result<(), DockMenuUnavailable> {
    // SAFETY: Tauri 的 setup 在主线程运行，NSApplication 已持有 Tao 的代理。
    // 只为该代理的类添加新方法，不替换既有方法。编码与回调的参数及返回值对应。
    unsafe {
        let application = send_object(
            objc_getClass(c"NSApplication".as_ptr()),
            c"sharedApplication",
        );
        let delegate = send_object(application, c"delegate");
        let class = object_getClass(delegate);
        if class.is_null() {
            return Err(DockMenuUnavailable);
        }
        for action in NOTE_ACTIONS {
            if !class_addMethod(
                class,
                sel_registerName(action.as_ptr()),
                open_note as *const c_void,
                c"v@:@".as_ptr(),
            ) {
                return Err(DockMenuUnavailable);
            }
        }
        if !class_addMethod(
            class,
            sel_registerName(c"applicationDockMenu:".as_ptr()),
            application_dock_menu as *const c_void,
            c"@@:@".as_ptr(),
        ) {
            return Err(DockMenuUnavailable);
        }
    }
    APP.set(app.clone()).map_err(|_| DockMenuUnavailable)
}

extern "C" fn application_dock_menu(delegate: Object, _: Selector, _: Object) -> Object {
    let Some((language, notes)) = APP.get().and_then(DockMenu::snapshot) else {
        return null_mut();
    };
    if notes.is_empty() {
        return null_mut();
    }
    let (heading, untitled) = match language {
        AppLanguage::SimplifiedChinese => (c"最近编辑", c"无标题笔记"),
        AppLanguage::TraditionalChinese => (c"最近編輯", c"無標題筆記"),
        AppLanguage::English => (c"Recently Edited", c"Untitled Note"),
    };
    // SAFETY: AppKit 在主线程调用代理。返回的 NSMenu 遵循该方法的 +0 所有权约定。
    unsafe {
        let menu = send_object(
            send_object(objc_getClass(c"NSMenu".as_ptr()), c"new"),
            c"autorelease",
        );
        add_item(menu, heading, null_mut());
        for (note, action) in notes.iter().zip(NOTE_ACTIONS) {
            let title = menu_title(&note.title);
            let item = add_item(
                menu,
                title.as_deref().unwrap_or(untitled),
                sel_registerName(action.as_ptr()),
            );
            let set_target: unsafe extern "C" fn(Object, Selector, Object) =
                std::mem::transmute(objc_msgSend as *const ());
            set_target(item, sel_registerName(c"setTarget:".as_ptr()), delegate);
        }
        menu
    }
}

extern "C" fn open_note(_: Object, action: Selector, _: Object) {
    let Some(app) = APP.get() else {
        return;
    };
    if let Some(index) = NOTE_ACTIONS.iter().position(|name| {
        // SAFETY: 声明中的 selector 名称均为静态、以 NUL 结尾的字符串。
        unsafe { sel_registerName(name.as_ptr()) == action }
    }) {
        DockMenu::open_note(app, index);
    }
}

fn menu_title(title: &str) -> Option<CString> {
    let single_line = title.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut characters = single_line.chars();
    let mut text: String = characters.by_ref().take(60).collect();
    if characters.next().is_some() {
        text.push('…');
    }
    if text.is_empty() {
        return None;
    }
    CString::new(text.replace('\0', "�")).ok()
}

unsafe fn send_object(receiver: Object, name: &CStr) -> Object {
    // SAFETY: 调用方仅传入无参数且返回 Objective-C 对象的已知方法。
    unsafe {
        let send: unsafe extern "C" fn(Object, Selector) -> Object =
            std::mem::transmute(objc_msgSend as *const ());
        send(receiver, sel_registerName(name.as_ptr()))
    }
}

unsafe fn ns_string(value: &CStr) -> Object {
    // SAFETY: NSString 在调用期间复制有效 UTF-8 C 字符串。
    unsafe {
        let send: unsafe extern "C" fn(Object, Selector, *const c_char) -> Object =
            std::mem::transmute(objc_msgSend as *const ());
        send(
            objc_getClass(c"NSString".as_ptr()),
            sel_registerName(c"stringWithUTF8String:".as_ptr()),
            value.as_ptr(),
        )
    }
}

unsafe fn add_item(menu: Object, title: &CStr, action: Selector) -> Object {
    // SAFETY: menu 为 NSMenu，标题和空快捷键均是 NSString，action 可为 NULL。
    unsafe {
        let send: unsafe extern "C" fn(Object, Selector, Object, Selector, Object) -> Object =
            std::mem::transmute(objc_msgSend as *const ());
        send(
            menu,
            sel_registerName(c"addItemWithTitle:action:keyEquivalent:".as_ptr()),
            ns_string(title),
            action,
            ns_string(c""),
        )
    }
}
