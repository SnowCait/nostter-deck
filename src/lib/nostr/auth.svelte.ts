import {
	BunkerSigner,
	createNostrConnectURI,
	parseBunkerInput,
	type BunkerPointer
} from 'nostr-tools/nip46';
import type { WindowNostr } from 'nostr-tools/nip07';
import { SimplePool } from 'nostr-tools/pool';
import type { SubscribeManyParams } from 'nostr-tools/abstract-pool';
import type { Event, Filter } from 'nostr-tools';
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import type { Signer } from 'nostr-tools/signer';
import { bytesToHex, hexToBytes } from 'nostr-tools/utils';
import { now, type EventSigner } from 'rx-nostr';
import type * as Nostr from 'nostr-typedef';
import {
	getAccountId,
	readAccounts,
	removeAccount as removeStoredAccount,
	setActiveAccount,
	upsertAccount,
	type AccountRecord,
	type AccountStore,
	type Nip46AccountRecord
} from './accounts';
import { normalizePubkey } from './pubkeys';
import { defaultRelays } from './relays';

export type AuthStatus = 'loggedOut' | 'loggingIn' | 'loggedIn' | 'unavailable' | 'error';

export type AuthState = {
	status: AuthStatus;
	pubkey: string | null;
};

export const legacyAuthStorageKey = 'nostter:auth-account';

const nip46ClientMetadata = {
	name: 'nostter deck',
	url: 'https://deck.nostter.app/',
	image: 'https://deck.nostter.app/icon.192.png'
};

let state = $state<AuthState>({ status: 'loggedOut', pubkey: null });
let accountStore = $state<AccountStore>(readAccounts());
let activeSigner: EventSigner | null = null;
let activeBunkerSigner: BunkerSigner | null = null;
let nip46AuthChallengeObservedAt: number | null = null;
let authAttempt = 0;
let cancellableAuthAttempt: number | null = null;

class Nip46DiagnosticPool extends SimplePool {
	override subscribe(relays: string[], filter: Filter, params: SubscribeManyParams) {
		return super.subscribe(relays, filter, {
			...params,
			oninvalidevent: (event: unknown) => {
				logNip46ResponseFailure('event-validation');
				params.oninvalidevent?.(event);
			},
			onevent: (event: Event) => {
				try {
					const result = params.onevent?.(event);
					void Promise.resolve(result).catch((error: unknown) => {
						logNip46ResponseFailure(classifyNip46ResponseError(error), error);
					});
				} catch (error) {
					logNip46ResponseFailure(classifyNip46ResponseError(error), error);
				}
			}
		});
	}
}

function createNip46DiagnosticPool() {
	return new Nip46DiagnosticPool();
}

function classifyNip46ResponseError(error: unknown) {
	if (error instanceof SyntaxError) {
		return 'json-parsing';
	}
	const message = error instanceof Error ? error.message : '';
	return /decrypt|padding|MAC|payload|base64|encryption/i.test(message)
		? 'nip44-decryption'
		: 'response-processing';
}

function logNip46ResponseFailure(category: string, error?: unknown) {
	console.error('NIP-46 response processing failed', {
		category,
		errorName: error instanceof Error ? error.name : typeof error
	});
}

function toEventSigner(signer: Signer): EventSigner {
	return {
		getPublicKey: () => signer.getPublicKey(),
		signEvent: async <K extends number>(params: Nostr.EventParameters<K>) =>
			(await signer.signEvent({
				kind: params.kind,
				tags: params.tags ?? [],
				content: params.content ?? '',
				created_at: params.created_at ?? now()
			})) as unknown as Nostr.Event<K>
	};
}

function getNip07Provider(): WindowNostr | null {
	const candidate = (globalThis as typeof globalThis & { nostr?: unknown }).nostr;
	if (!candidate || typeof candidate !== 'object') {
		return null;
	}

	const provider = candidate as Partial<WindowNostr>;
	return typeof provider.getPublicKey === 'function' && typeof provider.signEvent === 'function'
		? (provider as WindowNostr)
		: null;
}

export function getAuthSigner() {
	return activeSigner;
}

export function getAuthState() {
	return state;
}

export function getAccountStore() {
	return accountStore;
}

export function getNip46AuthChallengeObservedAt() {
	return nip46AuthChallengeObservedAt;
}

function handleNip46AuthChallenge(url: string) {
	nip46AuthChallengeObservedAt = Date.now();
	let hostname: string | null = null;
	try {
		hostname = new URL(url).hostname;
	} catch {
		// Keep malformed or sensitive Auth Challenge values out of diagnostics and logs.
	}
	console.warn('NIP-46 Auth Challenge observed', { hostname });
}

export function isNip07Available() {
	return getNip07Provider() !== null;
}

function refreshAccountStore() {
	accountStore = readAccounts();
	return accountStore;
}

function writeAndSetAccountStore(store: AccountStore) {
	accountStore = store;
	return store;
}

function sameAccountStore(left: AccountStore, right: AccountStore) {
	return JSON.stringify(left) === JSON.stringify(right);
}

