#!/usr/bin/env bash
# Test and build the program (Linux or WSL). The target directory stays on the Linux filesystem for speed.
set -eo pipefail
export PATH="$HOME/.local/share/solana/install/active_release/bin:$HOME/.cargo/bin:$PATH"
cd "$(dirname "$0")"
export CARGO_TARGET_DIR="$HOME/.cache/sealed-target"
mkdir -p "$CARGO_TARGET_DIR/deploy" build
# The program keypair fixes the program id. Keep it private; it is outside the repository.
KEY="$CARGO_TARGET_DIR/deploy/sealed-keypair.json"
[ -f "$KEY" ] || solana-keygen new --no-bip39-passphrase -s -o "$KEY"
ID=$(solana address -k "$KEY")
sed -i "s/declare_id!(\"[1-9A-HJ-NP-Za-km-z]*\")/declare_id!(\"$ID\")/" programs/sealed/src/lib.rs
cargo test --release
cargo build-sbf
cp "$CARGO_TARGET_DIR/deploy/sealed.so" build/
echo "PROGRAM_ID=$ID"
ls -l build/sealed.so
