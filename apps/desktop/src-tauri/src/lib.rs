use std::error::Error;

use tauri::Wry;
use tauri_specta::{Builder, collect_commands};

#[cfg(debug_assertions)]
const BINDINGS_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../src/bindings.ts");

#[tauri::command]
#[specta::specta]
fn app_version() -> String {
    env!("CARGO_PKG_VERSION").to_owned()
}

fn specta_builder() -> Builder<Wry> {
    Builder::<Wry>::new().commands(collect_commands![app_version])
}

pub fn run() -> Result<(), Box<dyn Error>> {
    let builder = specta_builder();

    #[cfg(debug_assertions)]
    builder.export(specta_typescript::Typescript::default(), BINDINGS_PATH)?;

    tauri::Builder::default()
        .invoke_handler(builder.invoke_handler())
        .run(tauri::generate_context!())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typescript_bindings_export() -> Result<(), Box<dyn Error>> {
        specta_builder().export(specta_typescript::Typescript::default(), BINDINGS_PATH)?;
        Ok(())
    }
}
