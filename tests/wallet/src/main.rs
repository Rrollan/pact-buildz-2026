//! Local test only. Accept one QR payload and its expected address and memo on stdin.
//! No RPC, wallet database, keys, network access or transaction builder.
use std::io::{self, Read};
use zip321::TransactionRequest;

fn check(input: &str) -> Result<(), &'static str> {
    let mut lines = input.lines();
    let uri = lines.next().ok_or("missing URI")?;
    let address = lines.next().ok_or("missing test address")?;
    let memo = lines.next().ok_or("missing signed test memo")?;
    if lines.next().is_some() || !address.starts_with("utest1") || memo.len() > 512 {
        return Err("invalid fixture");
    }
    let request = TransactionRequest::from_uri(uri).map_err(|_| "wallet library rejected QR")?;
    let items = request.payments();
    let p = items.get(&0).ok_or("no primary payment")?;
    if items.len() != 1
        || p.recipient_address().to_string() != address
        || p.amount().map(|v| v.into_u64()) != Some(10_000)
        || p.memo().map(|m| m.as_slice()) != Some(memo.as_bytes())
        || p.label().is_some()
        || p.message().is_some()
        || !p.other_params().is_empty()
    {
        return Err("wallet interpretation differs from prepared request");
    }
    Ok(())
}

fn main() -> Result<(), &'static str> {
    let mut input = String::new();
    io::stdin()
        .take(4096)
        .read_to_string(&mut input)
        .map_err(|_| "could not read test")?;
    check(&input)?;
    println!("One testnet payment, 10000 zatoshi and exact memo");
    Ok(())
}
