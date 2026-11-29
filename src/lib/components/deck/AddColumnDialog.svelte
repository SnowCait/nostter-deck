<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog';
	import { createColumnConfigFromDraft, type AddColumnType } from '$lib/deck/add-column';
	import { columnSourceKeys } from '$lib/deck/data';
	import type { ColumnConfig, ColumnIconKey } from '$lib/deck/types';
	import type { RelaySelection } from '$lib/nostr/relays';
	import type { AccountRelayOption } from '$lib/deck/relay-selection-controller.svelte';
	import { normalizeWebsiteUrl } from '$lib/deck/website-url';
	import type { FontSizeTextClasses } from '$lib/font-size';
	import { parseNostrFilters } from '$lib/nostr/filters';
	import UserPostsFields from '$lib/features/user-posts/presentation/UserPostsFields.svelte';
	import {
		createUserPostsDraft,
		resolveUserPostsSettings,
		type UserPostsSettings
	} from '$lib/features/user-posts/domain/user-posts-actions';
	import { parseNotificationTarget } from '$lib/features/notifications/domain/notification-actions';
	import { decodeChannelPointer, decodeProfilePointer } from '$lib/nostr/nip19';
	import type { Profile } from '$lib/nostr/profiles';
	import { m } from '$lib/paraglide/messages.js';
	import ColumnIconGlyph from './ColumnIconGlyph.svelte';
	import InputHelpButton from './InputHelpButton.svelte';
	import RelaySelectionEditor from './RelaySelectionEditor.svelte';

	type Props = {
		isOpen: boolean;
		activeAccountPubkey: string | null;
		textClass: FontSizeTextClasses;
		createColumnId: () => string;
		accountRelayOptions: AccountRelayOption[];
		getProfile: (pubkey: string) => Profile | undefined;
		requestProfiles: (pubkeys: string[], relays: string[]) => void;
		profileRelays: string[];
		onSave: (column: ColumnConfig) => void;
	};

	let {
		isOpen = $bindable(),
		activeAccountPubkey,
		textClass,
		createColumnId,
		accountRelayOptions,
		getProfile,
		requestProfiles,
		profileRelays,
		onSave
	}: Props = $props();

	const availableColumnSourceKeys = columnSourceKeys;
	const defaultColumnType = availableColumnSourceKeys[0] ?? 'timeline_search';
	const columnTypeIconKeys = {
		timeline_following: 'users',
		timeline_search: 'search',
		timeline_channel: 'messages',
		nav_notifications: 'messages',
		timeline_user_posts: 'users',
		custom_timeline: 'radio',
		website: 'globe'
	} satisfies Record<AddColumnType, ColumnIconKey>;

	const accountShortcuts = [
		{ type: 'timeline_following', label: m.column_account_following },
		{ type: 'timeline_user_posts', label: m.column_account_posts },
		{ type: 'nav_notifications', label: m.column_account_notifications }
	] as const;
	type ColumnChoice = AddColumnType | `account:${(typeof accountShortcuts)[number]['type']}`;

	let selectedChoice = $state<ColumnChoice>(defaultColumnType);
	let websiteUrl = $state('');
	let profileTargetInput = $state('');
	let userPostsSettings = $state<UserPostsSettings | null>(null);
	let searchQuery = $state('');
	let channelTarget = $state('');
	let customTimelineFilters = $state('[{"kinds":[1],"limit":20}]');
	let presetTimelineRelayDraft = $state<RelaySelection | null>({ type: 'default' });
	let customTimelineRelayDraft = $state<RelaySelection | null>({ type: 'default' });
	let presetRelayColumnChoice = $state<ColumnChoice>(defaultColumnType);
	let previousPresetTargetPubkey = $state('');
	let wasOpen = $state(false);

	const normalizedWebsiteUrl = $derived(normalizeWebsiteUrl(websiteUrl));
	const availableColumnTypes = $derived([
		...availableColumnSourceKeys.map((value) => ({
			value,
			label: m[value](),
			iconKey: columnTypeIconKeys[value]
		})),
		{
			value: 'custom_timeline' as const,
			label: m.column_type_custom_timeline(),
			iconKey: columnTypeIconKeys.custom_timeline
		},
		{
			value: 'website' as const,
			label: m.column_type_website(),
			iconKey: columnTypeIconKeys.website
		}
	]);
	const selectedColumnType = $derived.by((): AddColumnType => {
		switch (selectedChoice) {
			case 'account:timeline_following':
				return 'timeline_following';
			case 'account:timeline_user_posts':
				return 'timeline_user_posts';
			case 'account:nav_notifications':
				return 'nav_notifications';
			default:
				return selectedChoice;
		}
	});
	const isShortcut = $derived(selectedChoice !== selectedColumnType);
	const followingTargetPubkey = $derived(decodeProfilePointer(profileTargetInput)?.pubkey ?? null);
	const notificationsTarget = $derived(parseNotificationTarget(profileTargetInput));
	const presetTargetPubkey = $derived.by(() => {
		if (isShortcut) {
			return null;
		}
		if (selectedColumnType === 'nav_notifications') {
			return notificationsTarget;
		}
		return selectedColumnType === 'timeline_following' ? followingTargetPubkey : null;
	});
	const parsedChannelTarget = $derived(decodeChannelPointer(channelTarget));
	const parsedCustomTimelineFilters = $derived(parseNostrFilters(customTimelineFilters));
	const parsedPresetTimelineRelays = $derived(resolvePresetTimelineRelays());
	const canSaveColumn = $derived(getColumnConfig('') !== null);

	$effect(() => {
		if (isOpen && !wasOpen) {
			resetDraft();
		} else if (isOpen && isShortcut && !activeAccountPubkey) {
			selectedChoice = defaultColumnType;
		}
		wasOpen = isOpen;
	});

	$effect(() => {
		if (presetRelayColumnChoice !== selectedChoice) {
			presetRelayColumnChoice = selectedChoice;
			if (isShortcut || selectedColumnType !== 'timeline_user_posts') {
				userPostsSettings = null;
			}
			presetTimelineRelayDraft = { type: 'default' };
			previousPresetTargetPubkey = '';
		}
	});

	$effect(() => {
		if (!presetTargetPubkey) {
			if (isShortcut || selectedColumnType !== 'nav_notifications') {
				previousPresetTargetPubkey = '';
			}
			return;
		}

		const nextPubkey = presetTargetPubkey;
		const shouldTrackPresetTarget =
			(selectedColumnType === 'nav_notifications'
				? !previousPresetTargetPubkey && presetTimelineRelayDraft?.type === 'default'
				: !presetTimelineRelayDraft || presetTimelineRelayDraft.type === 'default') ||
			(presetTimelineRelayDraft?.type === 'nip65' &&
				presetTimelineRelayDraft.pubkey === previousPresetTargetPubkey);
		if (
			shouldTrackPresetTarget &&
			(presetTimelineRelayDraft?.type !== 'nip65' || presetTimelineRelayDraft.pubkey !== nextPubkey)
		) {
			presetTimelineRelayDraft = { type: 'nip65', pubkey: nextPubkey };
		}
		previousPresetTargetPubkey = nextPubkey;
	});

	function getColumnConfig(id: string): ColumnConfig | null {
		const shortcutPubkey = isShortcut ? activeAccountPubkey : null;
		if (isShortcut && !shortcutPubkey) {
			return null;
		}

		const columnType = selectedColumnType;
		switch (columnType) {
			case 'timeline_following':
				return createColumnConfigFromDraft({
					id,
					columnType,
					followingTargetPubkey: shortcutPubkey ?? followingTargetPubkey,
					presetTimelineRelays: shortcutPubkey ? null : parsedPresetTimelineRelays
				});
			case 'timeline_user_posts':
				return createColumnConfigFromDraft({
					id,
					columnType,
					userPostsSettings: shortcutPubkey
						? resolveUserPostsSettings(createUserPostsDraft(shortcutPubkey))
						: userPostsSettings
				});
			case 'nav_notifications':
				return createColumnConfigFromDraft({
					id,
					columnType,
					notificationsTarget: shortcutPubkey ?? notificationsTarget,
					presetTimelineRelays: shortcutPubkey
						? { type: 'nip65', pubkey: shortcutPubkey }
						: parsedPresetTimelineRelays
				});
			case 'timeline_search':
				return createColumnConfigFromDraft({ id, columnType, searchQuery });
			case 'timeline_channel':
				return createColumnConfigFromDraft({
					id,
					columnType,
					channelTarget: parsedChannelTarget,
					presetTimelineRelays: parsedPresetTimelineRelays
				});
			case 'custom_timeline':
				return createColumnConfigFromDraft({
					id,
					columnType,
					customTimelineFilters: parsedCustomTimelineFilters,
					customTimelineRelays: customTimelineRelayDraft
				});
			case 'website':
				return createColumnConfigFromDraft({ id, columnType, websiteUrl: normalizedWebsiteUrl });
		}
	}

	function resetDraft() {
		selectedChoice = defaultColumnType;
		websiteUrl = '';
		profileTargetInput = '';
		userPostsSettings = null;
		searchQuery = '';
		channelTarget = '';
		customTimelineFilters = '[{"kinds":[1],"limit":20}]';
		presetTimelineRelayDraft = { type: 'default' };
		customTimelineRelayDraft = { type: 'default' };
		presetRelayColumnChoice = defaultColumnType;
		previousPresetTargetPubkey = '';
	}

	function resolvePresetTimelineRelays() {
		if (!presetTimelineRelayDraft || presetTimelineRelayDraft.type !== 'default') {
			return presetTimelineRelayDraft;
		}

		if (selectedColumnType === 'timeline_following' && presetTargetPubkey) {
			return { type: 'nip65' as const, pubkey: presetTargetPubkey };
		}

		if (
			selectedColumnType === 'timeline_channel' &&
			(parsedChannelTarget?.relays.length ?? 0) > 0
		) {
			return null;
		}

		return presetTimelineRelayDraft;
	}

	function save() {
		if (!canSaveColumn) {
			return;
		}

		const nextColumn = getColumnConfig(createColumnId());
		if (!nextColumn) {
			return;
		}

		onSave(nextColumn);
		isOpen = false;
	}
