//! Release and opening rules, kept free of Solana types so they are unit-testable.
pub const MAX_OPERATORS: usize = 8;
pub const MAX_HOLDERS: u8 = 20;
pub const MAX_LOG: usize = 64;
pub const MAX_SEAL_ID: usize = 32;
pub const ALERT_KINDS: u8 = 11;
pub const MONTH_SECONDS: i64 = 30 * 24 * 60 * 60;

pub const KIND_CREATE: u8 = 0;
pub const KIND_RELEASE: u8 = 1;
pub const KIND_OPEN: u8 = 2;
pub const KIND_ALERT: u8 = 3;

/// The discriminant is the status code stored in the log (see lib/solana.js).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Release { Released, SingleMode, NotHolder, Early, AlreadyReleased, BadCommitment, Incomplete }

impl Release {
    pub fn name(self) -> &'static str {
        match self {
            Self::Released => "released", Self::SingleMode => "single_mode", Self::NotHolder => "not_holder", Self::Early => "early",
            Self::AlreadyReleased => "already_released", Self::BadCommitment => "bad_commitment", Self::Incomplete => "incomplete",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Open { Open, Early, AwaitingParts, Incomplete }

impl Open {
    pub fn name(self) -> &'static str {
        match self { Self::Open => "open", Self::Early => "early", Self::AwaitingParts => "awaiting_parts", Self::Incomplete => "incomplete" }
    }
}

pub fn valid_seal_id(value: &str) -> bool {
    (6..=MAX_SEAL_ID).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn valid_shape(split: bool, threshold: u8, total: u8) -> bool {
    if split { (2..=MAX_HOLDERS).contains(&total) && (1..=total).contains(&threshold) } else { threshold == 0 && total == 0 }
}

/// `holder` is None for a stranger, else (already released, commitment matches).
/// The holder check comes before the time check, so a stranger is always reported as such.
pub fn release_status(split: bool, complete: bool, holder: Option<(bool, bool)>, time_reached: bool) -> Release {
    if !split { return Release::SingleMode; }
    if !complete { return Release::Incomplete; }
    match holder {
        None => Release::NotHolder,
        Some(_) if !time_reached => Release::Early,
        Some((true, _)) => Release::AlreadyReleased,
        Some((_, false)) => Release::BadCommitment,
        Some(_) => Release::Released,
    }
}

pub fn open_status(split: bool, complete: bool, time_reached: bool, released: u32, threshold: u8) -> Open {
    if !time_reached { Open::Early }
    else if split && !complete { Open::Incomplete }
    else if split && released < threshold as u32 { Open::AwaitingParts }
    else { Open::Open }
}

/// Renewals stack on remaining time; an expired plan restarts from now.
pub fn extend(premium_until: i64, now: i64, months: u8) -> i64 {
    premium_until.max(now).saturating_add(months as i64 * MONTH_SECONDS)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strangers_are_flagged_even_before_unlock() {
        assert_eq!(release_status(true, true, None, false), Release::NotHolder);
        assert_eq!(release_status(true, true, Some((false, true)), false), Release::Early);
    }

    #[test]
    fn release_refusals() {
        assert_eq!(release_status(false, true, None, true), Release::SingleMode);
        assert_eq!(release_status(true, false, Some((false, true)), true), Release::Incomplete);
        assert_eq!(release_status(true, true, Some((false, false)), true), Release::BadCommitment);
        assert_eq!(release_status(true, true, Some((true, true)), true), Release::AlreadyReleased);
        assert_eq!(release_status(true, true, Some((false, true)), true), Release::Released);
    }

    #[test]
    fn opening_needs_time_and_parts() {
        assert_eq!(open_status(true, true, false, 5, 3), Open::Early);
        assert_eq!(open_status(true, false, true, 0, 3), Open::Incomplete);
        assert_eq!(open_status(true, true, true, 2, 3), Open::AwaitingParts);
        assert_eq!(open_status(true, true, true, 3, 3), Open::Open);
        assert_eq!(open_status(false, true, true, 0, 0), Open::Open);
    }

    #[test]
    fn shapes_and_ids() {
        assert!(valid_shape(false, 0, 0) && valid_shape(true, 2, 3) && valid_shape(true, 20, 20));
        assert!(!valid_shape(true, 3, 2) && !valid_shape(true, 1, 1) && !valid_shape(true, 1, 21) && !valid_shape(false, 1, 0));
        assert!(valid_seal_id("capsule-01") && !valid_seal_id("short") && !valid_seal_id("has space") && !valid_seal_id(&"a".repeat(33)));
    }

    #[test]
    fn renewals_stack_and_expired_plans_restart() {
        assert_eq!(extend(0, 1_000, 1), 1_000 + MONTH_SECONDS);
        assert_eq!(extend(1_000 + MONTH_SECONDS, 2_000, 2), 1_000 + 3 * MONTH_SECONDS);
        assert_eq!(extend(10, 5_000, 1), 5_000 + MONTH_SECONDS);
    }
}
