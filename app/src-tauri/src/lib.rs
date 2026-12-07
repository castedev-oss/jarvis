// Guscio Tauri di Jarvis: icona nella barra dei menu, scorciatoia globale,
// finestra overlay e finestra a schermo intero. Il server Bun gira come sidecar.

use std::net::TcpStream;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

const SERVER: &str = "http://127.0.0.1:7777";
const OVERLAY_W: f64 = 520.0;
const OVERLAY_H: f64 = 220.0;
const MARGINE: f64 = 16.0;

#[derive(Default)]
struct Stato {
    server: Mutex<Option<CommandChild>>,
    mic_spento: Mutex<bool>,
}

/// Manda una riga JSON al server sullo stdin del sidecar.
fn al_server(app: &AppHandle, json: serde_json::Value) {
    let stato = app.state::<Stato>();
    let mut guard = stato.server.lock().unwrap();
    match guard.as_mut() {
        Some(figlio) => {
            let mut riga = json.to_string();
            riga.push('\n');
            if let Err(e) = figlio.write(riga.as_bytes()) {
                eprintln!("jarvis: scrittura al server fallita: {e}");
            }
        }
        None => eprintln!("jarvis: server esterno, comando non inviato: {json}"),
    }
}

fn aspetta_server(max: Duration) -> bool {
    let inizio = Instant::now();
    while inizio.elapsed() < max {
        if TcpStream::connect_timeout(&"127.0.0.1:7777".parse().unwrap(), Duration::from_millis(200)).is_ok() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    false
}

fn avvia_server(app: &AppHandle) -> tauri::Result<()> {
    if std::env::var("JARVIS_SERVER_ESTERNO").is_ok() {
        println!("jarvis: uso il server già avviato (JARVIS_SERVER_ESTERNO)");
        return Ok(());
    }
    let (mut rx, figlio) = app
        .shell()
        .sidecar("jarvis-server")
        .map_err(|e| tauri::Error::Anyhow(e.into()))?
        .env("JARVIS_SIDECAR", "1")
        .spawn()
        .map_err(|e| tauri::Error::Anyhow(e.into()))?;
    *app.state::<Stato>().server.lock().unwrap() = Some(figlio);
    tauri::async_runtime::spawn(async move {
        while let Some(ev) = rx.recv().await {
            match ev {
                CommandEvent::Stdout(l) => print!("[server] {}", String::from_utf8_lossy(&l)),
                CommandEvent::Stderr(l) => eprint!("[server] {}", String::from_utf8_lossy(&l)),
                CommandEvent::Terminated(t) => eprintln!("[server] terminato: {:?}", t.code),
                _ => {}
            }
        }
    });
    Ok(())
}

fn crea_finestre(app: &AppHandle) -> tauri::Result<()> {
    let url = |p: &str| WebviewUrl::External(format!("{SERVER}{p}").parse().unwrap());

    let overlay = WebviewWindowBuilder::new(app, "overlay", url("/overlay"))
        .title("Jarvis")
        .inner_size(OVERLAY_W, OVERLAY_H)
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible_on_all_workspaces(true)
        .focused(false)
        .visible(false)
        .build()?;
    overlay.set_ignore_cursor_events(true)?;
    posiziona_overlay(&overlay)?;

    WebviewWindowBuilder::new(app, "schermo", url("/schermo"))
        .title("Jarvis")
        .background_color(tauri::window::Color(7, 8, 10, 255))
        .decorations(false)
        .visible(false)
        .build()?;
    Ok(())
}

/// In alto a destra del monitor principale, sotto la barra dei menu.
fn posiziona_overlay(w: &WebviewWindow) -> tauri::Result<()> {
    if let Some(m) = w.primary_monitor()? {
        let scala = m.scale_factor();
        let area = m.work_area();
        let x = area.position.x as f64 / scala + area.size.width as f64 / scala - OVERLAY_W - MARGINE;
        let y = area.position.y as f64 / scala + MARGINE;
        w.set_position(tauri::LogicalPosition::new(x, y))?;
    }
    Ok(())
}

fn finestre_visibili(app: &AppHandle) {
    let vis = |l: &str| app.get_webview_window(l).and_then(|w| w.is_visible().ok()).unwrap_or(false);
    al_server(app, serde_json::json!({ "t": "vista", "overlay": vis("overlay"), "schermo": vis("schermo") }));
}

fn mostra_overlay(app: &AppHandle, mostra: bool) {
    if let Some(w) = app.get_webview_window("overlay") {
        let _ = if mostra { posiziona_overlay(&w).and_then(|_| w.show()) } else { w.hide() };
    }
    finestre_visibili(app);
}

fn apri_schermo(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("schermo") {
        // Fullscreen "semplice": niente nuovo Space né animazione, funziona anche senza bordi.
        // Un'app "accessory" non diventa mai l'app attiva, e allora macOS lascia
        // sopra la barra dei menu di un'altra app. Diventiamo "regular" finché è aperto.
        #[cfg(target_os = "macos")]
        let _ = app.set_activation_policy(tauri::ActivationPolicy::Regular);
        let _ = w.show();
        let _ = w.set_focus();
        let _ = w.set_simple_fullscreen(true);
        // Esc dalla pagina arriva solo se il WebView ha il fuoco, e macOS non glielo dà
        // finché l'utente non clicca. Finché lo schermo intero è aperto, Esc è del guscio.
        let _ = app.global_shortcut().register(esc());
    }
    finestre_visibili(app);
}

fn esc() -> Shortcut {
    Shortcut::new(None, Code::Escape)
}

#[tauri::command]
fn chiudi_schermo(app: AppHandle) {
    if app.global_shortcut().is_registered(esc()) {
        let _ = app.global_shortcut().unregister(esc());
    }
    if let Some(w) = app.get_webview_window("schermo") {
        let _ = w.set_simple_fullscreen(false);
        let _ = w.hide();
    }
    #[cfg(target_os = "macos")]
    let _ = app.set_activation_policy(tauri::ActivationPolicy::Accessory);
    finestre_visibili(&app);
}

#[cfg(debug_assertions)]
fn prova_menu(app: AppHandle) {
    let passo = |nome: &str, secondi: u64| {
        println!("prova: {nome}");
        std::thread::sleep(Duration::from_secs(secondi));
    };
    passo("inizio", 2);
    let h = app.clone();
    let _ = app.run_on_main_thread(move || mostra_overlay(&h, true));
    passo("overlay visibile", 4);
    let h = app.clone();
    let _ = app.run_on_main_thread(move || al_server(&h, serde_json::json!({ "t": "mic", "acceso": false })));
    passo("microfono spento", 1);
    let h = app.clone();
    let _ = app.run_on_main_thread(move || apri_schermo(&h));
    passo("schermo intero", 5);
    let h = app.clone();
    let _ = app.run_on_main_thread(move || chiudi_schermo(h));
    passo("schermo chiuso", 3);
    let h = app.clone();
    let _ = app.run_on_main_thread(move || h.exit(0));
}

pub fn run() {
    let alt_spazio = Shortcut::new(Some(Modifiers::ALT), Code::Space);

    let app = tauri::Builder::default()
        .manage(Stato::default())
        .plugin(tauri_plugin_shell::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, sc, ev| {
                    if ev.state() != ShortcutState::Pressed {
                        return;
                    }
                    if sc == &alt_spazio {
                        mostra_overlay(app, true);
                        al_server(app, serde_json::json!({ "t": "scorciatoia" }));
                    } else if sc == &esc() {
                        chiudi_schermo(app.clone());
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![chiudi_schermo])
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);

            let h = app.handle().clone();
            avvia_server(&h)?;
            if !aspetta_server(Duration::from_secs(10)) {
                eprintln!("jarvis: il server non risponde su {SERVER}");
            }
            crea_finestre(&h)?;

            let voce_overlay = CheckMenuItem::with_id(app, "overlay", "Overlay", true, false, None::<&str>)?;
            let voce_schermo = MenuItem::with_id(app, "schermo", "Schermo intero", true, None::<&str>)?;
            let voce_mic = CheckMenuItem::with_id(app, "mic", "Microfono spento", true, false, None::<&str>)?;
            let voce_esci = MenuItem::with_id(app, "esci", "Esci", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[
                &voce_overlay, &voce_schermo, &voce_mic,
                &PredefinedMenuItem::separator(app)?, &voce_esci,
            ])?;

            let icona = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?;
            let vo = voce_overlay.clone();
            TrayIconBuilder::with_id("jarvis")
                .icon_templated(icona)
                .tooltip("Jarvis")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(move |app, ev| match ev.id().as_ref() {
                    "overlay" => {
                        let vis = app.get_webview_window("overlay").and_then(|w| w.is_visible().ok()).unwrap_or(false);
                        mostra_overlay(app, !vis);
                        let _ = vo.set_checked(!vis);
                    }
                    "schermo" => apri_schermo(app),
                    "mic" => {
                        let stato = app.state::<Stato>();
                        let spento = {
                            let mut m = stato.mic_spento.lock().unwrap();
                            *m = !*m;
                            *m
                        };
                        al_server(app, serde_json::json!({ "t": "mic", "acceso": !spento }));
                    }
                    "esci" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            app.global_shortcut().register(alt_spazio)?;

            // Solo in debug: JARVIS_PROVA=1 esegue le azioni del menu in sequenza, per i test;
            // JARVIS_PROVA=schermo|overlay apre solo quella finestra.
            #[cfg(debug_assertions)]
            match std::env::var("JARVIS_PROVA").as_deref() {
                Ok("schermo") => {
                    // come dal menu: dopo l'avvio, non dentro setup
                    let h = app.handle().clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_secs(2));
                        let h2 = h.clone();
                        let _ = h.run_on_main_thread(move || apri_schermo(&h2));
                    });
                }
                Ok("overlay") => mostra_overlay(app.handle(), true),
                Ok(_) => {
                    let h = app.handle().clone();
                    std::thread::spawn(move || prova_menu(h));
                }
                Err(_) => {}
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("avvio dell'app Tauri");

    app.run(|app, ev| {
        if let RunEvent::Exit = ev {
            if let Some(figlio) = app.state::<Stato>().server.lock().unwrap().take() {
                let _ = figlio.kill();
            }
        }
    });
}
