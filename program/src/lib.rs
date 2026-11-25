#![allow(deprecated)]
//! Sealed on Solana: files that open only at the right moment.
//!
//! The program stores only hashes and commitments: the encrypted file's SHA-256, the SHA-256 of
//! each Shamir key part, the holder public keys, the unlock time and an access log. Policy refusals
//! (early release, non-holder, duplicate, wrong commitment, early open) do not fail the transaction:
//! they are logged and returned, so the refusal itself becomes a permanent on-chain record.
//! Premium plans are paid in SOL to the config account (`Subscribe`).
use borsh::{BorshDeserialize, BorshSerialize};
use solana_program::{
    account_info::{next_account_info, AccountInfo},
    clock::Clock,
    entrypoint::ProgramResult,
    hash::hash,
    msg,
    program::{invoke, invoke_signed, set_return_data},
    program_error::ProgramError,
    pubkey::Pubkey,
    rent::Rent,
    system_instruction, system_program,
    sysvar::Sysvar,
};

pub mod state;
use state::*;

#[cfg(not(feature = "no-entrypoint"))]
solana_program::entrypoint!(process_instruction);

#[derive(BorshSerialize, BorshDeserialize, Debug, Clone)]
pub enum Instruction {
    /// [owner (signer, writable), config (writable), system program]
    Initialize { operators: Vec<Pubkey>, price_lamports_per_month: u64 },
    /// [owner (signer), config (writable)]
    SetOperators { operators: Vec<Pubkey> },
    /// [operator (signer, writable, pays rent), config (writable), seal (writable), system program,
    ///  and when owner_wallet is Some: plan (that wallet's plan PDA), quota (that wallet's quota PDA)]
    CreateSeal {
        seal_id: String, owner_label: String, file_hash: [u8; 32], unlock_at_ms: i64, mode: Mode,
        threshold_k: u8, total_n: u8, holders: Vec<Pubkey>, commitments: Vec<[u8; 32]>,
        /// When set, the program itself enforces the Free daily limit for that wallet.
        owner_wallet: Option<Pubkey>,
    },
    /// [holder (signer), seal (writable)]
    ReleasePart { commitment: [u8; 32] },
    /// [caller (signer), seal (writable)]
    RequestOpen,
    /// [operator (signer), config, seal (writable)]
    RecordAlert { alert_hash: [u8; 32], kind: String },
    /// [buyer (signer, writable), config (writable), plan (writable), system program]
    Subscribe { months: u8 },
    /// [owner (signer), config (writable)]
    SetPrice { price_lamports_per_month: u64 },
    /// [owner (signer, writable), config (writable)]
    Withdraw { lamports: u64 },
    /// [owner (signer), config (writable)]
    SetFreeDailyLocks { free_daily_locks: u16 },
    /// [owner (signer), config (writable)]
    SetTokenPayment { mint: Option<Pubkey>, treasury: Option<Pubkey>, price_per_month: u64 },
    /// Premium paid in an SPL token (for example USDC), via Solana Pay.
    /// [buyer (signer, writable), config (writable), plan (writable), system program,
    ///  buyer token account (writable), treasury token account (writable), mint, SPL Token program]
    SubscribeWithToken { months: u8 },
}

#[repr(u32)]
pub enum SealedError { NotOwner = 1, NotOperator, BadAccount, AlreadyInitialized, Invalid, TooMany, BadMonths, DailyLimitReached, TokenPaymentUnavailable }
impl From<SealedError> for ProgramError {
    fn from(e: SealedError) -> Self { ProgramError::Custom(e as u32) }
}

pub fn config_address(program_id: &Pubkey) -> (Pubkey, u8) { Pubkey::find_program_address(&[CONFIG_SEED], program_id) }
pub fn seal_address(program_id: &Pubkey, seal_id: &str) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[SEAL_SEED, &hash(seal_id.as_bytes()).to_bytes()], program_id)
}
pub fn plan_address(program_id: &Pubkey, account: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[PLAN_SEED, account.as_ref()], program_id)
}
pub fn quota_address(program_id: &Pubkey, account: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(&[QUOTA_SEED, account.as_ref()], program_id)
}

