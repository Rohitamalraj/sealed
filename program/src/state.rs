//! Account layouts and the pure policy rules (no runtime calls), so they can be unit-tested on the host.
use borsh::{BorshDeserialize, BorshSerialize};
use solana_program::pubkey::Pubkey;

pub const MAX_HOLDERS: u8 = 20;
pub const MAX_OPERATORS: usize = 8;
/// The most recent entries kept inside the seal account. Every attempt is also a permanent
/// transaction on the seal account (with an EVENT_JSON log line), so the full history stays
/// readable with getSignaturesForAddress; the ring is a cheap on-account summary.
pub const LOG_RING: usize = 16;
pub const MAX_KIND: usize = 48;
pub const MAX_SEAL_ID: usize = 64;
pub const MAX_LABEL: usize = 128;

pub const CONFIG_SEED: &[u8] = b"config";
pub const SEAL_SEED: &[u8] = b"seal";
pub const PLAN_SEED: &[u8] = b"plan";
pub const QUOTA_SEED: &[u8] = b"quota";
pub const MONTH_MS: i64 = 30 * 24 * 3600 * 1000;

#[derive(BorshSerialize, BorshDeserialize, Clone, Debug, PartialEq)]
pub struct Config {
    pub owner: Pubkey,
    pub operators: Vec<Pubkey>,
    pub seal_count: u64,
    pub price_lamports_per_month: u64,
    pub subscriptions: u64,
    pub bump: u8,
    /// Free locks per day, enforced on-chain for wallet-identified owners. 0 = not enforced here.
    pub free_daily_locks: u16,
    /// Optional SPL token payment route (for example devnet USDC) for Premium.
    pub token_mint: Option<Pubkey>,
    pub token_treasury: Option<Pubkey>,
    pub token_price_per_month: u64,
}
impl Config {
    /// Allocated once at Initialize, with room for the optional token fields added later.
    pub const SPACE: usize = 32 + 4 + MAX_OPERATORS * 32 + 8 + 8 + 8 + 1 + 2 + 33 + 33 + 8;
    pub fn is_operator(&self, key: &Pubkey) -> bool { self.operators.contains(key) }
}

/// Per-wallet daily counter for the Free plan, enforced by the program.
#[derive(BorshSerialize, BorshDeserialize, Clone, Debug, PartialEq, Default)]
pub struct Quota {
    pub wallet: Pubkey,
    /// Whole days since the Unix epoch, so a new day resets the count.
    pub day: i64,
    pub used: u16,
    pub bump: u8,
}
impl Quota {
    pub const SPACE: usize = 32 + 8 + 2 + 1;
    /// Count one lock for `wallet` today. Err when the free allowance is already used up.
    pub fn charge(&mut self, now_ms: i64, limit: u16) -> Result<u16, &'static str> {
        let today = now_ms.div_euclid(86_400_000);
        if self.day != today { self.day = today; self.used = 0; }
        if self.used >= limit { return Err("Free daily lock limit reached"); }
        self.used += 1;
        Ok(limit - self.used)
    }
}

#[derive(BorshSerialize, BorshDeserialize, Clone, Debug, PartialEq)]
pub struct LogEntry {
    pub index: u32,
    pub at_ms: i64,
    pub kind: String,
    pub account: Pubkey,
    pub detail: [u8; 32],
}
pub const LOG_ENTRY_SPACE: usize = 4 + 8 + 4 + MAX_KIND + 32 + 32;

#[derive(BorshSerialize, BorshDeserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode { Single, Split }

