use sqlx::{sqlite::SqliteConnectOptions, Pool, Sqlite};
use std::fs;
use tauri::AppHandle;
use tauri::Manager;

#[derive(Clone)]
pub struct BusDb(pub Pool<Sqlite>);

pub async fn init_bus_db(app_handle: &AppHandle) -> Result<BusDb, Box<dyn std::error::Error>> {
    let app_dir = app_handle
        .path()
        .app_data_dir()
        .map_err(|_| "Could not find app data directory")?;

    if !app_dir.exists() {
        fs::create_dir_all(&app_dir)?;
    }

    // ISOLATED DATABASE!
    // We do not use project_manager.db anymore, so the bus can be easily extracted in the future.
    let db_path = app_dir.join("gotongx_bus.db");

    let options = SqliteConnectOptions::new()
        .filename(db_path)
        .create_if_missing(true);

    let pool = Pool::connect_with(options).await?;

    // ═══════════════════════════════════════════════
    // GO-TONGX Central Core Bus DB Schemas
    // ═══════════════════════════════════════════════

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS tasks (
            task_id TEXT PRIMARY KEY,
            action_name TEXT NOT NULL,
            caller_id TEXT NOT NULL,
            target_node TEXT NOT NULL,
            status TEXT NOT NULL,
            params TEXT,
            result TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );",
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS node_leases (
            instance_id TEXT PRIMARY KEY,
            node_type TEXT NOT NULL,
            status TEXT NOT NULL,
            lease_ttl_ms INTEGER NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            last_ping_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );",
    )
    .execute(&pool)
    .await?;

    sqlx::query(
        "CREATE TABLE IF NOT EXISTS trace_audit_logs (
            trace_id TEXT PRIMARY KEY,
            event_type TEXT NOT NULL,
            source_app TEXT NOT NULL,
            payload TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );",
    )
    .execute(&pool)
    .await?;

    // MVP P2 Deferred
    sqlx::query(
        "CREATE TABLE IF NOT EXISTS event_outbox (
            event_id TEXT PRIMARY KEY,
            event_scope TEXT NOT NULL,
            payload TEXT NOT NULL,
            status TEXT DEFAULT 'pending',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );",
    )
    .execute(&pool)
    .await?;

    Ok(BusDb(pool))
}
