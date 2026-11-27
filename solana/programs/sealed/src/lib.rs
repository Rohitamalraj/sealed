//! Sealed: time-locked files on Solana.
//!
//! The program stores only hashes and commitments: the encrypted file's SHA-256, the
//! SHA-256 of each Shamir key part, holder wallets, the unlock time and an access log.
//! Policy refusals (early release, non-holder, duplicate, wrong commitment, early open)
//! do not fail the transaction: they are written to the log and reported as a status, so
//! the refusal itself becomes a permanent on-chain record.
//! It also sells Premium plans, paid in SOL.
use anchor_lang::prelude::*;
use anchor_lang::system_program;

pub mod rules;
use rules::*;

declare_id!("7FYbVgXy7t3ghPWKYTY9wFZjWtMfPuwMbAHKPtRdS3ax");

#[program]
pub mod sealed {
    use super::*;

    /// One-time setup. Only the program's upgrade authority may call it.
    pub fn initialize(ctx: Context<Initialize>, operator: Pubkey, price_per_month: u64) -> Result<()> {
        require!(price_per_month > 0, SealedError::InvalidPrice);
        let config = &mut ctx.accounts.config;
        config.owner = ctx.accounts.owner.key();
        config.operators = vec![operator];
        config.price_per_month = price_per_month;
        config.bump = ctx.bumps.config;
        Ok(())
    }

    pub fn add_operator(ctx: Context<Admin>, operator: Pubkey) -> Result<()> {
        let operators = &mut ctx.accounts.config.operators;
        if !operators.contains(&operator) {
            require!(operators.len() < MAX_OPERATORS, SealedError::TooManyOperators);
            operators.push(operator);
        }
        Ok(())
    }

    pub fn remove_operator(ctx: Context<Admin>, operator: Pubkey) -> Result<()> {
        ctx.accounts.config.operators.retain(|o| *o != operator);
        Ok(())
    }

    pub fn set_price(ctx: Context<Admin>, price_per_month: u64) -> Result<()> {
        require!(price_per_month > 0, SealedError::InvalidPrice);
        ctx.accounts.config.price_per_month = price_per_month;
        Ok(())
    }

    /// Create a seal. Only operators (the release service) may create seals. One transaction
    /// holds about ten holders, so larger groups are completed with `add_holders`.
    #[allow(clippy::too_many_arguments)]
    pub fn create_seal(
        ctx: Context<CreateSeal>,
        seal_id: String,
        file_hash: [u8; 32],
        unlock_at: i64,
        split: bool,
        threshold: u8,
        total: u8,
        holders: Vec<Pubkey>,
        commitments: Vec<[u8; 32]>,
    ) -> Result<()> {
        require!(valid_seal_id(&seal_id), SealedError::InvalidSealId);
        let now = Clock::get()?.unix_timestamp;
        require!(unlock_at > now, SealedError::UnlockNotInFuture);
        require!(valid_shape(split, threshold, total), SealedError::InvalidThreshold);
        let caller = ctx.accounts.operator.key();
        let seal = &mut ctx.accounts.seal;
        seal.seal_id = seal_id;
        seal.file_hash = file_hash;
        seal.unlock_at = unlock_at;
        seal.created_at = now;
        seal.split = split;
        seal.threshold = threshold;
        seal.total = total;
        seal.bump = ctx.bumps.seal;
        seal.append_holders(holders, commitments)?;
        seal.record(now, KIND_CREATE, 0, caller, [0; 32]);
        ctx.accounts.config.seal_count += 1;
        msg!("sealed-status:created");
        Ok(())
    }

    pub fn add_holders(ctx: Context<AddHolders>, holders: Vec<Pubkey>, commitments: Vec<[u8; 32]>) -> Result<()> {
        ctx.accounts.seal.append_holders(holders, commitments)
    }

    /// A holder releases their key part by committing to it. Refusals are logged.
    pub fn release_part(ctx: Context<Access>, part_commitment: [u8; 32]) -> Result<()> {
        let caller = ctx.accounts.caller.key();
        let now = Clock::get()?.unix_timestamp;
        let seal = &mut ctx.accounts.seal;
        let holder = seal.holders.iter().position(|h| *h == caller);
        let status = release_status(
            seal.split,
            seal.is_complete(),
            holder.map(|i| (seal.released & (1 << i) != 0, seal.commitments[i] == part_commitment)),
            now >= seal.unlock_at,
        );
        if status == Release::Released {
            if let Some(i) = holder {
                seal.released |= 1 << i;
            }
        }
        seal.record(now, KIND_RELEASE, status as u8, caller, part_commitment);
        msg!("sealed-status:{}", status.name());
        Ok(())
    }