</script>

{#snippet columnOption(value: ColumnChoice, label: string, iconKey: ColumnIconKey)}
	<label
		class={[
			'flex min-h-16 min-w-0 cursor-pointer items-center gap-2 rounded-md border px-3 py-2 transition',
			selectedChoice === value
				? 'border-sky-500 bg-sky-50 text-sky-700 dark:border-sky-400 dark:bg-sky-950/50 dark:text-sky-300'
				: 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800',
			'[&:has(input:focus-visible)]:border-sky-500 [&:has(input:focus-visible)]:ring-2 [&:has(input:focus-visible)]:ring-sky-100 dark:[&:has(input:focus-visible)]:border-sky-400 dark:[&:has(input:focus-visible)]:ring-sky-950',
			textClass.control
		]}
	>
		<input class="sr-only" type="radio" name="column-type" {value} bind:group={selectedChoice} />
		<ColumnIconGlyph {iconKey} iconClass="size-5 shrink-0" />
		<span class="min-w-0 font-semibold wrap-break-word">{label}</span>
	</label>
{/snippet}

<Dialog.Root bind:open={isOpen}>
	<Dialog.Content
		class="max-h-[calc(100dvh-2rem)] max-w-sm gap-0 overflow-y-auto overscroll-contain rounded-md border border-slate-200 bg-white p-4 text-slate-950 shadow-xl ring-0 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-50"
		closeLabel={m.close()}
	>
		<div class="mb-4 flex items-center justify-between gap-3 pr-10">
			<Dialog.Title class={['font-bold', textClass.heading]}>
				{m.add_column()}
			</Dialog.Title>
		</div>

		<div role="radiogroup" aria-labelledby="column-type-label">
			{#if activeAccountPubkey}
				<p
					id="column-account-shortcuts-label"
					class={['mb-2 font-semibold text-slate-700 dark:text-slate-300', textClass.control]}
				>
					{m.column_account_shortcuts()}
				</p>
				<div
					class="mb-4 grid grid-cols-2 gap-2"
					role="group"
					aria-labelledby="column-account-shortcuts-label"
				>
					{#each accountShortcuts as { type, label } (type)}
						{@render columnOption(`account:${type}`, label(), columnTypeIconKeys[type])}
					{/each}
				</div>
			{/if}

			<p
				id="column-type-label"
				class={['mb-2 font-semibold text-slate-700 dark:text-slate-300', textClass.control]}
			>
				{m.column_type()}
			</p>
			<div class="grid grid-cols-2 gap-2">
				{#each availableColumnTypes as { value, label, iconKey } (value)}
					{@render columnOption(value, label, iconKey)}
				{/each}
			</div>
		</div>

		{#if !isShortcut && (selectedColumnType === 'timeline_following' || selectedColumnType === 'nav_notifications')}
			<label
				class={[
					'mt-4 mb-2 block font-semibold text-slate-700 dark:text-slate-300',
					textClass.control
				]}
				for="preset-profile-target"
			>
				{selectedColumnType === 'nav_notifications'
					? m.notifications_target()
					: m.following_target()}
			</label>
			<input
				id="preset-profile-target"
				class={[
					'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950 transition outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:focus:border-sky-400 dark:focus:ring-sky-950',
					textClass.control
				]}
				bind:value={profileTargetInput}
			/>
			<div class="mt-4">
				<RelaySelectionEditor
					id="preset-profile-relays"
					bind:value={presetTimelineRelayDraft}
					{textClass}
					{accountRelayOptions}
					{getProfile}
					{requestProfiles}
					{profileRelays}
				/>
			</div>
		{:else if !isShortcut && selectedColumnType === 'timeline_user_posts'}
			<div class="mt-4">
				<UserPostsFields
					id="add-user-posts"
					{textClass}
					onChange={(settings) => (userPostsSettings = settings)}
				/>
			</div>
		{:else if !isShortcut && selectedColumnType === 'timeline_search'}
			<label
				class={[
					'mt-4 mb-2 block font-semibold text-slate-700 dark:text-slate-300',
					textClass.control
				]}
				for="search-query"
			>
				{m.search_query()}
			</label>
			<input
				id="search-query"
				class={[
					'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950 transition outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:focus:border-sky-400 dark:focus:ring-sky-950',
					textClass.control
				]}
				bind:value={searchQuery}
			/>
		{:else if !isShortcut && selectedColumnType === 'timeline_channel'}
			<label
				class={[
					'mt-4 mb-2 block font-semibold text-slate-700 dark:text-slate-300',
					textClass.control
				]}
				for="channel-target"
			>
				{m.channel_target()}
			</label>
			<input
				id="channel-target"
				placeholder="nevent1…"
				class={[
					'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950 transition outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:focus:border-sky-400 dark:focus:ring-sky-950',
					textClass.control
				]}
				bind:value={channelTarget}
			/>
			<div class="mt-4">
				<RelaySelectionEditor
					id="preset-channel"
					bind:value={presetTimelineRelayDraft}
					{textClass}
					{accountRelayOptions}
					{getProfile}
					{requestProfiles}
					{profileRelays}
				/>
			</div>
		{:else if !isShortcut && selectedColumnType === 'custom_timeline'}
			<div class="mt-4 mb-2 flex items-center justify-between gap-2">
				<label
					class={['block font-semibold text-slate-700 dark:text-slate-300', textClass.control]}
					for="custom-timeline-filters"
				>
					{m.custom_timeline_filters()}
				</label>
				<InputHelpButton {textClass} helpText={m.custom_timeline_filters_help()} />
			</div>
			<textarea
				id="custom-timeline-filters"
				class={[
					'min-h-32 w-full resize-y rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-slate-950 transition outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:focus:border-sky-400 dark:focus:ring-sky-950',
					textClass.control
				]}
				bind:value={customTimelineFilters}></textarea>

			<div class="mt-4">
				<RelaySelectionEditor
					id="custom-timeline"
					bind:value={customTimelineRelayDraft}
					{textClass}
					{accountRelayOptions}
					{getProfile}
					{requestProfiles}
					{profileRelays}
				/>
			</div>
		{:else if !isShortcut && selectedColumnType === 'website'}
			<label
				class={[
					'mt-4 mb-2 block font-semibold text-slate-700 dark:text-slate-300',
					textClass.control
				]}
				for="website-url"
			>
				{m.website_url()}
			</label>
			<input
				id="website-url"
				class={[
					'h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950 transition outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:focus:border-sky-400 dark:focus:ring-sky-950',
					textClass.control
				]}
				type="url"
				placeholder="https://example.com"
				bind:value={websiteUrl}
			/>
		{/if}

		<div class="mt-5 flex justify-end gap-3">
			<div class="flex gap-2">
				<Dialog.Close
					class={[
						'h-9 rounded-md px-3 font-semibold text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-900',
						textClass.control
					]}
				>
					{m.cancel()}
				</Dialog.Close>
				<button
					type="button"
					class={[
						'h-9 rounded-md bg-sky-500 px-3 font-semibold text-white transition hover:bg-sky-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 dark:bg-sky-400 dark:text-slate-950 dark:hover:bg-sky-300 disabled:dark:bg-slate-800 disabled:dark:text-slate-500',
						textClass.control
					]}
					disabled={!canSaveColumn}
					onclick={save}
				>
					{m.save()}
				</button>
			</div>
		</div>
	</Dialog.Content>
</Dialog.Root>
