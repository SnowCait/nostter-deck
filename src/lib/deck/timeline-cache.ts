import Dexie from 'dexie';
import { sessionCacheDb } from '$lib/platform/session-cache-database';
import { storeEvents } from '$lib/nostr/event-cache';
import type * as Nostr from 'nostr-typedef';

type CachedTimelineEvent = {
	timelineEventKey: string;
	columnId: string;
	timelineKey: string;
	eventId: string;
	createdAt: number;
	sortCreatedAt: number;
};

export type TimelineCursor = {
	createdAt: number;
	eventId: string;
};

const cachedTimelineEvents = sessionCacheDb.table<CachedTimelineEvent, string>('timelineEvents');

export async function resetSessionTimelineCache() {
	await sessionCacheDb.transaction(
		'rw',
		sessionCacheDb.table('events'),
		cachedTimelineEvents,
		async () => {
			await sessionCacheDb.table('events').clear();
			await cachedTimelineEvents.clear();
		}
	);
}

export async function clearTimelineColumn(columnId: string, keepTimelineKey?: string) {
	const timelineEvents = cachedTimelineEvents.where('columnId').equals(columnId);
	if (!keepTimelineKey) {
		await timelineEvents.delete();
		return;
	}

	await timelineEvents.filter((entry) => entry.timelineKey !== keepTimelineKey).delete();
}

export async function storeTimelineEvents(
	columnId: string,
	timelineKey: string,
	events: Nostr.Event[],
	signal?: AbortSignal
) {
	if (events.length === 0) {
		return;
	}

	await sessionCacheDb.transaction(
		'rw',
		sessionCacheDb.table('events'),
		cachedTimelineEvents,
		async (transaction) => {
			if (signal?.aborted) {
				return;
			}
			await storeEvents(events);
			await cachedTimelineEvents.bulkPut(
				events.map((event) => toCachedTimelineEvent(columnId, timelineKey, event))
			);
			if (signal?.aborted) {
				transaction.abort();
			}
		}
	);
}

export async function readTimelineCache<T>(read: () => Promise<T>) {
	return sessionCacheDb.transaction(
		'r',
		sessionCacheDb.table('events'),
		cachedTimelineEvents,
		read
	);
}

export function loadTimelineEntries(
	columnId: string,
	timelineKey: string,
	limit: number,
	head?: TimelineCursor
) {
	return timelineRange(columnId, timelineKey, head).limit(limit).toArray();
}

export async function loadTimelineEntriesBefore(
	columnId: string,
	timelineKey: string,
	limit: number,
	head?: TimelineCursor
) {
	const entries = await cachedTimelineEvents
		.where('[columnId+timelineKey+sortCreatedAt+eventId]')
		.between(
			[columnId, timelineKey, Dexie.minKey, Dexie.minKey],
			head
				? [columnId, timelineKey, -head.createdAt, head.eventId]
				: [columnId, timelineKey, Dexie.maxKey, Dexie.maxKey],
			true,
			!head
		)
		.reverse()
		.limit(limit)
		.toArray();
	return entries.reverse();
}

function timelineRange(columnId: string, timelineKey: string, head?: TimelineCursor) {
	return cachedTimelineEvents
		.where('[columnId+timelineKey+sortCreatedAt+eventId]')
		.between(
			head
				? [columnId, timelineKey, -head.createdAt, head.eventId]
				: [columnId, timelineKey, Dexie.minKey, Dexie.minKey],
			[columnId, timelineKey, Dexie.maxKey, Dexie.maxKey],
			true,
			true
		);
}

function toCachedTimelineEvent(
	columnId: string,
	timelineKey: string,
	event: Nostr.Event
): CachedTimelineEvent {
	return {
		timelineEventKey: `${columnId}:${timelineKey}:${event.id}`,
		columnId,
		timelineKey,
		eventId: event.id,
		createdAt: event.created_at,
		sortCreatedAt: -event.created_at
	};
}
