use ledger_app::SystemClock;
use tauri::State;

use super::{
    AnomalyReportDto, ConfirmTransactionAnomalyInput, TransactionAnomalyConfirmationDto,
    UnconfirmTransactionAnomalyInput,
};
use crate::{commands::AppState, error::CommandError};

#[tauri::command]
#[specta::specta]
pub async fn get_anomaly_report(
    state: State<'_, AppState>,
) -> Result<AnomalyReportDto, CommandError> {
    let store = state.store().await?;
    let report = ledger_app::anomaly_report(&store, &store, &store, &store, &store, &SystemClock)
        .await
        .map(|report| AnomalyReportDto::from(&report))
        .map_err(CommandError::from);
    state.forget_after_tampering(&store, report).await
}

#[tauri::command]
#[specta::specta]
pub async fn confirm_transaction_anomaly(
    state: State<'_, AppState>,
    input: ConfirmTransactionAnomalyInput,
) -> Result<TransactionAnomalyConfirmationDto, CommandError> {
    let store = state.store().await?;
    let confirmed = ledger_app::confirm_transaction_anomaly(
        &store,
        &store,
        &SystemClock,
        input.seq,
        input.code.into(),
        input.status.into(),
        input.note.as_deref(),
    )
    .await
    .map(|confirmation| TransactionAnomalyConfirmationDto::from(&confirmation))
    .map_err(CommandError::from);
    state.forget_after_tampering(&store, confirmed).await
}

#[tauri::command]
#[specta::specta]
pub async fn unconfirm_transaction_anomaly(
    state: State<'_, AppState>,
    input: UnconfirmTransactionAnomalyInput,
) -> Result<bool, CommandError> {
    let store = state.store().await?;
    Ok(ledger_app::unconfirm_transaction_anomaly(&store, input.seq, input.code.into()).await?)
}

#[tauri::command]
#[specta::specta]
pub async fn list_transaction_anomaly_confirmations(
    state: State<'_, AppState>,
) -> Result<Vec<TransactionAnomalyConfirmationDto>, CommandError> {
    let store = state.store().await?;
    Ok(ledger_app::list_transaction_anomaly_confirmations(&store)
        .await?
        .iter()
        .map(Into::into)
        .collect())
}
