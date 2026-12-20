//! Read-only lightwalletd client. No wallet RPC, site or database dependency.
mod receiver;

use anyhow::{Context, Result, bail, ensure};
use orchard::{
    keys::IncomingViewingKey,
    note_encryption::{CompactAction, IronwoodDomain},
};
use serde_json::{Value, json};
use std::{
    env,
    path::Path,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tonic::transport::{Channel, ClientTlsConfig, Endpoint};
use zcash_client_backend::proto::{
    compact_formats::CompactBlock,
    service::{
        BlockId, BlockRange, ChainSpec, Empty, TxFilter,
        compact_tx_streamer_client::CompactTxStreamerClient,
    },
};
use zcash_note_encryption::try_compact_note_decryption;
use zcash_primitives::transaction::Transaction;
use zcash_protocol::consensus::BranchId;

type Client = CompactTxStreamerClient<Channel>;
const SOURCE: &str = "https://testnet.zec.rocks:443";
const ALTERNATE: &str = "https://testnet.fastz.cash:443";
const NU8: u64 = 4_726_000;

fn id(height: u64) -> BlockId {
    BlockId {
        height,
        hash: vec![],
    }
}

fn display_hash(raw: &[u8]) -> String {
    hex::encode(raw.iter().rev().copied().collect::<Vec<_>>())
}

async fn block(rpc: &mut Client, at: u64) -> Result<CompactBlock> {
    let block = rpc.get_block(id(at)).await?.into_inner();
    ensure!(
        block.height == at && block.hash.len() == 32 && block.time > 0,
        "Invalid block"
    );
    Ok(block)
}

fn fresh(time: u32) -> Result<()> {
    let now = SystemTime::now().duration_since(UNIX_EPOCH)?.as_secs();
    ensure!(
        now.abs_diff(u64::from(time)) <= 900,
        "Stale tip or local clock drift"
    );
    Ok(())
}

async fn connect(source: &'static str) -> Result<(Client, CompactBlock, Value)> {
    let channel = Endpoint::from_static(source)
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .tls_config(ClientTlsConfig::new().with_webpki_roots())?
        .connect()
        .await?;
    let mut rpc = Client::new(channel);
    let info = rpc.get_lightd_info(Empty {}).await?.into_inner();
    ensure!(
        info.chain_name == "test" && info.block_height >= NU8,
        "Expected Zcash testnet after NU8"
    );
    ensure!(
        u32::from_str_radix(&info.consensus_branch_id, 16)? == u32::from(BranchId::Nu8),
        "Unknown network upgrade. Refusing to continue."
    );
    let best = rpc.get_latest_block(ChainSpec {}).await?.into_inner();
    ensure!(
        best.height.abs_diff(info.block_height) < 5,
        "Inconsistent server tip"
    );
    let tip = block(&mut rpc, best.height).await?;
    ensure!(
        best.hash.is_empty() || best.hash == tip.hash,
        "Tip changed during lookup"
    );
    fresh(tip.time)?;
    let details = json!({
        "network": "testnet", "source": source, "version": info.version,
        "branch": info.consensus_branch_id, "protocol": info.lightwallet_protocol_version,
        "height": tip.height, "hash": display_hash(&tip.hash), "time": tip.time
    });
    Ok((rpc, tip, details))
}

// A discontinuity is never converted into a successful partial audit.
fn follows(prev: &CompactBlock, next: &CompactBlock) -> Result<()> {
    ensure!(next.height == prev.height + 1, "Missing or duplicate block");
    ensure!(
        next.hash.len() == 32 && next.prev_hash == prev.hash,
        "Fork or broken block link"
    );
    ensure!(next.time != 0, "Missing inclusion time");
    let size = |b: &CompactBlock| {
        b.chain_metadata
            .as_ref()
            .map(|meta| meta.ironwood_commitment_tree_size)
            .context("Missing Ironwood tree metadata")
    };
    let count: usize = next.vtx.iter().map(|tx| tx.ironwood_actions.len()).sum();
    ensure!(
        size(prev)? > 0 && size(prev)?.checked_add(count.try_into()?) == Some(size(next)?),
        "Incomplete Ironwood action set"
    );
    Ok(())
}

async fn full(rpc: &mut Client, hash: &[u8], height: u64) -> Result<Transaction> {
    let raw = rpc
        .get_transaction(TxFilter {
            hash: hash.to_vec(),
            ..Default::default()
        })
        .await?
        .into_inner();
    ensure!(raw.height == height, "Transaction height changed");
    let mut data = raw.data.as_slice();
    let tx = Transaction::read(&mut data, BranchId::Nu8)?;
    ensure!(
        data.is_empty() && tx.txid().as_ref() == hash && tx.consensus_branch_id() == BranchId::Nu8,
        "Unexpected transaction or branch"
    );
    Ok(tx)
}

// Only the protocol's designated receiver, amount and public memo prefix leave
// this process. Other payments or general-purpose memos are never printed.
fn public_note(
    key: &IncomingViewingKey,
    tx: &Transaction,
    index: usize,
    b: Option<&CompactBlock>,
) -> Result<Option<Value>> {
    let (note, addr, memo) = tx
        .ironwood_bundle()
        .and_then(|bundle| bundle.decrypt_output_with_key(index, key))
        .context("Compact/full note mismatch")?;
    let len = memo.iter().rposition(|n| *n != 0).map_or(0, |i| i + 1);
    let data = &memo[..len];
    if addr != key.address_at(0u32)
        || note.value().inner() != 10_000
        || !data.starts_with(br#"["PV1","#)
        || !data.is_ascii()
    {
        return Ok(None);
    }
    Ok(Some(json!({
        "txid":tx.txid().to_string(), "output": index, "pool":"ironwood",
        "height":b.map_or(0,|b| b.height), "time":b.map(|b| b.time),
        "hash":b.map(|b| display_hash(&b.hash)), "zatoshi":note.value().inner(),
        "memo":std::str::from_utf8(data)?,
    })))
}

async fn scan(
    source: &'static str,
    key: &IncomingViewingKey,
    from: u64,
    pending: Option<&String>,
) -> Result<Value> {
    let (mut rpc, tip, details) = connect(source).await?;
    ensure!(
        from >= NU8 && from <= tip.height,
        "Scan start outside available testnet range"
    );
    let mut last = block(&mut rpc, from - 1).await?;
    let mut notes = vec![];
    let prepared = key.prepare();
    let mut actions = 0usize;
    for start in (from..=tip.height).step_by(1000) {
        let end = tip.height.min(start + 999);
        let range = BlockRange {
            start: Some(id(start)),
            end: Some(id(end)),
            pool_types: vec![],
        };
        let mut stream = rpc.get_block_range(range).await?.into_inner();
        while let Some(current) = stream.message().await? {
            follows(&last, &current)?;
            ensure!(current.height <= end, "Unexpected scan range");
            for ct in &current.vtx {
                let mut matched = vec![];
                for (index, compact) in ct.ironwood_actions.iter().enumerate() {
                    actions += 1;
                    let a = CompactAction::try_from(compact)
                        .map_err(|_| anyhow::anyhow!("Malformed compact action"))?;
                    let domain = IronwoodDomain::for_compact_action(&a);
                    if try_compact_note_decryption(&domain, &prepared, &a).is_some() {
                        matched.push(index);
                    }
                }
                if !matched.is_empty() {
                    let tx = full(&mut rpc, &ct.txid, current.height).await?;
                    for index in matched {
                        let action = tx
                            .ironwood_bundle()
                            .and_then(|b| b.actions().get(index))
                            .context("No matching Ironwood action")?;
                        ensure!(
                            action.cmx().to_bytes().as_slice() == ct.ironwood_actions[index].cmx,
                            "Commitment mismatch"
                        );
                        if let Some(n) = public_note(key, &tx, index, Some(&current))? {
                            notes.push(n);
                        }
                    }
                }
            }
            last = current;
        }
        ensure!(last.height == end, "Truncated block stream");
    }
    if let Some(txid) = pending
        && !notes.iter().any(|r| r["txid"] == *txid)
    {
        let mut hash = hex::decode(txid)?;
        ensure!(hash.len() == 32, "Invalid pending transaction id");
        hash.reverse();
        // Mempool lookup is advisory. Never use an unmined note as evidence.
        if let Ok(tx) = full(&mut rpc, &hash, 0).await
            && let Some(bundle) = tx.ironwood_bundle()
        {
            for (idx, _, _, _, _) in bundle.decrypt_outputs_with_keys(std::slice::from_ref(key)) {
                if let Some(n) = public_note(key, &tx, idx, None)? {
                    notes.push(n);
                }
            }
        }
    }
    let canonical = block(&mut rpc, tip.height).await?;
    ensure!(
        last.hash == tip.hash
            && canonical.hash == tip.hash
            && last.time == tip.time
            && canonical.time == tip.time
            && canonical.prev_hash == last.prev_hash
            && canonical.chain_metadata == last.chain_metadata,
        "Reorg at scan tip"
    );
    fresh(tip.time)?;
    Ok(json!({
        "receiver":receiver::identity(key)?, "tip":details,
        "from":from, "blocks":tip.height-from+1, "actions":actions, "notes":notes
    }))
}

// Public coordinates only. This checks the two recorded transactions without
// a viewing key. Inclusion alone cannot authenticate the encrypted memo.
async fn example(source: &'static str) -> Result<Value> {
    let receipt: Value = serde_json::from_str(include_str!("../../examples/receipt.json"))?;
    let (mut rpc, tip, details) = connect(source).await?;
    let mut found = vec![];
    for expected in receipt["notes"].as_array().context("Missing example")? {
        let height = expected["height"].as_u64().context("Height")?;
        let output = expected["output"].as_u64().context("Action")? as usize;
        ensure!(height <= tip.height, "Block above tip");
        let b = block(&mut rpc, height).await?;
        ensure!(
            display_hash(&b.hash) == expected["hash"] && expected["time"] == b.time,
            "Block differs from receipt"
        );
        let ct = b
            .vtx
            .iter()
            .find(|t| display_hash(&t.txid) == expected["txid"])
            .context("Missing transaction")?;
        let compact = ct
            .ironwood_actions
            .get(output)
            .context("Missing compact action")?;
        let tx = full(&mut rpc, &ct.txid, height).await?;
        let action = tx
            .ironwood_bundle()
            .and_then(|bundle| bundle.actions().get(output))
            .context("Missing full action")?;
        ensure!(
            action.cmx().to_bytes().as_slice() == compact.cmx,
            "Action mismatch"
        );
        found.push(json!({"height":height,"hash":display_hash(&b.hash),"txid":tx.txid().to_string(),"output":output,"time":b.time}));
    }
    ensure!(found.len() == 2, "Expected two transactions");
    ensure!(
        block(&mut rpc, tip.height).await?.hash == tip.hash,
        "Tip changed"
    );
    fresh(tip.time)?;
    Ok(json!({"tip":details, "records":found}))
}

async fn run() -> Result<Value> {
    let args: Vec<_> = env::args().skip(1).collect();
    match args.first().map(String::as_str) {
        Some("create") if args.len() == 2 => Ok(serde_json::to_value(receiver::create(
            Path::new(&args[1]),
        )?)?),
        Some("identity") if args.len() == 2 => Ok(serde_json::to_value(receiver::identity(
            &receiver::load(Path::new(&args[1]))?,
        )?)?),
        Some("example") if args.len() == 1 => example(SOURCE).await,
        Some("example-alt") if args.len() == 1 => example(ALTERNATE).await,
        Some("tip") if args.len() == 1 => Ok(connect(SOURCE).await?.2),
        Some("scan" | "scan-alt") if (3..=4).contains(&args.len()) => {
            scan(
                if args[0] == "scan" { SOURCE } else { ALTERNATE },
                &receiver::load(Path::new(&args[1]))?,
                args[2].parse()?,
                args.get(3),
            )
            .await
        }
        _ => bail!(
            "Usage: pv-scan tip | example[-alt] | create NEW_UIVK | identity UIVK | scan[-alt] UIVK START_HEIGHT [PENDING_TXID]"
        ),
    }
}

#[tokio::main]
async fn main() -> Result<()> {
    println!(
        "{}",
        tokio::time::timeout(Duration::from_secs(240), run()).await??
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use zcash_client_backend::proto::compact_formats::ChainMetadata;
    #[test]
    fn rejects_missing_blocks_forks_and_omitted_actions() {
        let a = CompactBlock {
            height: 1,
            time: 10,
            hash: vec![1; 32],
            chain_metadata: Some(ChainMetadata {
                ironwood_commitment_tree_size: 123,
                ..Default::default()
            }),
            ..Default::default()
        };
        let mut b = CompactBlock {
            height: 2,
            prev_hash: a.hash.clone(),
            hash: vec![2; 32],
            ..a.clone()
        };
        assert!(follows(&a, &b).is_ok());
        b.height += 1;
        assert!(follows(&a, &b).is_err());
        b.height -= 1;
        b.prev_hash[0] = 0;
        assert!(follows(&a, &b).is_err());
        b.prev_hash = a.hash.clone();
        b.chain_metadata
            .as_mut()
            .unwrap()
            .ironwood_commitment_tree_size += 1;
        assert!(follows(&a, &b).is_err());
    }
}
