import { ShortTextNote } from 'nostr-tools/kinds';
import { getQuoteTags } from '$lib/nostr/posts';
import { loadEventsByIds, storeEvent } from '$lib/nostr/event-cache';
import {
	clearTimelineColumn,
	hasNewerTimelineEvents,
	hasOlderTimelineEvents,
	loadNewerTimelineEvents,
	loadOlderTimelineEvents,
	storeTimelineEvents
} from './timeline-cache';
import {
	emptyTimelineRuntime,
	getTimelineRequest,
	getTimelineSignature,
	isFetchableTimelineColumn,
	timelinePageSize,
	type TimelineRuntime
} from './timeline-runtime';
import { createTimelineEventBatcher } from './timeline-event-batcher';
import { createTimelinePagination } from './timeline-pagination';
import {
	createTimelineSubscriptionManager,
	type TimelineSubscriptionTarget
} from './timeline-subscription-manager';
import type { ColumnConfig } from './types';
import { startCustomTimelineSubscription } from '$lib/nostr/timeline';
import { resolveRelaySelection as resolveSelectionRelays } from '$lib/nostr/relays';
import type { RelaySelection } from '$lib/nostr/relays';

type TimelineControllerOptions = {
	getColumnConfigs: () => ColumnConfig[];
	isReady: () => boolean;
	resolveRelaySelection?: (selection: RelaySelection, direction?: 'write') => string[];
};

export function createTimelineController({
	getColumnConfigs,
	isReady,
	resolveRelaySelection = (selection) => resolveSelectionRelays(selection)
}: TimelineControllerOptions) {
	let runtimes = $state<Record<string, TimelineRuntime>>({});

	const pagination = createTimelinePagination({
		getRuntime,
		setRuntime,
		updateRuntime,
		loadEventsByIds,
		loadOlderTimelineEvents,
		loadNewerTimelineEvents,
		hasOlderTimelineEvents,
		hasNewerTimelineEvents
	});
	const eventBatcher = createTimelineEventBatcher({
		getRuntime,
		setRuntime,
		updateRuntime,
		storeEvent,
		storeTimelineEvents,
		hydrateReferencedEvents: pagination.hydrateReferencedEvents
	});
	const subscriptionManager = createTimelineSubscriptionManager({
		startSubscription: startCustomTimelineSubscription,
		clearTimelineColumn,
		setRuntime,
		updateRuntime,
		removeRuntime,
		cancelPendingBatch: eventBatcher.cancelPendingBatch,
		onEvent: eventBatcher.addEvent,
		onReferencedEvent: eventBatcher.addReferencedEvent,
		onReferencedEventUnavailable: eventBatcher.markReferencedEventUnavailable
	});

	$effect(() => {
		if (!isReady()) {
			return;
		}

		subscriptionManager.sync(getTimelineSubscriptionTargets(getColumnConfigs()));
	});

	function getRuntime(columnId: string) {
		return runtimes[columnId];
	}

	function setRuntime(columnId: string, runtime: TimelineRuntime) {
		runtimes = {
			...runtimes,
			[columnId]: runtime
		};
	}

	function updateRuntime(columnId: string, patch: Partial<TimelineRuntime>) {
		runtimes = {
			...runtimes,
			[columnId]: {
				...(runtimes[columnId] ?? emptyTimelineRuntime()),
				...patch
			}
		};
	}

	function removeRuntime(columnId: string) {
		const nextRuntimes = { ...runtimes };
		delete nextRuntimes[columnId];
		runtimes = nextRuntimes;
	}

	function getTimelineSubscriptionTargets(columns: ColumnConfig[]): TimelineSubscriptionTarget[] {
		return columns.filter(isFetchableTimelineColumn).flatMap((column) => {
			const request = getTimelineRequest(column);
			if (!request) {
				return [];
			}

			const filters = $state.snapshot(request.filters);
			const relays = {
				type: 'custom' as const,
				urls: resolveRelaySelection(request.relays, request.relayDirection)
			};
			const signature = getTimelineSignature({ filters, relays });

			return [
				{
					columnId: column.id,
					signature,
					filters,
					relays,
					...(column.timelineKind === 'preset' && column.sourceKey === 'nav_notifications'
						? {
								getAdditionalReferenceTags: (event) =>
									event.kind === ShortTextNote ? getQuoteTags(event) : []
							}
						: {})
				}
			];
		});
	}

	function stop() {
		subscriptionManager.stop();
		eventBatcher.stop();
	}

	function loadOlderFromRelays(columnId: string) {
		eventBatcher.flushPendingBatch(columnId);
		const runtime = getRuntime(columnId);
		if (
			!runtime ||
			runtime.hasOlderStored ||
			runtime.isLoadingOlder ||
			(runtime.historyStatus !== 'ready' && runtime.historyStatus !== 'failed')
		) {
			return;
		}

		const { timelineKey } = runtime;
		subscriptionManager.loadOlder(columnId, timelinePageSize, async (events, signal) => {
			await storeTimelineEvents(columnId, timelineKey, events, signal);
			await pagination.showOlderRelayPage(columnId, runtime, events, signal);
		});
	}

	return {
		get runtimes() {
			return runtimes;
		},
		loadOlder(columnId: string) {
			if (getRuntime(columnId)?.historyStatus !== 'loading') {
				return pagination.loadOlder(columnId);
			}
		},
		loadOlderFromRelays,
		loadNewer: pagination.loadNewer,
		stop
	};
}
