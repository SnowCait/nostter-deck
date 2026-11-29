import type * as Nostr from 'nostr-typedef';
import { Contacts } from 'nostr-tools/kinds';
import { now, type EventSigner } from 'rx-nostr';
import { addFollow, removeFollow, type FollowListUpdate } from '../domain/follow-actions';
import { getLatestFollowList } from './follow-list';
import { publishFollowList } from './publish-follow-list';
import type { PublishPostResult } from '$lib/nostr/relay/publish-event';

type AccountAccess = {
	getAccountPubkey: () => string | null;
	getSigner: () => EventSigner | null;
};
type LoadStatus = 'loading' | 'ready' | 'failed';
type PublishError =
	| { type: 'publish'; result: Extract<PublishPostResult, { ok: false }> }
	| { type: 'exception'; error: unknown };

type State = {
	status: LoadStatus;
	event: Nostr.Event<typeof Contacts> | undefined;
	desired: FollowListUpdate | undefined;
	loadError: unknown;
	publishError: PublishError | null;
};

function sameList(desired: FollowListUpdate, event: FollowListUpdate) {
	return (
		desired.content === event.content && JSON.stringify(desired.tags) === JSON.stringify(event.tags)
	);
}

export function createFollowListControllers({ getAccountPubkey, getSigner }: AccountAccess) {
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- Creating a controller should not retrigger the auth effect.
	const controllers = new Map<string, ReturnType<typeof createFollowListController>>();

	return {
		getOrCreateActiveController() {
			const pubkey = getAccountPubkey();
			if (!pubkey) {
				return undefined;
			}
			let controller = controllers.get(pubkey);
			if (!controller) {
				const isActive = () => getAccountPubkey() === pubkey;
				controller = createFollowListController(pubkey, isActive, () =>
					isActive() ? getSigner() : null
				);
				controllers.set(pubkey, controller);
			}
			return controller;
		}
	};
}

function createFollowListController(
	pubkey: string,
	isActive: () => boolean,
	getSigner: AccountAccess['getSigner']
) {
	const state = $state<State>({
		status: 'loading',
		event: undefined,
		desired: undefined,
		loadError: null,
		publishError: null
	});
	let lastAttemptCreatedAt: number | undefined;
	let loading: Promise<void> | undefined;
	let isPublishing = $state(false);

	async function load() {
		try {
			const event = await getLatestFollowList(pubkey);
			state.event = event;
			state.desired = event;
			state.status = 'ready';
		} catch (error) {
			state.loadError = error;
			state.status = 'failed';
		} finally {
			loading = undefined;
		}
	}

	function reload(): Promise<void> {
		if (!isActive() || state.status === 'ready') {
			return Promise.resolve();
		}
		if (loading) {
			return loading;
		}
		state.status = 'loading';
		state.loadError = null;
		loading = load();
		return loading;
	}

	function startPublishing(): boolean {
		if (isPublishing) {
			return false;
		}
		isPublishing = true;
		state.publishError = null;

		void (async () => {
			try {
				while (state.desired) {
					const signer = getSigner();
					if (!signer) {
						throw new Error('No signer available for the follow list account');
					}
					const update = $state.snapshot(state.desired);
					let createdAt = now();
					if (state.event) {
						createdAt = Math.max(createdAt, state.event.created_at + 1);
					}
					if (lastAttemptCreatedAt !== undefined) {
						createdAt = Math.max(createdAt, lastAttemptCreatedAt + 1);
					}
					lastAttemptCreatedAt = createdAt;
					const result = await publishFollowList(update, pubkey, signer, createdAt);
					if (!result.ok) {
						state.publishError = { type: 'publish', result };
						return;
					}
					state.event = result.event as Nostr.Event<typeof Contacts>;
					if (sameList(state.desired, state.event)) {
						return;
					}
				}
			} catch (error) {
				state.publishError = { type: 'exception', error };
			} finally {
				isPublishing = false;
			}
		})();
		return true;
	}

	function changeFollow(pubkey: string, following: boolean) {
		if (!isActive() || state.status !== 'ready') {
			return false;
		}
		const update = following
			? addFollow(state.desired, pubkey)
			: removeFollow(state.desired, pubkey);
		if (!update) {
			return false;
		}
		state.desired = update;
		if (!state.publishError) {
			startPublishing();
		}
		return true;
	}

	function retry() {
		if (!isActive() || !state.publishError) {
			return false;
		}
		return startPublishing();
	}

	loading = load();

	return {
		reload,
		follow: (pubkey: string) => changeFollow(pubkey, true),
		unfollow: (pubkey: string) => changeFollow(pubkey, false),
		retry,
		isFollowing: (pubkey: string): boolean =>
			state.desired?.tags.some((tag) => tag[0] === 'p' && tag[1] === pubkey) ?? false,
		get status() {
			return state.status;
		},
		get event() {
			return $state.snapshot(state.event);
		},
		get desired() {
			return $state.snapshot(state.desired);
		},
		get isPublishing() {
			return isPublishing;
		},
		get loadError() {
			return state.loadError ?? null;
		},
		get publishError() {
			return state.publishError;
		}
	};
}