#[derive(BorshSerialize, BorshDeserialize, Clone, Debug, PartialEq)]
pub struct Seal {
    pub seal_id: String,
    pub owner_label: String,
    pub file_hash: [u8; 32],
    pub unlock_at_ms: i64,
    pub mode: Mode,
    pub threshold_k: u8,
    pub total_n: u8,
    pub holders: Vec<Pubkey>,
    pub commitments: Vec<[u8; 32]>,
    pub released: Vec<Pubkey>,
    pub created_at_ms: i64,
    pub log_count: u32,
    /// The last LOG_RING entries, oldest first.
    pub recent: Vec<LogEntry>,
    pub bump: u8,
}
impl Seal {
    /// Bytes to allocate for a seal with `n` holders (strings at their maximum length).
    pub fn space(n: usize) -> usize {
        (4 + MAX_SEAL_ID) + (4 + MAX_LABEL) + 32 + 8 + 1 + 1 + 1 + (4 + 32 * n) * 3 + 8 + 4 + 4 + LOG_RING * LOG_ENTRY_SPACE + 1
    }
    pub fn is_unlocked(&self, now_ms: i64) -> bool {
        now_ms >= self.unlock_at_ms && (self.mode == Mode::Single || self.released.len() >= self.threshold_k as usize)
    }
    /// Append to the ring; returns the entry's global index.
    pub fn log(&mut self, now_ms: i64, kind: &str, account: Pubkey, detail: [u8; 32]) -> u32 {
        let index = self.log_count;
        let mut kind = kind.to_string();
        kind.truncate(MAX_KIND);
        if self.recent.len() >= LOG_RING { self.recent.remove(0); }
        self.recent.push(LogEntry { index, at_ms: now_ms, kind, account, detail });
        self.log_count += 1;
        index
    }
}

#[derive(BorshSerialize, BorshDeserialize, Clone, Debug, PartialEq, Default)]
pub struct Plan {
    pub account: Pubkey,
    pub premium_until_ms: i64,
    pub months_bought: u32,
    pub bump: u8,
}
impl Plan { pub const SPACE: usize = 32 + 8 + 4 + 1; }

pub fn valid_seal_id(v: &str) -> bool {
    (6..=MAX_SEAL_ID).contains(&v.len()) && v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}
pub fn valid_alert_kind(v: &str) -> bool {
    !v.is_empty() && v.len() <= 40 && v.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
}

/// Arguments for a new seal, validated before any account is created.
pub struct NewSeal {
    pub seal_id: String,
    pub owner_label: String,
    pub file_hash: [u8; 32],
    pub unlock_at_ms: i64,
    pub mode: Mode,
    pub threshold_k: u8,
    pub total_n: u8,
    pub holders: Vec<Pubkey>,
    pub commitments: Vec<[u8; 32]>,
}

pub fn check_new_seal(a: &NewSeal, now_ms: i64) -> Result<(), &'static str> {
    if !valid_seal_id(&a.seal_id) { return Err("Invalid seal id"); }
    if a.owner_label.len() > MAX_LABEL { return Err("Owner label too long"); }
    if a.unlock_at_ms <= now_ms { return Err("Unlock time must be in the future"); }
    match a.mode {
        Mode::Single => {
            if !a.holders.is_empty() || !a.commitments.is_empty() { return Err("Single mode has no holders"); }
            if a.threshold_k != 0 || a.total_n != 0 { return Err("Single mode uses K = N = 0"); }
        }
        Mode::Split => {
            if !(2..=MAX_HOLDERS).contains(&a.total_n) { return Err("N must be between 2 and 20"); }
            if a.threshold_k < 1 || a.threshold_k > a.total_n { return Err("K must be between 1 and N"); }
            if a.holders.len() != a.total_n as usize { return Err("Need exactly N holders"); }
            if a.commitments.len() != a.total_n as usize { return Err("Need one commitment per holder"); }
            for (i, h) in a.holders.iter().enumerate() {
                if a.holders[..i].contains(h) { return Err("Holders must be unique"); }
            }
        }
    }
    Ok(())
}

pub fn new_seal(a: NewSeal, now_ms: i64, creator: Pubkey, bump: u8) -> Seal {
    let mut seal = Seal {
        seal_id: a.seal_id, owner_label: a.owner_label, file_hash: a.file_hash, unlock_at_ms: a.unlock_at_ms, mode: a.mode,
        threshold_k: a.threshold_k, total_n: a.total_n, holders: a.holders, commitments: a.commitments, released: vec![],
        created_at_ms: now_ms, log_count: 0, recent: vec![], bump,
    };
    seal.log(now_ms, "create", creator, [0; 32]);
    seal
}