/// The SPL Token program, and its `TransferChecked` instruction (index 12).
pub mod spl {
    use solana_program::pubkey::Pubkey;
    pub const TOKEN_PROGRAM_ID: Pubkey = solana_program::pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
    pub fn transfer_checked_data(amount: u64, decimals: u8) -> Vec<u8> {
        let mut data = Vec::with_capacity(10);
        data.push(12);
        data.extend_from_slice(&amount.to_le_bytes());
        data.push(decimals);
        data
    }
}

fn now_ms() -> Result<i64, ProgramError> { Ok(Clock::get()?.unix_timestamp.saturating_mul(1000)) }
fn hex(b: &[u8; 32]) -> String { b.iter().map(|x| format!("{x:02x}")).collect() }

fn load<T: BorshDeserialize>(acc: &AccountInfo, program_id: &Pubkey) -> Result<T, ProgramError> {
    if acc.owner != program_id { return Err(SealedError::BadAccount.into()); }
    T::deserialize(&mut &acc.data.borrow()[..]).map_err(|_| ProgramError::InvalidAccountData)
}
fn store<T: BorshSerialize>(acc: &AccountInfo, value: &T) -> ProgramResult {
    let mut data = acc.data.borrow_mut();
    value.serialize(&mut &mut data[..]).map_err(|_| ProgramError::AccountDataTooSmall)
}

/// Create a PDA owned by this program, paid by `payer`.
fn create_pda<'a>(payer: &AccountInfo<'a>, target: &AccountInfo<'a>, system: &AccountInfo<'a>, program_id: &Pubkey, space: usize, seeds: &[&[u8]]) -> ProgramResult {
    if !target.data_is_empty() || target.lamports() > 0 { return Err(SealedError::AlreadyInitialized.into()); }
    let lamports = Rent::get()?.minimum_balance(space);
    invoke_signed(&system_instruction::create_account(payer.key, target.key, lamports, space as u64, program_id),
        &[payer.clone(), target.clone(), system.clone()], &[seeds])
}

/// One machine-readable line per action, plus the status as return data.
fn emit(event: &str, status: &str, seal_id: &str, account: &Pubkey, index: u32, at_ms: i64) {
    msg!("EVENT_JSON:{{\"standard\":\"sealed\",\"version\":\"1.0.0\",\"event\":\"{}\",\"status\":\"{}\",\"seal_id\":\"{}\",\"account\":\"{}\",\"index\":{},\"at_ms\":{}}}",
        event, status, seal_id, account, index, at_ms);
    set_return_data(status.as_bytes());
}

