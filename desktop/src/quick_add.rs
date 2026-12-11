//! Global Quick Add: a shortcut that opens a small capture box over whatever app is frontmost, and adds what is typed
//! into it to the absolute context.
//!
//! The box is a second window, labeled `quick-add`, that loads `quick-add.html`: one text input and none of the em
//! interface (see src/components/GlobalQuickAddBox.tsx). It is created hidden at startup, so that the shortcut only has
//! to show it, and its page has loaded by the time it does.
//! On macOS it is turned into a non-activating panel, the kind Spotlight and Alfred use, so that it takes the keyboard
//! without making em the frontmost app or raising the main window. Hiding it gives the keyboard back to the app that had
//! it.
//!
//! A captured text is queued here, and the main window is told to read the queue (see src/device/globalQuickAdd.ts).
//! A capture stays queued until the page confirms it has stored it, so a capture is not lost when storing fails, and the
//! page reads the queue again when it loads, so a capture made while the page was not listening, e.g. while it was still
//! loading, waits for it. On macOS the main window hides instead of closing, so there is always a page to read the queue.

use std::collections::VecDeque;
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, Runtime, State};

/// The label of the capture box's window.
pub const WINDOW_LABEL: &str = "quick-add";

/// The event that tells the main window that captures are waiting. It carries no payload: the page reads them with
/// `quick_add_captures`.
const CAPTURE_EVENT: &str = "global-quick-add";

/// The captured texts that the main window has not taken yet, oldest first.
#[derive(Default)]
pub struct Captures(Mutex<VecDeque<String>>);

impl Captures {
    /// Queues the text, trimmed. Text that is empty or only whitespace is not a thought, so it is not queued. Returns
    /// whether it was queued.
    fn push(&self, text: &str) -> bool {
        let text = text.trim();
        if text.is_empty() {
            return false;
        }
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .push_back(text.to_string());
        true
    }

    /// Returns every queued text, oldest first, without removing them.
    fn peek(&self) -> Vec<String> {
        self.0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
            .iter()
            .cloned()
            .collect()
    }

    /// Removes the oldest `count` texts, which the page has stored.
    fn remove(&self, count: usize) {
        let mut queue = self
            .0
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let count = count.min(queue.len());
        queue.drain(..count);
    }
}

/// Hides the capture box. The page clears its input when the box loses the keyboard.
fn hide_box<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
        if let Err(error) = window.hide() {
            eprintln!("Failed to hide the Quick Add box: {error}");
        }
    }
    #[cfg(target_os = "macos")]
    macos::let_main_window_take_keyboard(app, true);
}

/// Closes the capture box and queues its text for the main window, which is then told to take it.
#[tauri::command]
pub fn submit_quick_add<R: Runtime>(
    app: AppHandle<R>,
    captures: State<'_, Captures>,
    text: String,
) {
    hide_box(&app);
    if captures.push(&text) {
        if let Err(error) = app.emit_to("main", CAPTURE_EVENT, ()) {
            eprintln!("Failed to tell the main window about a Quick Add capture: {error}");
        }
    }
}

/// Closes the capture box without capturing anything, as Escape does.
#[tauri::command]
pub fn close_quick_add<R: Runtime>(app: AppHandle<R>) {
    hide_box(&app);
}

/// Hands the queued captures to the main window, which adds them to the absolute context. They stay queued until the
/// page confirms them with `remove_quick_add_captures`.
#[tauri::command]
pub fn quick_add_captures(captures: State<'_, Captures>) -> Vec<String> {
    captures.peek()
}

/// Removes the oldest `count` captures, which the main window has stored.
#[tauri::command]
pub fn remove_quick_add_captures(captures: State<'_, Captures>, count: usize) {
    captures.remove(count);
}

/// Whether the capture box has the keyboard. The system menu ignores its command items then, so that a shortcut typed
/// into the box, such as Command + Z, does not run a command in the main window. That includes an item clicked in the
/// menu bar while the box is open over em, which is left to run once the box is closed.
pub fn has_keyboard<R: Runtime>(app: &AppHandle<R>) -> bool {
    app.get_webview_window(WINDOW_LABEL)
        .is_some_and(|window| window.is_focused().unwrap_or(false))
}

#[cfg(target_os = "macos")]
pub use macos::{keep_main_window, plugin, setup};

/// The shortcut and the box's panel, which exist only on macOS for now.
#[cfg(target_os = "macos")]
mod macos {
    use std::sync::Mutex;
    use std::time::{Duration, Instant};