function cloneAccountStore(store: AccountStore): AccountStore {
	return structuredClone($state.snapshot(store));
}

function loggedOutStatus() {
	return getNip07Provider() ? 'loggedOut' : 'unavailable';
}

function disconnectActiveSigner() {
	activeSigner = null;
	void activeBunkerSigner?.close();
	activeBunkerSigner = null;
}

function setLoggedOutState(status: AuthStatus = loggedOutStatus()) {
	disconnectActiveSigner();
	state = { status, pubkey: null };
}

function replaceActiveSigner(signer: EventSigner, bunkerSigner: BunkerSigner | null = null) {
	const previousBunkerSigner = activeBunkerSigner;
	activeSigner = signer;
	activeBunkerSigner = bunkerSigner;
	if (previousBunkerSigner && previousBunkerSigner !== bunkerSigner) {
		void previousBunkerSigner.close();
	}
}

function beginAuthentication({ preserveActiveSession = false } = {}) {
	authAttempt += 1;
	cancellableAuthAttempt = preserveActiveSession ? authAttempt : null;
	if (!preserveActiveSession) {
		disconnectActiveSigner();
		state = { status: 'loggingIn', pubkey: null };
	}
	return { attempt: authAttempt, preserveActiveSession };
}

function isCurrentAttempt(attempt: number) {
	return authAttempt === attempt;
}

function isLoggedIn() {
	return state.status === 'loggedIn' && activeSigner !== null;
}

function finishAuthenticationAttempt(attempt: number) {
	if (cancellableAuthAttempt === attempt) {
		cancellableAuthAttempt = null;
	}
}

function failAuthenticationAttempt(
	attempt: number,
	preserveActiveSession: boolean,
	status: AuthStatus = 'error'
) {
	if (!isCurrentAttempt(attempt)) {
		return;
	}
	finishAuthenticationAttempt(attempt);
	if (!preserveActiveSession) {
		setLoggedOutState(status);
	}
}

async function getExtensionPubkey(
	signer: Pick<WindowNostr, 'getPublicKey'>
): Promise<string | null> {
	try {
		return normalizePubkey(await signer.getPublicKey());
	} catch {
		return null;
	}
}

function activateNip07Account(signer: WindowNostr, pubkey: string, { persistAccount = true } = {}) {
	const record: AccountRecord = {
		id: getAccountId('nip07', pubkey),
		method: 'nip07',
		pubkey,
		createdAt: Date.now()
	};
	if (persistAccount) {
		writeAndSetAccountStore(upsertAccount(record));
	}
	replaceActiveSigner(toEventSigner(signer));
	state = { status: 'loggedIn', pubkey };
	return true;
}

async function activateNip07(
	{ expectedPubkey, persistAccount = true } = {} as {
		expectedPubkey?: string;
		persistAccount?: boolean;
	}
) {
	const provider = getNip07Provider();
	if (!provider) {
		setLoggedOutState(loggedOutStatus());
		return false;
	}

	const { attempt } = beginAuthentication();
	const pubkey = await getExtensionPubkey(provider);
	if (!isCurrentAttempt(attempt)) {
		return false;
	}
	if (!pubkey || (expectedPubkey && pubkey !== expectedPubkey)) {
		setLoggedOutState('error');
		return false;
	}
	return activateNip07Account(provider, pubkey, { persistAccount });
}

function createNip46Account(
	pubkey: string,
	bunker: BunkerPointer,
	clientSecretKey: Uint8Array
): Nip46AccountRecord {
	return {
		id: getAccountId('nip46', pubkey),
		method: 'nip46',
		pubkey,
		createdAt: Date.now(),
		bunker,
		clientSecretKey: bytesToHex(clientSecretKey)
	};
}

async function activateNip46(
	bunker: BunkerPointer,
	clientSecretKey: Uint8Array,
	expectedPubkey?: string,
	{ preserveActiveSession = false, persistAccount = true } = {}
) {
	const { attempt } = beginAuthentication({ preserveActiveSession });
	let signer: BunkerSigner | null = null;
	try {
		signer = BunkerSigner.fromBunker(clientSecretKey, bunker, {
			pool: createNip46DiagnosticPool(),
			onauth: handleNip46AuthChallenge
		});
		await signer.connect(nip46ClientMetadata);
		const pubkey = normalizePubkey(await signer.getPublicKey());
		if (!pubkey || (expectedPubkey && pubkey !== expectedPubkey)) {
			throw new Error('Invalid signer');
		}
		if (!isCurrentAttempt(attempt)) {
			void signer.close();
			return false;
		}

		finishAuthenticationAttempt(attempt);
		if (persistAccount) {
			writeAndSetAccountStore(
				upsertAccount(createNip46Account(pubkey, signer.bp, clientSecretKey))
			);
		}
		replaceActiveSigner(toEventSigner(signer), signer);
		state = { status: 'loggedIn', pubkey };
		return true;
	} catch {
		if (signer) {
			void signer.close();
		}
		failAuthenticationAttempt(attempt, preserveActiveSession);
		return false;
	}
}

