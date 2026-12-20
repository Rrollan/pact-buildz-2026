//! ZIP 316, revision 0. Only the external IVK leaves the account generator.
//! There is intentionally no spending or full viewing key import.
use anyhow::{Context, Result, bail, ensure};
use orchard::keys::{FullViewingKey, IncomingViewingKey, Scope, SpendingKey};
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::Path;
use zcash_address::unified::{Address, Container, Encoding, Ivk, Receiver, Revision, Uitem, Uivk};
use zcash_protocol::consensus::NetworkType;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Identity {
    pub address: String,
    pub view_key_fingerprint: String,
}

fn encode(key: &IncomingViewingKey) -> Result<String> {
    Ok(Uivk::try_from_items(
        Revision::R0,
        vec![Uitem::Data(Ivk::Orchard(key.to_bytes()))],
    )?
    .encode(&NetworkType::Test))
}

pub fn identity(key: &IncomingViewingKey) -> Result<Identity> {
    let receiver = Receiver::Orchard(key.address_at(0u32).to_raw_address_bytes());
    let address = Address::try_from_items(Revision::R0, vec![Uitem::Data(receiver)])?
        .encode(&NetworkType::Test);
    Ok(Identity {
        address,
        view_key_fingerprint: hex::encode(Sha256::digest(encode(key)?.as_bytes())),
    })
}

pub fn create(path: &Path) -> Result<Identity> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|_| anyhow::anyhow!("System randomness unavailable"))?;
    let sk = Option::<SpendingKey>::from(SpendingKey::from_bytes(bytes))
        .context("Invalid random key. Retry in an empty directory.")?;
    let key = FullViewingKey::from(&sk).to_ivk(Scope::External);
    let mut options = OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut out = options
        .open(path)
        .context("Cannot create new dedicated receiver file")?;
    writeln!(out, "{}", encode(&key)?)?;
    out.sync_all()?;
    identity(&key)
}

pub fn load(path: &Path) -> Result<IncomingViewingKey> {
    let metadata = path.metadata()?;
    ensure!(
        metadata.is_file() && metadata.len() < 512,
        "Expected a testnet UIVK file"
    );
    let s = fs::read_to_string(path)?;
    let (network, revision, uivk) =
        Uivk::decode(s.trim()).map_err(|_| anyhow::anyhow!("Invalid UIVK"))?;
    ensure!(
        network == NetworkType::Test && revision == Revision::R0,
        "Wrong network or IVK revision"
    );
    let [Ivk::Orchard(raw)] = &uivk.items()[..] else {
        bail!("Expected the dedicated Orchard-only UIVK");
    };
    let key = Option::<IncomingViewingKey>::from(IncomingViewingKey::from_bytes(raw))
        .context("Invalid incoming key")?;
    ensure!(s.trim() == encode(&key)?, "Noncanonical UIVK");
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn external_key_round_trip_refuses_overwrite() -> Result<()> {
        let file = std::env::temp_dir().join(format!("pv-scanner-{}.uivk", std::process::id()));
        let first = create(&file)?;
        let second = identity(&load(&file)?)?;
        assert_eq!(first.address, second.address);
        assert!(first.address.starts_with("utest1"));
        assert_eq!(first.view_key_fingerprint, second.view_key_fingerprint);
        assert!(create(&file).is_err());
        fs::remove_file(&file)?;
        Ok(())
    }
}