/// A holder releases their part. Refusals are not errors: they are logged and returned.
pub fn release_part(seal: &mut Seal, caller: Pubkey, commitment: [u8; 32], now_ms: i64) -> &'static str {
    let holder = seal.holders.iter().position(|h| *h == caller);
    let status = if seal.mode != Mode::Split {
        "single_mode"
    } else if let Some(i) = holder {
        if now_ms < seal.unlock_at_ms {
            "early"
        } else if seal.released.contains(&caller) {
            "already_released"
        } else if seal.commitments[i] != commitment {
            "bad_commitment"
        } else {
            "released"
        }
    } else {
        "not_holder"
    };
    if status == "released" { seal.released.push(caller); }
    seal.log(now_ms, &format!("release:{status}"), caller, commitment);
    status
}

/// Ask to open. Single mode opens by time alone; split mode also needs K released parts.
pub fn request_open(seal: &mut Seal, caller: Pubkey, now_ms: i64) -> &'static str {
    let status = if now_ms < seal.unlock_at_ms {
        "early"
    } else if seal.mode == Mode::Split && seal.released.len() < seal.threshold_k as usize {
        "awaiting_parts"
    } else {
        "open"
    };
    seal.log(now_ms, &format!("open:{status}"), caller, [0; 32]);
    status
}

/// Extend a plan by `months`, starting from now or from the current end, whichever is later.
pub fn extend_plan(plan: &mut Plan, months: u8, now_ms: i64) {
    let start = plan.premium_until_ms.max(now_ms);
    plan.premium_until_ms = start + MONTH_MS * months as i64;
    plan.months_bought += months as u32;
}

#[cfg(test)]
mod tests {
    use super::*;
    fn key(n: u8) -> Pubkey { Pubkey::new_from_array([n; 32]) }
    fn c(n: u8) -> [u8; 32] { [n; 32] }
    const OPS: u8 = 200;
    fn split(k: u8, n: u8) -> Seal {
        let a = NewSeal { seal_id: "exam-paper-1".into(), owner_label: "controller".into(), file_hash: c(170), unlock_at_ms: 10_000,
            mode: Mode::Split, threshold_k: k, total_n: n, holders: (0..n).map(key).collect(), commitments: (0..n).map(c).collect() };
        check_new_seal(&a, 1_000).unwrap();
        new_seal(a, 1_000, key(OPS), 255)
    }
    fn single(unlock: i64) -> NewSeal {
        NewSeal { seal_id: "capsule-01".into(), owner_label: "me".into(), file_hash: c(1), unlock_at_ms: unlock, mode: Mode::Single,
            threshold_k: 0, total_n: 0, holders: vec![], commitments: vec![] }
    }

    #[test]
    fn early_release_refused_and_logged() {
        let mut s = split(3, 5);
        assert_eq!(release_part(&mut s, key(0), c(0), 9_999), "early");
        assert!(s.released.is_empty());
        assert_eq!(s.recent[1].kind, "release:early");
        assert_eq!(s.recent[1].account, key(0));
        assert!(!s.is_unlocked(9_999));
        assert_eq!(release_part(&mut s, key(99), c(0), 9_999), "not_holder", "non-holders are flagged even before unlock");
    }

    #[test]
    fn non_holder_wrong_commitment_and_duplicate_refused() {
        let mut s = split(2, 3);
        assert_eq!(release_part(&mut s, key(99), c(0), 10_000), "not_holder");
        assert_eq!(release_part(&mut s, key(1), c(0), 10_000), "bad_commitment");
        assert_eq!(release_part(&mut s, key(1), c(1), 10_000), "released");
        assert_eq!(release_part(&mut s, key(1), c(1), 10_000), "already_released");
        let kinds: Vec<_> = s.recent.iter().map(|e| e.kind.as_str()).collect();
        assert_eq!(kinds, ["create", "release:not_holder", "release:bad_commitment", "release:released", "release:already_released"]);
    }

    #[test]
    fn unlocks_after_time_and_k_parts() {
        let mut s = split(3, 5);
        for i in [0u8, 2] { assert_eq!(release_part(&mut s, key(i), c(i), 10_000), "released"); }
        assert!(!s.is_unlocked(10_000));
        assert_eq!(request_open(&mut s, key(50), 10_000), "awaiting_parts");
        assert_eq!(release_part(&mut s, key(4), c(4), 10_001), "released");
        assert!(s.is_unlocked(10_001));
        assert_eq!(request_open(&mut s, key(50), 10_001), "open");
    }