    /// Ask to open. Single mode opens by time alone; split mode also needs K released parts.
    pub fn request_open(ctx: Context<Access>) -> Result<()> {
        let caller = ctx.accounts.caller.key();
        let now = Clock::get()?.unix_timestamp;
        let seal = &mut ctx.accounts.seal;
        let status = open_status(seal.split, seal.is_complete(), now >= seal.unlock_at, seal.released.count_ones(), seal.threshold);
        seal.record(now, KIND_OPEN, status as u8, caller, [0; 32]);
        msg!("sealed-status:{}", status.name());
        Ok(())
    }

    /// Operators record the SHA-256 of an off-chain alert record (location stays off-chain).
    pub fn record_alert(ctx: Context<RecordAlert>, alert_hash: [u8; 32], kind: u8) -> Result<()> {
        require!(kind < ALERT_KINDS, SealedError::InvalidAlertKind);
        let caller = ctx.accounts.caller.key();
        let now = Clock::get()?.unix_timestamp;
        ctx.accounts.seal.record(now, KIND_ALERT, kind, caller, alert_hash);
        msg!("sealed-status:recorded");
        Ok(())
    }

    /// Pay exactly price x months to the owner. Renewals stack on any time still left.
    /// `expected_total` protects the buyer if the price changes before the transaction lands.
    pub fn subscribe(ctx: Context<Subscribe>, months: u8, expected_total: u64) -> Result<()> {
        require!((1..=12).contains(&months), SealedError::InvalidMonths);
        let due = ctx.accounts.config.price_per_month.checked_mul(months as u64).ok_or(SealedError::InvalidPrice)?;
        require!(due == expected_total, SealedError::PriceChanged);
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                system_program::Transfer { from: ctx.accounts.subscriber.to_account_info(), to: ctx.accounts.owner.to_account_info() },
            ),
            due,
        )?;
        let now = Clock::get()?.unix_timestamp;
        let plan = &mut ctx.accounts.plan;
        plan.account = ctx.accounts.subscriber.key();
        plan.premium_until = extend(plan.premium_until, now, months);
        plan.bump = ctx.bumps.plan;
        ctx.accounts.config.subscriptions += 1;
        msg!("sealed-status:subscribed");
        Ok(())
    }
}

/// Field order is part of the client's decoder (lib/solana.js).
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub owner: Pubkey,
    #[max_len(8)]
    pub operators: Vec<Pubkey>,
    pub price_per_month: u64,
    pub seal_count: u64,
    pub subscriptions: u64,
    pub bump: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug)]
pub struct LogEntry {
    pub at: i64,
    pub kind: u8,
    pub status: u8,
    pub account: Pubkey,
    pub detail: [u8; 32],
}

/// Field order is part of the client's decoder (lib/solana.js).
#[account]
pub struct Seal {
    pub seal_id: String,
    pub file_hash: [u8; 32],
    pub unlock_at: i64,
    pub created_at: i64,
    pub split: bool,
    pub threshold: u8,
    pub total: u8,
    /// Bit i is set once holders[i] has released their part.
    pub released: u32,
    pub dropped_logs: u32,
    pub bump: u8,
    pub holders: Vec<Pubkey>,
    pub commitments: Vec<[u8; 32]>,
    pub log: Vec<LogEntry>,
}

impl Seal {
    /// Account size for `total` holders and `entries` log entries.
    pub fn space(total: usize, entries: usize) -> usize {
        8 + (4 + MAX_SEAL_ID) + 32 + 8 + 8 + 3 + 4 + 4 + 1 + (4 + 32 * total) + (4 + 32 * total) + (4 + 74 * entries)
    }
    pub fn next_space(&self) -> usize {
        Self::space(self.total as usize, (self.log.len() + 1).min(MAX_LOG))
    }
    pub fn is_complete(&self) -> bool {
        self.holders.len() == self.total as usize
    }
    fn append_holders(&mut self, holders: Vec<Pubkey>, commitments: Vec<[u8; 32]>) -> Result<()> {
        require!(holders.len() == commitments.len(), SealedError::HolderMismatch);
        require!(self.holders.len() + holders.len() <= self.total as usize, SealedError::HolderMismatch);
        for (holder, commitment) in holders.into_iter().zip(commitments) {
            require!(!self.holders.contains(&holder), SealedError::DuplicateHolder);
            self.holders.push(holder);
            self.commitments.push(commitment);
        }
        Ok(())
    }
    fn record(&mut self, at: i64, kind: u8, status: u8, account: Pubkey, detail: [u8; 32]) {
        if self.log.len() >= MAX_LOG {
            self.dropped_logs = self.dropped_logs.saturating_add(1);
        } else {
            self.log.push(LogEntry { at, kind, status, account, detail });
        }
    }
}

