use std::time::Duration;

use axum::{
    extract::{
        Path, WebSocketUpgrade,
        ws::{CloseFrame, Message, WebSocket},
    },
    response::Response,
};
use russh::{ChannelMsg, client};
use tokio::time::timeout;

use crate::{
    BoxError, invalid_data,
    remote::{Environment, PinnedKey, Remote},
};

const MAX_INPUT: usize = 64 * 1024;

pub async fn upgrade(Path(environment): Path<Environment>, upgrade: WebSocketUpgrade) -> Response {
    upgrade
        .max_message_size(MAX_INPUT)
        .max_frame_size(MAX_INPUT)
        .max_write_buffer_size(1024 * 1024)
        .on_upgrade(move |mut socket| async move {
            let code = match terminal(&mut socket, environment).await {
                Ok(()) => 1000,
                Err(_) => 1011,
            };
            let _ = socket
                .send(Message::Close(Some(CloseFrame {
                    code,
                    reason: "".into(),
                })))
                .await;
        })
}

async fn open(
    environment: Environment,
) -> Result<(client::Handle<PinnedKey>, russh::Channel<client::Msg>), BoxError> {
    let (session, _) = Remote::connect(environment).await?;
    let mut channel = session.channel_open_session().await?;
    channel
        .request_pty(true, "xterm-256color", 80, 24, 0, 0, &[])
        .await?;
    require_success(&mut channel).await?;
    channel.request_shell(true).await?;
    require_success(&mut channel).await?;
    Ok((session, channel))
}

async fn require_success(channel: &mut russh::Channel<client::Msg>) -> Result<(), BoxError> {
    while let Some(message) = channel.wait().await {
        match message {
            ChannelMsg::Success => return Ok(()),
            ChannelMsg::Failure | ChannelMsg::Close | ChannelMsg::Eof => break,
            _ => {}
        }
    }
    Err(invalid_data("SSH terminal could not be opened").into())
}

async fn terminal(socket: &mut WebSocket, environment: Environment) -> Result<(), BoxError> {
    let (_session, mut channel) = timeout(Duration::from_secs(15), open(environment)).await??;
    socket.send(Message::Text("ready".into())).await?;
    loop {
        tokio::select! {
            next = socket.recv() => match next {
                Some(Ok(Message::Binary(data))) => channel.data_bytes(data).await?,
                Some(Ok(Message::Text(text))) => {
                    if let Some((rows, columns)) = terminal_size(text.as_str()) {
                        channel.window_change(columns, rows, 0, 0).await?;
                    }
                }
                Some(Ok(Message::Close(_))) | None => break,
                Some(Err(error)) => return Err(error.into()),
                _ => {}
            },
            next = channel.wait() => match next {
                Some(ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. }) => {
                    socket.send(Message::Binary(data)).await?;
                }
                Some(ChannelMsg::Close) | None => break,
                _ => {}
            }
        }
    }
    let _ = channel.close().await;
    Ok(())
}

fn terminal_size(input: &str) -> Option<(u32, u32)> {
    fn size(value: &str) -> Option<u32> {
        if !(1..=3).contains(&value.len()) || !value.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        value.parse().ok().filter(|value| (1..=500).contains(value))
    }
    let (rows, cols) = input.split_once(',')?;
    Some((size(rows)?, size(cols)?))
}