    use objc2::runtime::{AnyObject, NSObject};
    use objc2::{define_class, msg_send, ClassType, MainThreadOnly};
    use objc2_app_kit::{
        NSColor, NSPanel, NSResponder, NSStatusWindowLevel, NSWindow, NSWindowCollectionBehavior,
        NSWindowStyleMask,
    };
    use tauri::{
        AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Runtime, WebviewUrl,
        WebviewWindow, WebviewWindowBuilder, WindowEvent,
    };
    use tauri_plugin_global_shortcut::{ShortcutEvent, ShortcutState};

    use super::WINDOW_LABEL;

    /// The shortcut that opens and closes the capture box: Control + Option + Space. Command + Space is Spotlight,
    /// Option + Space is commonly Alfred, and Command + Control + A is Quick Add inside em.
    const SHORTCUT: &str = "Control+Alt+Space";

    /// The event that tells the capture box's page it is shown, so that it focuses its input.
    const SHOWN_EVENT: &str = "quick-add-box-shown";

    /// The capture box's size, in points.
    const WIDTH: f64 = 640.0;
    const HEIGHT: f64 = 64.0;

    /// The radius of the capture box's corners, in points. The box's page draws the glass sheet of em's dialogs
    /// (src/recipes/dialogRecipe.ts), whose corners have this radius.
    const RADIUS: f64 = 32.0;

    define_class!(
        // SAFETY:
        // - NSPanel has no subclassing requirements beyond those of NSWindow, which this class does not break.
        // - The class has no instance variables and does not implement Drop. make_panel swaps it in for the class of a
        //   window that is already allocated only when the window's memory is at least as large as it needs.
        #[unsafe(super(NSPanel, NSWindow, NSResponder, NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "EmQuickAddPanel"]
        struct QuickAddPanel;

        impl QuickAddPanel {
            /// A borderless window cannot take the keyboard unless it says it can.
            #[unsafe(method(canBecomeKeyWindow))]
            fn can_become_key_window(&self) -> bool {
                true
            }

            /// The box must never become the main window, which would take that role from em's own window.
            #[unsafe(method(canBecomeMainWindow))]
            fn can_become_main_window(&self) -> bool {
                false
            }
        }
    );