pub fn process_instruction(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    let ix = Instruction::try_from_slice(data).map_err(|_| ProgramError::InvalidInstructionData)?;
    let it = &mut accounts.iter();
    match ix {
        Instruction::Initialize { operators, price_lamports_per_month } => {
            let owner = next_account_info(it)?; let config = next_account_info(it)?; let system = next_account_info(it)?;
            if !owner.is_signer { return Err(ProgramError::MissingRequiredSignature); }
            let (addr, bump) = config_address(program_id);
            if *config.key != addr || *system.key != system_program::id() { return Err(SealedError::BadAccount.into()); }
            if operators.len() > MAX_OPERATORS { return Err(SealedError::TooMany.into()); }
            create_pda(owner, config, system, program_id, Config::SPACE, &[CONFIG_SEED, &[bump]])?;
            store(config, &Config { owner: *owner.key, operators, seal_count: 0, price_lamports_per_month, subscriptions: 0, bump,
                free_daily_locks: 0, token_mint: None, token_treasury: None, token_price_per_month: 0 })?;
            msg!("Initialized; owner {}", owner.key);
        }
        Instruction::SetOperators { operators } => {
            let owner = next_account_info(it)?; let config = next_account_info(it)?;
            let mut cfg: Config = load(config, program_id)?;
            if !owner.is_signer || cfg.owner != *owner.key { return Err(SealedError::NotOwner.into()); }
            if operators.len() > MAX_OPERATORS { return Err(SealedError::TooMany.into()); }
            cfg.operators = operators;
            store(config, &cfg)?;
        }
        Instruction::CreateSeal { seal_id, owner_label, file_hash, unlock_at_ms, mode, threshold_k, total_n, holders, commitments, owner_wallet } => {
            let operator = next_account_info(it)?; let config = next_account_info(it)?; let seal_acc = next_account_info(it)?; let system = next_account_info(it)?;
            let mut cfg: Config = load(config, program_id)?;
            if !operator.is_signer || !cfg.is_operator(operator.key) { msg!("Only operators may create seals"); return Err(SealedError::NotOperator.into()); }
            if *config.key != config_address(program_id).0 { return Err(SealedError::BadAccount.into()); }
            let now = now_ms()?;
            let args = NewSeal { seal_id, owner_label, file_hash, unlock_at_ms, mode, threshold_k, total_n, holders, commitments };
            if let Err(e) = check_new_seal(&args, now) { msg!("{}", e); return Err(SealedError::Invalid.into()); }
            let (addr, bump) = seal_address(program_id, &args.seal_id);
            if *seal_acc.key != addr { return Err(SealedError::BadAccount.into()); }
            // Free-plan limit, enforced here rather than by the service, for owners who identify a wallet.
            if let Some(wallet) = owner_wallet {
                if cfg.free_daily_locks > 0 {
                    let plan_acc = next_account_info(it)?;
                    let quota_acc = next_account_info(it)?;
                    if *plan_acc.key != plan_address(program_id, &wallet).0 { return Err(SealedError::BadAccount.into()); }
                    let premium = !plan_acc.data_is_empty()
                        && load::<Plan>(plan_acc, program_id).map(|p| p.premium_until_ms > now).unwrap_or(false);
                    if !premium {
                        let (quota_addr, qbump) = quota_address(program_id, &wallet);
                        if *quota_acc.key != quota_addr { return Err(SealedError::BadAccount.into()); }
                        let mut quota = if quota_acc.data_is_empty() {
                            create_pda(operator, quota_acc, system, program_id, Quota::SPACE, &[QUOTA_SEED, wallet.as_ref(), &[qbump]])?;
                            Quota { wallet, day: 0, used: 0, bump: qbump }
                        } else { load(quota_acc, program_id)? };
                        match quota.charge(now, cfg.free_daily_locks) {
                            Ok(left) => msg!("free locks left today: {}", left),
                            Err(e) => { msg!("{}", e); return Err(SealedError::DailyLimitReached.into()); }
                        }
                        store(quota_acc, &quota)?;
                    }
                }
            }
            let id_hash = hash(args.seal_id.as_bytes()).to_bytes();
            create_pda(operator, seal_acc, system, program_id, Seal::space(args.total_n as usize), &[SEAL_SEED, &id_hash, &[bump]])?;
            let seal = new_seal(args, now, *operator.key, bump);
            store(seal_acc, &seal)?;
            cfg.seal_count += 1;
            store(config, &cfg)?;
            emit("create", "created", &seal.seal_id, operator.key, 0, now);
        }
        Instruction::ReleasePart { commitment } => {
            let holder = next_account_info(it)?; let seal_acc = next_account_info(it)?;
            if !holder.is_signer { return Err(ProgramError::MissingRequiredSignature); }
            let mut seal: Seal = load(seal_acc, program_id)?;
            let now = now_ms()?;
            let status = release_part(&mut seal, *holder.key, commitment, now);
            store(seal_acc, &seal)?;
            emit("release", status, &seal.seal_id, holder.key, seal.log_count - 1, now);
        }
        Instruction::RequestOpen => {
            let caller = next_account_info(it)?; let seal_acc = next_account_info(it)?;
            if !caller.is_signer { return Err(ProgramError::MissingRequiredSignature); }
            let mut seal: Seal = load(seal_acc, program_id)?;
            let now = now_ms()?;
            let status = request_open(&mut seal, *caller.key, now);
            store(seal_acc, &seal)?;
            emit("open", status, &seal.seal_id, caller.key, seal.log_count - 1, now);
        }
        Instruction::RecordAlert { alert_hash, kind } => {
            let operator = next_account_info(it)?; let config = next_account_info(it)?; let seal_acc = next_account_info(it)?;
            let cfg: Config = load(config, program_id)?;
            if !operator.is_signer || !cfg.is_operator(operator.key) { msg!("Only operators may record alerts"); return Err(SealedError::NotOperator.into()); }
            if !valid_alert_kind(&kind) { msg!("Invalid alert kind"); return Err(SealedError::Invalid.into()); }
            let mut seal: Seal = load(seal_acc, program_id)?;
            let now = now_ms()?;
            let index = seal.log(now, &format!("alert:{kind}"), *operator.key, alert_hash);
            store(seal_acc, &seal)?;
            msg!("alert {} {}", kind, hex(&alert_hash));
            emit("alert", &kind, &seal.seal_id, operator.key, index, now);
        }
        Instruction::Subscribe { months } => {
            let buyer = next_account_info(it)?; let config = next_account_info(it)?; let plan_acc = next_account_info(it)?; let system = next_account_info(it)?;
            if !buyer.is_signer { return Err(ProgramError::MissingRequiredSignature); }
            if !(1..=12).contains(&months) { return Err(SealedError::BadMonths.into()); }
            let mut cfg: Config = load(config, program_id)?;
            let (addr, bump) = plan_address(program_id, buyer.key);
            if *plan_acc.key != addr || *system.key != system_program::id() { return Err(SealedError::BadAccount.into()); }
            let price = cfg.price_lamports_per_month.checked_mul(months as u64).ok_or(ProgramError::ArithmeticOverflow)?;
            invoke(&system_instruction::transfer(buyer.key, config.key, price), &[buyer.clone(), config.clone(), system.clone()])?;
            let mut plan = if plan_acc.data_is_empty() {
                create_pda(buyer, plan_acc, system, program_id, Plan::SPACE, &[PLAN_SEED, buyer.key.as_ref(), &[bump]])?;
                Plan { account: *buyer.key, premium_until_ms: 0, months_bought: 0, bump }
            } else { load(plan_acc, program_id)? };
            let now = now_ms()?;
            extend_plan(&mut plan, months, now);
            store(plan_acc, &plan)?;
            cfg.subscriptions += 1;
            store(config, &cfg)?;
            msg!("EVENT_JSON:{{\"standard\":\"sealed\",\"event\":\"subscribe\",\"account\":\"{}\",\"months\":{},\"paid_lamports\":{},\"premium_until_ms\":{}}}", buyer.key, months, price, plan.premium_until_ms);
        }
        Instruction::SetPrice { price_lamports_per_month } => {
            let owner = next_account_info(it)?; let config = next_account_info(it)?;
            let mut cfg: Config = load(config, program_id)?;
            if !owner.is_signer || cfg.owner != *owner.key { return Err(SealedError::NotOwner.into()); }
            cfg.price_lamports_per_month = price_lamports_per_month;
            store(config, &cfg)?;
        }
        Instruction::SetFreeDailyLocks { free_daily_locks } => {
            let owner = next_account_info(it)?; let config = next_account_info(it)?;
            let mut cfg: Config = load(config, program_id)?;
            if !owner.is_signer || cfg.owner != *owner.key { return Err(SealedError::NotOwner.into()); }
            cfg.free_daily_locks = free_daily_locks;
            store(config, &cfg)?;
        }
        Instruction::SetTokenPayment { mint, treasury, price_per_month } => {
            let owner = next_account_info(it)?; let config = next_account_info(it)?;
            let mut cfg: Config = load(config, program_id)?;
            if !owner.is_signer || cfg.owner != *owner.key { return Err(SealedError::NotOwner.into()); }
            cfg.token_mint = mint; cfg.token_treasury = treasury; cfg.token_price_per_month = price_per_month;
            store(config, &cfg)?;
        }
        Instruction::SubscribeWithToken { months } => {
            let buyer = next_account_info(it)?; let config = next_account_info(it)?; let plan_acc = next_account_info(it)?; let system = next_account_info(it)?;
            let from = next_account_info(it)?; let to = next_account_info(it)?; let mint = next_account_info(it)?; let token_program = next_account_info(it)?;
            if !buyer.is_signer { return Err(ProgramError::MissingRequiredSignature); }
            if !(1..=12).contains(&months) { return Err(SealedError::BadMonths.into()); }
            let mut cfg: Config = load(config, program_id)?;
            let (Some(want_mint), Some(want_treasury)) = (cfg.token_mint, cfg.token_treasury) else {
                msg!("Token payment is not configured"); return Err(SealedError::TokenPaymentUnavailable.into());
            };
            if *mint.key != want_mint || *to.key != want_treasury || *token_program.key != spl::TOKEN_PROGRAM_ID { return Err(SealedError::BadAccount.into()); }
            let (addr, bump) = plan_address(program_id, buyer.key);
            if *plan_acc.key != addr || *system.key != system_program::id() { return Err(SealedError::BadAccount.into()); }
            // The mint's own decimals, read from its account, so the amount cannot be misread.
            let decimals = *mint.data.borrow().get(44).ok_or(ProgramError::InvalidAccountData)?;
            let amount = cfg.token_price_per_month.checked_mul(months as u64).ok_or(ProgramError::ArithmeticOverflow)?;
            invoke(
                &solana_program::instruction::Instruction {
                    program_id: spl::TOKEN_PROGRAM_ID,
                    accounts: vec![
                        solana_program::instruction::AccountMeta::new(*from.key, false),
                        solana_program::instruction::AccountMeta::new_readonly(*mint.key, false),
                        solana_program::instruction::AccountMeta::new(*to.key, false),
                        solana_program::instruction::AccountMeta::new_readonly(*buyer.key, true),
                    ],
                    data: spl::transfer_checked_data(amount, decimals),
                },
                &[from.clone(), mint.clone(), to.clone(), buyer.clone(), token_program.clone()],
            )?;
            let mut plan = if plan_acc.data_is_empty() {
                create_pda(buyer, plan_acc, system, program_id, Plan::SPACE, &[PLAN_SEED, buyer.key.as_ref(), &[bump]])?;
                Plan { account: *buyer.key, premium_until_ms: 0, months_bought: 0, bump }
            } else { load(plan_acc, program_id)? };
            let now = now_ms()?;
            extend_plan(&mut plan, months, now);
            store(plan_acc, &plan)?;
            cfg.subscriptions += 1;
            store(config, &cfg)?;
            msg!("EVENT_JSON:{{\"standard\":\"sealed\",\"event\":\"subscribe_token\",\"account\":\"{}\",\"months\":{},\"paid\":{},\"mint\":\"{}\",\"premium_until_ms\":{}}}", buyer.key, months, amount, mint.key, plan.premium_until_ms);
        }
        Instruction::Withdraw { lamports } => {
            let owner = next_account_info(it)?; let config = next_account_info(it)?;
            let cfg: Config = load(config, program_id)?;
            if !owner.is_signer || cfg.owner != *owner.key { return Err(SealedError::NotOwner.into()); }
            let keep = Rent::get()?.minimum_balance(config.data_len());
            if config.lamports().saturating_sub(keep) < lamports { return Err(ProgramError::InsufficientFunds); }
            **config.try_borrow_mut_lamports()? -= lamports;
            **owner.try_borrow_mut_lamports()? += lamports;
        }
    }
    Ok(())
}