#[account]
#[derive(InitSpace)]
pub struct Plan {
    pub account: Pubkey,
    pub premium_until: i64,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(init, payer = owner, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ SealedError::NotOwner)]
    pub program: Program<'info, crate::program::Sealed>,
    #[account(constraint = program_data.upgrade_authority_address == Some(owner.key()) @ SealedError::NotOwner)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Admin<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = owner @ SealedError::NotOwner)]
    pub config: Account<'info, Config>,
    pub owner: Signer<'info>,
}

#[derive(Accounts)]
#[instruction(seal_id: String, file_hash: [u8; 32], unlock_at: i64, split: bool, threshold: u8, total: u8)]
pub struct CreateSeal<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump,
        constraint = config.operators.contains(&operator.key()) @ SealedError::NotOperator)]
    pub config: Account<'info, Config>,
    #[account(init, payer = operator, space = Seal::space(total.min(MAX_HOLDERS) as usize, 1),
        seeds = [b"seal", seal_id.as_bytes()], bump)]
    pub seal: Box<Account<'info, Seal>>,
    #[account(mut)]
    pub operator: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AddHolders<'info> {
    #[account(seeds = [b"config"], bump = config.bump,
        constraint = config.operators.contains(&operator.key()) @ SealedError::NotOperator)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"seal", seal.seal_id.as_bytes()], bump = seal.bump)]
    pub seal: Box<Account<'info, Seal>>,
    pub operator: Signer<'info>,
}

/// The caller pays the rent for the log entry their call adds.
#[derive(Accounts)]
pub struct Access<'info> {
    #[account(mut, seeds = [b"seal", seal.seal_id.as_bytes()], bump = seal.bump,
        realloc = seal.next_space(), realloc::payer = caller, realloc::zero = false)]
    pub seal: Box<Account<'info, Seal>>,
    #[account(mut)]
    pub caller: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RecordAlert<'info> {
    #[account(seeds = [b"config"], bump = config.bump,
        constraint = config.operators.contains(&caller.key()) @ SealedError::NotOperator)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [b"seal", seal.seal_id.as_bytes()], bump = seal.bump,
        realloc = seal.next_space(), realloc::payer = caller, realloc::zero = false)]
    pub seal: Box<Account<'info, Seal>>,
    #[account(mut)]
    pub caller: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Subscribe<'info> {
    #[account(mut, seeds = [b"config"], bump = config.bump, has_one = owner @ SealedError::NotOwner)]
    pub config: Account<'info, Config>,
    #[account(init_if_needed, payer = subscriber, space = 8 + Plan::INIT_SPACE,
        seeds = [b"plan", subscriber.key().as_ref()], bump)]
    pub plan: Account<'info, Plan>,
    #[account(mut)]
    pub subscriber: Signer<'info>,
    /// CHECK: receives the payment; `has_one` pins it to the configured owner.
    #[account(mut)]
    pub owner: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[error_code]
pub enum SealedError {
    #[msg("Only the owner may do this")]
    NotOwner,
    #[msg("Only operators may do this")]
    NotOperator,
    #[msg("Too many operators")]
    TooManyOperators,
    #[msg("Invalid seal id")]
    InvalidSealId,
    #[msg("Unlock time must be in the future")]
    UnlockNotInFuture,
    #[msg("Invalid K or N for this mode")]
    InvalidThreshold,
    #[msg("Holders and commitments do not match N")]
    HolderMismatch,
    #[msg("Holders must be unique")]
    DuplicateHolder,
    #[msg("Unknown alert kind")]
    InvalidAlertKind,
    #[msg("Months must be between 1 and 12")]
    InvalidMonths,
    #[msg("Invalid price")]
    InvalidPrice,
    #[msg("The price changed; try again")]
    PriceChanged,
}
