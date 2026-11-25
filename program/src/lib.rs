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
    /// [operator (signer, writable, pays rent), config (writable), seal (writable), system program]
    CreateSeal {
        seal_id: String, owner_label: String, file_hash: [u8; 32], unlock_at_ms: i64, mode: Mode,
        threshold_k: u8, total_n: u8, holders: Vec<Pubkey>, commitments: Vec<[u8; 32]>,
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
}

#[repr(u32)]
pub enum SealedError { NotOwner = 1, NotOperator, BadAccount, AlreadyInitialized, Invalid, TooMany, BadMonths }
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
            store(config, &Config { owner: *owner.key, operators, seal_count: 0, price_lamports_per_month, subscriptions: 0, bump })?;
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
        Instruction::CreateSeal { seal_id, owner_label, file_hash, unlock_at_ms, mode, threshold_k, total_n, holders, commitments } => {
            let operator = next_account_info(it)?; let config = next_account_info(it)?; let seal_acc = next_account_info(it)?; let system = next_account_info(it)?;
            let mut cfg: Config = load(config, program_id)?;
            if !operator.is_signer || !cfg.is_operator(operator.key) { msg!("Only operators may create seals"); return Err(SealedError::NotOperator.into()); }
            if *config.key != config_address(program_id).0 { return Err(SealedError::BadAccount.into()); }
            let now = now_ms()?;
            let args = NewSeal { seal_id, owner_label, file_hash, unlock_at_ms, mode, threshold_k, total_n, holders, commitments };
            if let Err(e) = check_new_seal(&args, now) { msg!("{}", e); return Err(SealedError::Invalid.into()); }
            let (addr, bump) = seal_address(program_id, &args.seal_id);
            if *seal_acc.key != addr { return Err(SealedError::BadAccount.into()); }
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