    /// Turns the box's window into a non-activating panel that floats over other apps, in every Space and over full
    /// screen apps. A non-activating panel takes the keyboard without making em the active app, so the app the user
    /// was in stays frontmost and gets the keyboard back when the panel hides.
    fn make_panel<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
        let window_ = window.clone();
        window.run_on_main_thread(move || {
            let ns_window = match window_.ns_window() {
                Ok(ns_window) => ns_window as *mut AnyObject,
                Err(error) => {
                    eprintln!("Failed to make the Quick Add box a panel: {error}");
                    return;
                }
            };
            // SAFETY: ns_window is the window's NSWindow, which outlives this closure since the window is held. This runs
            // on the main thread, where AppKit objects must be used.
            //
            // The window's class is tao's TaoWindow, an NSWindow subclass. Swapping in QuickAddPanel is how a window that
            // tao created becomes an NSPanel, as the tauri-nspanel plugin does it. The object's memory must be large
            // enough for NSPanel's instance variables, which is checked first. Swapping drops what TaoWindow adds:
            // - its canBecomeKeyWindow and canBecomeMainWindow, which QuickAddPanel answers itself;
            // - its sendEvent:, which only drags a window that is movable by its background, which the box is not;
            // - its `focusable` instance variable, which tao reads only in set_focusable. Nothing calls set_focusable on
            //   the box, and it must not, since tao would not find the variable on QuickAddPanel.
            unsafe {
                let current = (*ns_window).class();
                if QuickAddPanel::class().instance_size() > current.instance_size() {
                    eprintln!(
                        "The Quick Add box stays a normal window, since its {} is smaller than an NSPanel",
                        current.name().to_string_lossy()
                    );
                    return;
                }
                // The runtime's object_setClass, and not objc2's AnyObject::set_class, which also requires the new class
                // to be a subclass of the old one of the same size, and asserts the size in debug builds. QuickAddPanel
                // is an NSPanel and is smaller than TaoWindow, which the runtime allows.
                objc2::ffi::object_setClass(ns_window, QuickAddPanel::class());
                let panel = &*(ns_window as *const NSPanel);
                panel.setStyleMask(panel.styleMask() | NSWindowStyleMask::NonactivatingPanel);
                panel.setFloatingPanel(true);
                panel.setBecomesKeyOnlyIfNeeded(false);
                panel.setHidesOnDeactivate(false);
                panel.setLevel(NSStatusWindowLevel);
                // Round the corners by clipping the window's content, which needs no transparent webview. The window
                // itself is made clear, so that only the rounded content and its shadow are drawn.
                panel.setOpaque(false);
                panel.setBackgroundColor(Some(&NSColor::clearColor()));
                if let Some(view) = panel.contentView() {
                    view.setWantsLayer(true);
                    let layer: *mut AnyObject = msg_send![&*view, layer];
                    if !layer.is_null() {
                        let _: () = msg_send![layer, setCornerRadius: RADIUS];
                        let _: () = msg_send![layer, setMasksToBounds: true];
                    }
                }
                panel.setHasShadow(true);
                panel.invalidateShadow();
                panel.setCollectionBehavior(
                    NSWindowCollectionBehavior::CanJoinAllSpaces
                        | NSWindowCollectionBehavior::FullScreenAuxiliary
                        | NSWindowCollectionBehavior::Transient,
                );
            }
        })
    }

    /// Creates the capture box, hidden, and closes it whenever it loses the keyboard (see lost_keyboard).
    fn create_box<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
        let window =
            WebviewWindowBuilder::new(app, WINDOW_LABEL, WebviewUrl::App("quick-add.html".into()))
                .title("Quick Add")
                .inner_size(WIDTH, HEIGHT)
                .resizable(false)
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .visible(false)
                .focused(false)
                .build()?;
        make_panel(&window)?;

        let window_ = window.clone();
        window.on_window_event(move |event| {
            if let WindowEvent::Focused(false) = event {
                let window = window_.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(KEYBOARD_SETTLE);
                    let window_ = window.clone();
                    let _ = window.run_on_main_thread(move || lost_keyboard(&window_));
                });
            }
        });
        Ok(())
    }

    /// How long after the box loses the keyboard it is judged whether it has really lost it.
    const KEYBOARD_SETTLE: Duration = Duration::from_millis(150);

    /// How long after the box opens a loss of the keyboard is taken for macOS settling who has it, rather than the user
    /// moving it elsewhere, which cannot be done that fast.
    const OPENING: Duration = Duration::from_millis(500);

    /// How many times the box takes the keyboard back while it is opening, so that it cannot fight another app over it.
    const TAKE_BACKS: u8 = 2;

    /// When the box last opened.
    static SHOWN_AT: Mutex<Option<Instant>> = Mutex::new(None);

    /// How many times the box has taken the keyboard back since it last opened.
    static TAKEN_BACK: Mutex<u8> = Mutex::new(0);

    /// Closes the box if it has lost the keyboard.
    ///
    /// Right after the box opens, macOS can take the keyboard from it for a few milliseconds, give it to em's main
    /// window, or give it back to the panel that the box opened over, such as Spotlight. The Focused(false) event for that
    /// can arrive after the box has the keyboard again, so closing on the event alone closed the box as soon as it opened.
    /// Instead the box closes only if, once the keyboard has settled, it is still open without the keyboard. While it is
    /// opening, it takes the keyboard back instead, a limited number of times.
    fn lost_keyboard<R: Runtime>(window: &WebviewWindow<R>) {
        let Ok(ns_window) = window.ns_window() else {
            return;
        };
        // SAFETY: ns_window is the window's NSWindow, which outlives this call since the window is held. This runs on the
        // main thread, where AppKit objects must be used.
        let ns_window = unsafe { &*(ns_window as *const NSWindow) };
        if !ns_window.isVisible() || ns_window.isKeyWindow() {
            return;
        }
        let opening = SHOWN_AT
            .lock()
            .ok()
            .and_then(|shown| *shown)
            .is_some_and(|shown| shown.elapsed() < OPENING);
        let take_back = opening
            && TAKEN_BACK.lock().is_ok_and(|mut taken| {
                *taken += 1;
                *taken <= TAKE_BACKS
            });
        if take_back {
            ns_window.makeKeyWindow();
        } else {
            if let Err(error) = window.hide() {
                eprintln!("Failed to hide the Quick Add box: {error}");
            }
            let_main_window_take_keyboard(window.app_handle(), true);
        }
    }

    /// Whether em's main window can take the keyboard. It cannot while the box is open. When the box opens over a panel
    /// that takes the keyboard back for a moment, such as Spotlight showing results, macOS would otherwise give the
    /// keyboard to em's main window in between. macOS then remembers em's main window, instead of the panel, as where the
    /// keyboard was before the box, and gives the keyboard to the frontmost app when the box closes instead of back to
    /// the panel.
    pub fn let_main_window_take_keyboard<R: Runtime>(app: &AppHandle<R>, focusable: bool) {
        if let Some(main) = app.get_webview_window("main") {
            if let Err(error) = main.set_focusable(focusable) {
                eprintln!("Failed to set whether em's main window can take the keyboard: {error}");
            }
        }
    }

    /// Centers the box on the display that has the pointer, which is the display the user is working on.
    fn center_on_pointer_display<R: Runtime>(window: &WebviewWindow<R>) -> tauri::Result<()> {
        let pointer = window.cursor_position()?;
        let Some(monitor) = window
            .monitor_from_point(pointer.x, pointer.y)?
            .or(window.primary_monitor()?)
        else {
            return Ok(());
        };
        // Position in points, which macOS lays out displays in, so that no display's scale factor is applied to
        // another's coordinates.
        let scale = monitor.scale_factor();
        let size = monitor.size().to_logical::<f64>(scale);
        let origin = monitor.position().to_logical::<f64>(scale);
        window.set_size(LogicalSize::new(WIDTH, HEIGHT))?;
        window.set_position(LogicalPosition::new(
            origin.x + (size.width - WIDTH) / 2.0,
            origin.y + (size.height - HEIGHT) / 2.0,
        ))
    }

    /// Opens the capture box, or closes it if it is open.
    fn toggle_box<R: Runtime>(app: &AppHandle<R>) {
        let Some(window) = app.get_webview_window(WINDOW_LABEL) else {
            return;
        };
        let result = if window.is_visible().unwrap_or(false) {
            let result = window.hide();
            let_main_window_take_keyboard(app, true);
            result
        } else {
            let_main_window_take_keyboard(app, false);
            if let Ok(mut shown) = SHOWN_AT.lock() {
                *shown = Some(Instant::now());
            }
            if let Ok(mut taken) = TAKEN_BACK.lock() {
                *taken = 0;
            }
            center_on_pointer_display(&window)
                // show makes the panel the key window without activating em. set_focus would activate em.
                .and_then(|()| window.show())
                .and_then(|()| window.emit_to(WINDOW_LABEL, SHOWN_EVENT, ()))
        };
        if let Err(error) = result {
            eprintln!("Failed to toggle the Quick Add box: {error}");
        }
    }

    /// The global shortcut plugin, with the Global Quick Add shortcut registered.
    pub fn plugin<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
        tauri_plugin_global_shortcut::Builder::new()
            .with_shortcut(SHORTCUT)
            .expect("the Global Quick Add shortcut is valid")
            .with_handler(|app, _shortcut, event: ShortcutEvent| {
                if event.state == ShortcutState::Pressed {
                    toggle_box(app);
                }
            })
            .build()
    }

    /// Creates the capture box at startup.
    pub fn setup<R: Runtime>(app: &tauri::App<R>) -> tauri::Result<()> {
        create_box(app.handle())
    }

    /// Hides the main window instead of closing it, as macOS apps do, so that its page is still there to take
    /// captures. Clicking the Dock icon shows it again (see lib.rs).
    pub fn keep_main_window<R: Runtime>(window: &tauri::Window<R>, event: &WindowEvent) {
        if let WindowEvent::CloseRequested { api, .. } = event {
            if window.label() == "main" {
                api.prevent_close();
                let _ = window.hide();
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::Captures;

    #[test]
    fn captures_are_read_oldest_first() {
        let captures = Captures::default();
        assert!(captures.push("buy milk"));
        assert!(captures.push("call Sam"));
        assert_eq!(captures.peek(), ["buy milk", "call Sam"]);
    }

    #[test]
    fn captures_stay_queued_until_they_are_removed() {
        let captures = Captures::default();
        captures.push("buy milk");
        assert_eq!(captures.peek(), ["buy milk"]);
        assert_eq!(captures.peek(), ["buy milk"]);
        captures.remove(1);
        assert!(captures.peek().is_empty());
    }

    #[test]
    fn removing_leaves_a_capture_made_after_the_read() {
        let captures = Captures::default();
        captures.push("first");
        let read = captures.peek();
        captures.push("second");
        captures.remove(read.len());
        assert_eq!(captures.peek(), ["second"]);
    }

    #[test]
    fn removing_more_than_is_queued_empties_the_queue() {
        let captures = Captures::default();
        captures.push("buy milk");
        captures.remove(5);
        assert!(captures.peek().is_empty());
    }

    #[test]
    fn a_capture_is_trimmed() {
        let captures = Captures::default();
        assert!(captures.push("  buy milk \n"));
        assert_eq!(captures.peek(), ["buy milk"]);
    }

    #[test]
    fn empty_or_whitespace_only_text_is_not_captured() {
        let captures = Captures::default();
        assert!(!captures.push(""));
        assert!(!captures.push(" \t\n"));
        assert!(captures.peek().is_empty());
    }
}