    #[test]
    fn single_mode_opens_by_time_only() {
        let a = single(5_000);
        check_new_seal(&a, 1_000).unwrap();
        let mut s = new_seal(a, 1_000, key(OPS), 255);
        assert_eq!(request_open(&mut s, key(7), 4_999), "early");
        assert!(!s.is_unlocked(4_999));
        assert_eq!(release_part(&mut s, key(7), c(0), 4_999), "single_mode");
        assert!(s.is_unlocked(5_000));
        assert_eq!(request_open(&mut s, key(7), 5_000), "open");
    }

    #[test]
    fn rejects_bad_threshold_and_past_unlock_and_bad_id() {
        let mut a = single(5_000);
        a.mode = Mode::Split; a.total_n = 2; a.threshold_k = 3; a.holders = vec![key(1), key(2)]; a.commitments = vec![c(1), c(2)];
        assert_eq!(check_new_seal(&a, 1_000), Err("K must be between 1 and N"));
        assert_eq!(check_new_seal(&single(5_000), 9_000), Err("Unlock time must be in the future"));
        let mut b = single(5_000); b.seal_id = "bad id!".into();
        assert_eq!(check_new_seal(&b, 1_000), Err("Invalid seal id"));
        let mut d = single(5_000); d.mode = Mode::Split; d.total_n = 2; d.threshold_k = 2; d.holders = vec![key(1), key(1)]; d.commitments = vec![c(1), c(2)];
        assert_eq!(check_new_seal(&d, 1_000), Err("Holders must be unique"));
    }

    #[test]
    fn log_ring_keeps_latest_and_counts_all() {
        let mut s = split(2, 2);
        for _ in 0..(LOG_RING + 5) { assert_eq!(request_open(&mut s, key(99), 2_000), "early"); }
        assert_eq!(s.log_count as usize, LOG_RING + 6);
        assert_eq!(s.recent.len(), LOG_RING);
        assert_eq!(s.recent.last().unwrap().index as usize, LOG_RING + 5);
        assert_eq!(s.recent[0].index, 6, "oldest kept entry");
    }

    #[test]
    fn seal_fits_in_allocated_space() {
        let mut s = split(20, 20);
        s.seal_id = "x".repeat(MAX_SEAL_ID); s.owner_label = "y".repeat(MAX_LABEL);
        for i in 0..20u8 { release_part(&mut s, key(i), c(i), 10_000); }
        for _ in 0..40 { s.log(1, &"k".repeat(MAX_KIND + 10), key(1), c(1)); }
        assert!(borsh::to_vec(&s).unwrap().len() <= Seal::space(20));
    }

    #[test]
    fn free_quota_counts_per_day_and_resets() {
        let mut q = Quota::default();
        const DAY: i64 = 86_400_000;
        assert_eq!(q.charge(DAY * 10, 2), Ok(1));
        assert_eq!(q.charge(DAY * 10 + 500, 2), Ok(0));
        assert_eq!(q.charge(DAY * 10 + 900, 2), Err("Free daily lock limit reached"));
        assert_eq!(q.charge(DAY * 11, 2), Ok(1), "a new day starts fresh");
        assert_eq!(q.used, 1);
    }

    #[test]
    fn config_with_token_fields_fits_its_space() {
        let cfg = Config { owner: key(1), operators: vec![key(2); MAX_OPERATORS], seal_count: 9, price_lamports_per_month: 1,
            subscriptions: 2, bump: 255, free_daily_locks: 5, token_mint: Some(key(3)), token_treasury: Some(key(4)), token_price_per_month: 7 };
        assert!(borsh::to_vec(&cfg).unwrap().len() <= Config::SPACE);
    }

    #[test]
    fn plan_extends_from_later_of_now_and_end() {
        let mut p = Plan::default();
        extend_plan(&mut p, 1, 1_000);
        assert_eq!(p.premium_until_ms, 1_000 + MONTH_MS);
        extend_plan(&mut p, 2, 2_000);
        assert_eq!(p.premium_until_ms, 1_000 + 3 * MONTH_MS);
        extend_plan(&mut p, 1, 1_000 + 10 * MONTH_MS);
        assert_eq!(p.premium_until_ms, 1_000 + 11 * MONTH_MS);
        assert_eq!(p.months_bought, 4);
    }
}
