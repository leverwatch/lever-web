export type Level = "danger" | "warn" | "unknown" | "fixed" | "asset";

export interface Known {
  name?: string;
  one_key?: boolean;
  signers?: string;
  wait?: string;
  /** The code hash this was confirmed on. */
  wasm?: string;
}

export interface CheckedContract {
  id: string;
  /** The contract the transaction calls directly. */
  called: boolean;
  /** A Stellar asset contract, whose code is part of the network. */
  sac?: boolean;
  code?: { hash: string; replaceVia: string[] } | null;
  verdict: { level: Level; text: string; label?: string };
  /** New code this contract has scheduled and does not run yet. */
  pending?: { code: string | null; ready_at: number } | null;
  error?: string;
}

export interface CheckResult {
  summary: string;
  contracts: CheckedContract[];
  /** Contracts beyond the first 40, which were not read. */
  more?: number;
}

export interface CheckOptions {
  /** One RPC or several, asked in order. Default: public mainnet RPCs. */
  rpcUrl?: string | string[];
  horizon?: string;
  /** What you already know about a contract, such as an entry of Lever's published data. */
  known?: (id: string) => Known | null;
}

/** Every contract a transaction can run, and who can change each one. Signs and sends nothing. */
export function checkTransaction(envelopeXdr: string, options?: CheckOptions): Promise<CheckResult>;

export interface Setting {
  read: string;
  /** What the contract answered, as ScVal XDR in base64. */
  value: string;
  shown?: string;
}

export interface Pin {
  contract: string;
  /** The hash of the code it runs now, in hex. */
  code: string;
  settings: Setting[];
}

/** The contract you call, and the others whose code can be replaced, as they are now. */
export function pinsFor(result: CheckResult, options?: { rpcUrl?: string | string[] }): Promise<{ pins: Pin[]; left: number }>;

export interface Approval {
  owner?: string;
  /** The last ledger a separately signed approval works in; null when the signer sends it. */
  until?: number | null;
  /** "At most 10 XLM can leave your account." */
  title: string;
  lines: string[];
  /** What it lets leave now. `to` is null for a burn. Amounts are in the token's smallest units. */
  moves: { token: string; to: string | null; amount: bigint }[];
  /** What it lets someone take later. */
  allowances: { token: string; spender: string; amount: bigint; until: number }[];
  /** Someone else can send it later, to a contract whose code can be replaced. */
  guard: boolean;
}

/** The most each signature lets leave its owner's account. Null when no contract is called. */
export function worstCase(result: CheckResult, options?: { rpcUrl?: string | string[] }): Promise<Approval[] | null>;

export interface NextVersion {
  /** True when you would pay and get the same, false when not, null when it could not be compared. */
  same: boolean | null;
  /** "With the new code, you would get the same." */
  title: string;
  lines: string[];
  /** The contracts whose waiting code was put in place in the simulation. */
  tried: string[];
  /** Contracts with waiting code that could not be tried, and why. */
  left: { id: string; name: string; why: string }[];
  ledger?: number;
}

/** The same call under code that is scheduled but not live. Null when nothing is waiting. */
export function nextVersion(result: CheckResult, options?: { rpcUrl?: string | string[] }): Promise<NextVersion | null>;

/** Arguments for the guard's `call`, as ScVals of the @stellar/stellar-sdk you pass in. */
export function guardArgs<ScVal>(
  sdk: unknown,
  call: { user: string; pins: Pin[]; target: string; fn: string; args: ScVal[] },
): ScVal[];

/** One contract: can its code be replaced, and who is stored under a role-like name. */
export function quickCheck(id: string, options?: { rpcUrl?: string | string[]; horizon?: string }): Promise<Record<string, unknown>>;
export function parseEnvelope(envelopeXdr: string): Record<string, unknown>;
export function summarize(contracts: CheckedContract[], total?: number): string;