export async function loginWithNip07() {
	return activateNip07();
}

export async function initializeAuth() {
	if (typeof localStorage !== 'undefined') {
		localStorage.removeItem(legacyAuthStorageKey);
	}
	const store = refreshAccountStore();
	if (!store.activeAccountId) {
		setLoggedOutState();
		return false;
	}
	return selectAccount(store.activeAccountId);
}

async function applyExternalAccountStore(nextStore: AccountStore) {
	const previousActiveAccountId = accountStore.activeAccountId;
	writeAndSetAccountStore(nextStore);

	if (nextStore.activeAccountId === previousActiveAccountId) {
		if (!nextStore.activeAccountId) {
			authAttempt += 1;
			setLoggedOutState();
		}
		return;
	}

	const account = nextStore.accounts.find(({ id }) => id === nextStore.activeAccountId);
	if (!account) {
		authAttempt += 1;
		setLoggedOutState();
		return;
	}

	if (account.method === 'nip07') {
		await activateNip07({ expectedPubkey: account.pubkey, persistAccount: false });
		return;
	}
	await activateNip46(account.bunker, hexToBytes(account.clientSecretKey), account.pubkey, {
		persistAccount: false
	});
}

export function connectAccountStorage() {
	const dispose = $effect.root(() => {
		$effect(() => {
			const nextStore = readAccounts();
			if (sameAccountStore(accountStore, nextStore)) {
				return;
			}
			void applyExternalAccountStore(cloneAccountStore(nextStore));
		});
	});

	return dispose;
}

export async function selectAccount(accountId: string) {
	const account = refreshAccountStore().accounts.find(({ id }) => id === accountId);
	if (!account) {
		return false;
	}

	writeAndSetAccountStore(setActiveAccount(accountId));
	if (account.method === 'nip07') {
		return activateNip07();
	}
	return activateNip46(account.bunker, hexToBytes(account.clientSecretKey), account.pubkey);
}

export async function loginWithNip46Bunker(input: string) {
	const bunker = await parseBunkerInput(input.trim());
	return bunker
		? activateNip46(bunker, generateSecretKey(), undefined, {
				preserveActiveSession: isLoggedIn()
			})
		: false;
}

export function createNip46ConnectionUri() {
	const clientSecretKey = generateSecretKey();
	return {
		clientSecretKey,
		connectionUri: createNostrConnectURI({
			clientPubkey: getPublicKey(clientSecretKey),
			relays: [...defaultRelays],
			secret: bytesToHex(generateSecretKey()),
			...nip46ClientMetadata
		})
	};
}

export async function loginWithNip46ConnectionUri(uri: string, clientSecretKey: Uint8Array) {
	const preserveActiveSession = isLoggedIn();
	const { attempt } = beginAuthentication({ preserveActiveSession });
	let signer: BunkerSigner | null = null;
	try {
		signer = await BunkerSigner.fromURI(clientSecretKey, uri, {
			pool: createNip46DiagnosticPool(),
			onauth: handleNip46AuthChallenge
		});
		const pubkey = normalizePubkey(await signer.getPublicKey());
		if (!pubkey) {
			throw new Error('Invalid signer');
		}
		if (!isCurrentAttempt(attempt)) {
			void signer.close();
			return false;
		}

		finishAuthenticationAttempt(attempt);
		writeAndSetAccountStore(upsertAccount(createNip46Account(pubkey, signer.bp, clientSecretKey)));
		replaceActiveSigner(toEventSigner(signer), signer);
		state = { status: 'loggedIn', pubkey };
		return true;
	} catch {
		if (signer) {
			void signer.close();
		}
		failAuthenticationAttempt(attempt, preserveActiveSession);
		return false;
	}
}

export function cancelPendingAuthentication() {
	if (cancellableAuthAttempt === null || !isCurrentAttempt(cancellableAuthAttempt)) {
		return false;
	}

	cancellableAuthAttempt = null;
	authAttempt += 1;
	return true;
}

export async function removeAccount(accountId: string) {
	const wasActive = accountStore.activeAccountId === accountId;
	const nextStore = writeAndSetAccountStore(removeStoredAccount(accountId));
	if (!wasActive) {
		return true;
	}

	if (!nextStore.activeAccountId) {
		authAttempt += 1;
		setLoggedOutState();
		return true;
	}
	return selectAccount(nextStore.activeAccountId);
}

export async function logout() {
	const activeAccountId = accountStore.activeAccountId;
	if (!activeAccountId) {
		authAttempt += 1;
		setLoggedOutState();
		return true;
	}
	return removeAccount(activeAccountId);
}

export function resetAuthStateForTesting() {
	authAttempt += 1;
	cancellableAuthAttempt = null;
	disconnectActiveSigner();
	accountStore = readAccounts();
	state = { status: 'loggedOut', pubkey: null };
	nip46AuthChallengeObservedAt = null;
}
