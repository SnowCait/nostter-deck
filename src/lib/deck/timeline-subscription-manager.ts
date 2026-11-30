import { emptyTimelineRuntime } from './timeline-runtime';
import type { NostrFilter } from '$lib/nostr/filters';
import type { RelaySelection } from '$lib/nostr/relays';
import type { TimelineRuntime } from './timeline-runtime';
import type { startCustomTimelineSubscription, TimelineEventPhase } from '$lib/nostr/timeline';
import type * as Nostr from 'nostr-typedef';

type TimelineSubscription = ReturnType<typeof startCustomTimelineSubscription> & {
	signature: string;
};

export type TimelineSubscriptionTarget = {
	columnId: string;
	signature: string;
	filters: NostrFilter[];
	relays: RelaySelection;
	getAdditionalReferenceTags?: (event: Nostr.Event) => string[][];
};

type TimelineSubscriptionManagerOptions = {
	startSubscription: typeof startCustomTimelineSubscription;
	observeCache: (columnId: string, timelineKey: string) => () => void;
	clearTimelineColumn: (columnId: string, keepTimelineKey?: string) => Promise<void>;
	setRuntime: (columnId: string, runtime: TimelineRuntime) => void;
	updateRuntime: (columnId: string, patch: Partial<TimelineRuntime>) => void;
	removeRuntime: (columnId: string) => void;
	onInitialPreview: (columnId: string, events: Nostr.Event[], committed?: boolean) => void;
	cancelPendingBatch: (columnId: string) => void;
	onEvent: (
		columnId: string,
		timelineKey: string,
		event: Nostr.Event,
		phase: TimelineEventPhase
	) => void;
	onReferencedEvent: (columnId: string, referenceEventId: string, event: Nostr.Event) => void;
	onReferencedEventUnavailable: (columnId: string, referenceEventId: string) => void;
};

export function createTimelineSubscriptionManager({
	startSubscription,
	observeCache,
	clearTimelineColumn,
	setRuntime,
	updateRuntime,
	removeRuntime,
	onInitialPreview,
	cancelPendingBatch,
	onEvent,
	onReferencedEvent,
	onReferencedEventUnavailable
}: TimelineSubscriptionManagerOptions) {
	const subscriptions = new Map<string, TimelineSubscription>();

	function sync(targets: TimelineSubscriptionTarget[]) {
		const activeColumnIds = new Set(targets.map((target) => target.columnId));

		for (const [columnId, subscription] of subscriptions) {
			if (activeColumnIds.has(columnId)) {
				continue;
			}

			subscription.stop();
			subscriptions.delete(columnId);
			cancelPendingBatch(columnId);
			removeRuntime(columnId);
			void clearTimelineColumn(columnId);
		}

		for (const target of targets) {
			if (subscriptions.get(target.columnId)?.signature === target.signature) {
				continue;
			}

			subscriptions.get(target.columnId)?.stop();
			cancelPendingBatch(target.columnId);
			void clearTimelineColumn(target.columnId, target.signature);
			setRuntime(target.columnId, {
				...emptyTimelineRuntime(target.signature),
				...(target.getAdditionalReferenceTags && {
					getAdditionalReferenceTags: target.getAdditionalReferenceTags
				})
			});

			const stopObservingCache = observeCache(target.columnId, target.signature);
			const subscription = startSubscription({
				...(target.getAdditionalReferenceTags && {
					getAdditionalReferenceTags: target.getAdditionalReferenceTags
				}),
				filters: target.filters,
				relays: target.relays,
				onInitialPreview: (events, committed) =>
					onInitialPreview(target.columnId, events, committed),
				onEvent: (event, { phase }) => onEvent(target.columnId, target.signature, event, phase),
				onReferencedEvent: (referenceEventId, event) =>
					onReferencedEvent(target.columnId, referenceEventId, event),
				onReferencedEventUnavailable: (referenceEventId) =>
					onReferencedEventUnavailable(target.columnId, referenceEventId),
				onLoadingChange: (isLoading) => updateRuntime(target.columnId, { isLoading }),
				onHistoryChange: (historyStatus) => updateRuntime(target.columnId, { historyStatus }),
				onError: (error) => updateRuntime(target.columnId, { error })
			});

			subscriptions.set(target.columnId, {
				signature: target.signature,
				...subscription,
				stop() {
					stopObservingCache();
					subscription.stop();
				}
			});
		}
	}

	function stop() {
		for (const subscription of subscriptions.values()) {
			subscription.stop();
		}
		subscriptions.clear();
	}

	return {
		sync,
		loadOlder(columnId: string, ...args: Parameters<TimelineSubscription['loadOlder']>) {
			subscriptions.get(columnId)?.loadOlder(...args);
		},
		stop
	};
}
