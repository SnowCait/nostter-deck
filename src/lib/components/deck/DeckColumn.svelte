<script lang="ts">
	import { ArrowLeft, ArrowRight, SlidersHorizontal, Trash2 } from '@lucide/svelte';
	import * as Select from '$lib/components/ui/select';
	import { m } from '$lib/paraglide/messages.js';
	import { columnIconKeys, getDefaultColumnIconKey } from '$lib/deck/column-icons';
	import { columnWidths } from '$lib/deck/column-configs';
	import type { MediaAttachmentController } from '$lib/features/composer/application/media-attachment-controller.svelte';
	import type { MentionCandidate } from '$lib/features/composer/domain/mention-actions';
	import type { AccountRelayOption } from '$lib/deck/relay-selection-controller.svelte';
	import type {
		ColumnConfig,
		ColumnIconKey,
		ColumnWidth,
		ChannelTimelineColumnConfig
	} from '$lib/deck/types';
	import type { Post } from '$lib/features/posts/types';
	import type { NostrFilter } from '$lib/nostr/filters';
	import type { RelaySelection } from '$lib/nostr/relays';
	import type { TimelineRuntime } from '$lib/deck/timeline-runtime';
	import type { SharePostResult } from '$lib/features/posts/application/post-share-controller.svelte';
	import type { FontSizeTextClasses } from '$lib/font-size';
	import type {
		CustomEmojiDefinition,
		CustomEmojiReactionCandidate,
		EmojiReaction,
		LikeReaction
	} from '$lib/nostr/emoji-reactions';
	import type { PublishPostResult } from '$lib/nostr/relay/publish-event';
	import type { ChannelPointer, ProfilePointer } from '$lib/nostr/nip19';
	import type { AvatarShape, PostActionVisibility } from '$lib/user-settings';
	import type { Profile } from '$lib/nostr/profiles';
	import type { Locale } from '$lib/paraglide/runtime.js';
	import ChannelColumnSettings from './ChannelColumnSettings.svelte';
	import ChannelComposer from '$lib/features/composer/presentation/ChannelComposer.svelte';
	import ColumnIcon from './ColumnIcon.svelte';
	import ColumnIconGlyph from './ColumnIconGlyph.svelte';
	import CustomTimelineSettings from './CustomTimelineSettings.svelte';
	import UserPostsFields from '$lib/features/user-posts/presentation/UserPostsFields.svelte';
	import type { UserPostsSettings } from '$lib/features/user-posts/domain/user-posts-actions';
	import NotificationsColumnSettings from '$lib/features/notifications/presentation/NotificationsColumnSettings.svelte';
	import FollowingColumnSettings from './FollowingColumnSettings.svelte';
	import SearchColumnSettings from './SearchColumnSettings.svelte';
	import TimelineColumnBody from './TimelineColumnBody.svelte';

	type Props = {
		column: ColumnConfig;
		title: string;
		runtime: TimelineRuntime;
		id: string;
		isSingleColumn?: boolean;
		activityRoot?: HTMLDivElement;
		isLoggedIn: boolean;
		isSettingsOpen: boolean;
		canMoveLeft: boolean;
		canMoveRight: boolean;
		textClass: FontSizeTextClasses;
		avatarShape: AvatarShape;
		postActionVisibility: PostActionVisibility;
		likeReaction: LikeReaction;
		appLocale: Locale;
		emojiReactionCandidates: CustomEmojiReactionCandidate[];
		getProfile: (pubkey: string) => Profile | undefined;
		requestProfiles: (pubkeys: string[], relays: string[]) => void;
		profileRelays: string[];
		accountRelayOptions: AccountRelayOption[];
		mentionCandidates: MentionCandidate[];
		isMutedUser: (pubkey: string) => boolean;
		onMuteUser: (pubkey: string) => void;
		canReplyPost: (post: Post) => boolean;
		onReplyPost: (post: Post) => void;
		canLikePost: (post: Post) => boolean;
		isLikePostLiked: (post: Post) => boolean;
		isLikePostPublishing: (post: Post) => boolean;
		onLikePost: (post: Post) => void;
		canRepostPost: (post: Post) => boolean;
		isRepostPostReposted: (post: Post) => boolean;
		isRepostPostPublishing: (post: Post) => boolean;
		onRepostPost: (post: Post) => void;
		canQuotePost: (post: Post) => boolean;
		onQuotePost: (post: Post) => void;
		canReactWithEmojiPost: (post: Post) => boolean;
		isEmojiReactionPostPublishing: (post: Post) => boolean;
		onReactWithEmojiPost: (post: Post, reaction: EmojiReaction) => void;
		canSharePost: (post: Post) => boolean;
		onSharePost: (post: Post) => Promise<SharePostResult> | SharePostResult;
		onToggleSettings: () => void;
		onDelete: () => void;
		onMoveLeft: () => void;
		onMoveRight: () => void;
		onTitleChange: (title: string) => void;
		onIconChange: (icon: ColumnIconKey | null) => void;
		onWidthChange: (width: ColumnWidth) => void;
		onUserPostsSave: (settings: UserPostsSettings) => void;
		onNotificationsSave: (
			pubkey: string,
			relays: RelaySelection,
			includeOwnEvents: boolean
		) => void;
		onFollowingSave: (profile: ProfilePointer, relays: RelaySelection) => void;
		onSearchSave: (query: string) => void;
		onChannelSave: (channel: ChannelPointer, relays: RelaySelection) => void;
		onPublishChannelMessage: (
			channel: ChannelTimelineColumnConfig,
			content: string,
			media?: MediaAttachmentController,
			customEmojis?: CustomEmojiDefinition[]
		) => Promise<PublishPostResult>;
		onCustomTimelineSave: (filters: NostrFilter[], relays: RelaySelection) => void;
		onLoadOlderTimeline: () => void;
		onLoadOlderTimelineFromRelays: () => void;
		onLoadNewerTimeline: () => void;
		onOpenProfile: (profile: ProfilePointer) => void;
		onOpenThread: (post: Post) => void;
		onOpenHashtag: (hashtag: string) => void;
	};

	const {
		column,
		title,
		runtime,
		id,
		isSingleColumn = false,
		activityRoot,
		isLoggedIn,
		isSettingsOpen,
		canMoveLeft,
		canMoveRight,
		textClass,
		avatarShape,
		postActionVisibility,
		likeReaction,
		appLocale,
		emojiReactionCandidates,
		getProfile,
		requestProfiles,
		profileRelays,
		accountRelayOptions,
		mentionCandidates,
		isMutedUser,
		onMuteUser,
		canReplyPost,
		onReplyPost,
		canLikePost,
		isLikePostLiked,
		isLikePostPublishing,
		onLikePost,
		canRepostPost,
		isRepostPostReposted,
		isRepostPostPublishing,
		onRepostPost,
		canQuotePost,
		onQuotePost,
		canReactWithEmojiPost,
		isEmojiReactionPostPublishing,
		onReactWithEmojiPost,
		canSharePost,
		onSharePost,
		onToggleSettings,
		onDelete,
		onMoveLeft,
		onMoveRight,
		onTitleChange,
		onIconChange,
		onWidthChange,
		onUserPostsSave,
		onNotificationsSave,
		onFollowingSave,
		onSearchSave,
		onChannelSave,
		onPublishChannelMessage,
		onCustomTimelineSave,
		onLoadOlderTimeline,
		onLoadOlderTimelineFromRelays,
		onLoadNewerTimeline,
		onOpenProfile,
		onOpenThread,
		onOpenHashtag
	}: Props = $props();

	const columnWidthClassByWidth = {
		narrow: 'w-[280px]',
		standard: 'w-[342px]',
		wide: 'w-[480px]'
	} satisfies Record<ColumnWidth, string>;

	const columnWidthLabels = {
		narrow: () => m.column_width_narrow(),
		standard: () => m.column_width_standard(),
		wide: () => m.column_width_wide()
	} satisfies Record<ColumnWidth, () => string>;
	const columnWidthOptions = $derived(
		columnWidths.map((value) => ({ value, label: columnWidthLabels[value]() }))
	);
	const selectedColumnWidthLabel = $derived(columnWidthLabels[column.width]());
	const columnIconLabels = {
		users: () => m.column_icon_users(),
		search: () => m.column_icon_search(),
		messages: () => m.column_icon_messages(),
		radio: () => m.column_icon_radio(),
		globe: () => m.column_icon_globe()
	} satisfies Record<ColumnIconKey, () => string>;
	const defaultIconKey = $derived(getDefaultColumnIconKey(column));
	const customIconKeys = $derived(
		columnIconKeys.filter((iconKey) => iconKey !== getDefaultColumnIconKey(column))
	);

	const columnIconClass = 'size-4 shrink-0 text-slate-500 dark:text-slate-400';
	const iconOptionClass =
		'flex size-10 items-center justify-center rounded-md border transition focus:ring-2 focus:ring-sky-100 focus:outline-none dark:focus:ring-sky-950';
	const columnActionClass =
		'flex size-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100';
	const settingsActionClass =
		'flex h-9 min-w-0 items-center justify-center gap-2 rounded-md border border-slate-200 px-3 text-sm font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 disabled:dark:hover:bg-transparent';
	let columnElement: HTMLElement | undefined = $state();
	let timelineScrollElement: HTMLDivElement | undefined = $state();
	let isColumnNearViewport = $state(false);
	const isColumnActive = $derived(isSingleColumn || isColumnNearViewport);

	$effect(() => {
		if (isSingleColumn) {
			isColumnNearViewport = true;
			return;
		}

		if (!columnElement || typeof IntersectionObserver === 'undefined') {
			isColumnNearViewport = true;
			return;
		}

		if (!activityRoot) {
			return;
		}

		const observer = new IntersectionObserver(
			(entries) => {
				isColumnNearViewport = entries.some((entry) => entry.isIntersecting);
			},
			{ root: activityRoot, rootMargin: '0px 700px' }
		);

		observer.observe(columnElement);
		return () => observer.disconnect();
	});

	function selectColumnWidth(value: string) {
		onWidthChange(value as ColumnWidth);
	}

	function inputColumnTitle(event: Event) {
		onTitleChange((event.currentTarget as HTMLInputElement).value);
	}

	function iconOptionButtonClass(isSelected: boolean) {
		return [
			iconOptionClass,
			isSelected
				? 'border-sky-500 bg-sky-50 text-sky-700 dark:border-sky-400 dark:bg-sky-950/50 dark:text-sky-300'
				: 'border-slate-300 bg-white text-slate-500 hover:border-slate-400 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-slate-600 dark:hover:text-slate-50'
		];
	}

	function scrollTimeline(event: Event) {
		if (column.type !== 'timeline') {
			return;
		}

		const element = event.currentTarget as HTMLDivElement;
		const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
		if (element.scrollTop <= 8 && runtime.newerPage !== undefined && !runtime.isLoadingNewer) {
			onLoadNewerTimeline();
		}
		if (distanceFromBottom <= 8 && runtime.olderPage !== undefined && !runtime.isLoadingOlder) {
			onLoadOlderTimeline();
		}
	}

	function scrollToTop() {
		timelineScrollElement?.scrollTo({ top: 0, behavior: 'smooth' });
	}
</script>

<section
	{id}
	bind:this={columnElement}
	data-deck-column
	data-column-id={column.id}
	tabindex="-1"
	class={[
		'flex h-full flex-col overflow-hidden border-r border-slate-200 bg-white transition-[width] outline-none dark:border-slate-800 dark:bg-slate-950',
		isSingleColumn ? 'w-full' : columnWidthClassByWidth[column.width]
	]}
>
	<header
		class="shrink-0 border-b border-slate-200 bg-white px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950"
	>
		<div class="flex items-center justify-between gap-3">
			<div class="flex min-w-0 items-center gap-2">
				<ColumnIcon {column} iconClass={columnIconClass} />
				{#if column.type === 'timeline'}
					<h2 class={['min-w-0 flex-1', textClass.title]} aria-label={title}>
						<button
							type="button"
							class="block w-full truncate text-left font-bold focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 dark:focus-visible:outline-sky-400"
							title={m.scroll_to_top()}
							aria-label={m.scroll_to_top()}
							onclick={scrollToTop}
						>
							{title}
						</button>
					</h2>
				{:else}
					<h2 class={['min-w-0 truncate font-bold', textClass.title]}>
						{title}
					</h2>
				{/if}
			</div>
			<div class="flex shrink-0 items-center gap-1">
				<button
					type="button"
					class={columnActionClass}
					title={m.column_options()}
					aria-label={m.column_options()}
					aria-expanded={isSettingsOpen}
					onclick={onToggleSettings}
				>
					<SlidersHorizontal class="size-4" aria-hidden="true" />
				</button>
			</div>
		</div>
	</header>

	{#if isSettingsOpen}
		<div
			class="max-h-[calc(100dvh-3.5rem)] shrink-0 overflow-y-auto overscroll-contain border-b border-slate-200 bg-slate-50 px-3 py-3 dark:border-slate-800 dark:bg-slate-900/70"
			data-testid="column-settings-scroll"
		>
			{#if column.type === 'timeline' && column.timelineKind === 'preset' && column.sourceKey === 'timeline_following'}
				<FollowingColumnSettings
					{column}
					{textClass}
					{accountRelayOptions}
					{getProfile}
					{requestProfiles}
					{profileRelays}
					onSave={onFollowingSave}
				/>
			{:else if column.type === 'timeline' && column.timelineKind === 'preset' && column.sourceKey === 'timeline_user_posts'}
				<UserPostsFields
					id={`user-posts-${column.id}`}
					settings={column}
					{textClass}
					onSave={onUserPostsSave}
				/>
			{:else if column.type === 'timeline' && column.timelineKind === 'preset' && column.sourceKey === 'nav_notifications'}
				<NotificationsColumnSettings
					{column}
					{textClass}
					{accountRelayOptions}
					{getProfile}
					{requestProfiles}
					{profileRelays}
					onSave={onNotificationsSave}
				/>
			{:else if column.type === 'timeline' && column.timelineKind === 'preset' && column.sourceKey === 'timeline_search'}
				<SearchColumnSettings {column} {textClass} onSave={onSearchSave} />
			{:else if column.type === 'timeline' && column.timelineKind === 'preset' && column.sourceKey === 'timeline_channel'}
				<ChannelColumnSettings
					{column}
					{textClass}
					{accountRelayOptions}
					{getProfile}
					{requestProfiles}
					{profileRelays}
					onSave={onChannelSave}
				/>
			{:else if column.type === 'timeline' && column.timelineKind === 'custom'}
				<CustomTimelineSettings
					{column}
					{textClass}
					{accountRelayOptions}
					{getProfile}
					{requestProfiles}
					{profileRelays}
					onSave={onCustomTimelineSave}
				/>
			{/if}

			<label
				class={['mb-2 block font-semibold text-slate-700 dark:text-slate-300', textClass.control]}
				for={`column-title-${column.id}`}
			>
				{m.column_title()}
			</label>
			<input
				id={`column-title-${column.id}`}
				class={[
					'mb-3 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-slate-950 transition outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:focus:border-sky-400 dark:focus:ring-sky-950',
					textClass.control
				]}
				value={column.title ?? ''}
				oninput={inputColumnTitle}
			/>

			<p
				id={`column-icon-${column.id}`}
				class={['mb-2 block font-semibold text-slate-700 dark:text-slate-300', textClass.control]}
			>
				{m.column_icon()}
			</p>
			<div
				class="mb-3 flex flex-wrap gap-2"
				role="group"
				aria-labelledby={`column-icon-${column.id}`}
			>
				<button
					type="button"
					class={iconOptionButtonClass(!column.icon)}
					title={m.column_icon_default()}
					aria-label={m.column_icon_default()}
					aria-pressed={!column.icon}
					onclick={() => onIconChange(null)}
				>
					<ColumnIconGlyph iconKey={defaultIconKey} iconClass="size-4 shrink-0" />
				</button>
				{#each customIconKeys as iconKey (iconKey)}
					<button
						type="button"
						class={iconOptionButtonClass(column.icon === iconKey)}
						title={columnIconLabels[iconKey]()}
						aria-label={columnIconLabels[iconKey]()}
						aria-pressed={column.icon === iconKey}
						onclick={() => onIconChange(iconKey)}
					>
						<ColumnIconGlyph {iconKey} iconClass="size-4 shrink-0" />
					</button>
				{/each}
			</div>

			<label
				id={`column-width-label-${column.id}`}
				class={['mb-2 block font-semibold text-slate-700 dark:text-slate-300', textClass.control]}
				for={`column-width-${column.id}`}
			>
				{m.column_width()}
			</label>
			<Select.Root
				type="single"
				items={columnWidthOptions}
				value={column.width}
				onValueChange={selectColumnWidth}
			>
				<Select.Trigger
					id={`column-width-${column.id}`}
					aria-labelledby={`column-width-label-${column.id}`}
					class={[
						'mb-3 h-10 w-full border-slate-300 bg-white px-3 text-slate-950 shadow-none focus-visible:border-sky-500 focus-visible:ring-2 focus-visible:ring-sky-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-50 dark:hover:bg-slate-900 dark:focus-visible:border-sky-400 dark:focus-visible:ring-sky-950',
						textClass.control
					]}
				>
					<span class="truncate">{selectedColumnWidthLabel}</span>
				</Select.Trigger>
				<Select.Content class="z-[60]">
					{#each columnWidthOptions as option (option.value)}
						<Select.Item value={option.value} label={option.label} />
					{/each}
				</Select.Content>
			</Select.Root>

			<div class="grid grid-cols-2 gap-2">
				<button
					type="button"
					class={[settingsActionClass, textClass.control]}
					title={m.move_column_left()}
					aria-label={m.move_column_left()}
					disabled={!canMoveLeft}
					onclick={onMoveLeft}
				>
					<ArrowLeft class="size-4 shrink-0" aria-hidden="true" />
					<span class="truncate">{m.move_column_left()}</span>
				</button>
				<button
					type="button"
					class={[settingsActionClass, textClass.control]}
					title={m.move_column_right()}
					aria-label={m.move_column_right()}
					disabled={!canMoveRight}
					onclick={onMoveRight}
				>
					<ArrowRight class="size-4 shrink-0" aria-hidden="true" />
					<span class="truncate">{m.move_column_right()}</span>
				</button>
			</div>
			<button
				type="button"
				class={[
					'mt-2 flex h-9 w-full items-center justify-center gap-2 rounded-md px-3 font-semibold text-rose-600 transition hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40',
					textClass.control
				]}
				onclick={onDelete}
			>
				<Trash2 class="size-4 shrink-0" aria-hidden="true" />
				<span>{m.delete_column()}</span>
			</button>
		</div>
	{/if}

	{#if isLoggedIn && column.type === 'timeline' && column.timelineKind === 'preset' && column.sourceKey === 'timeline_channel'}
		<ChannelComposer
			channel={column}
			{textClass}
			{mentionCandidates}
			{appLocale}
			{emojiReactionCandidates}
			onPublish={(content, media, customEmojis) =>
				onPublishChannelMessage(column, content, media, customEmojis)}
		/>
	{/if}

	<div
		bind:this={timelineScrollElement}
		class="min-h-0 flex-1 overflow-y-auto"
		data-testid="timeline-scroll"
		onscroll={scrollTimeline}
	>
		{#if column.type === 'website'}
			{#if isColumnActive}
				<iframe
					class="h-full w-full border-0 bg-white dark:bg-slate-950"
					src={column.url}
					{title}
					sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
				></iframe>
			{:else}
				<div class="h-full w-full bg-slate-50 dark:bg-slate-900" aria-hidden="true"></div>
			{/if}
		{:else}
			<TimelineColumnBody
				{runtime}
				{column}
				{isColumnActive}
				{isLoggedIn}
				{textClass}
				{avatarShape}
				{postActionVisibility}
				{likeReaction}
				{appLocale}
				{emojiReactionCandidates}
				scrollRoot={timelineScrollElement}
				{getProfile}
				{requestProfiles}
				{profileRelays}
				{isMutedUser}
				{onMuteUser}
				{canReplyPost}
				{onReplyPost}
				{canLikePost}
				{isLikePostLiked}
				{isLikePostPublishing}
				{onLikePost}
				{canRepostPost}
				{isRepostPostReposted}
				{isRepostPostPublishing}
				{onRepostPost}
				{canQuotePost}
				{onQuotePost}
				{canReactWithEmojiPost}
				{isEmojiReactionPostPublishing}
				{onReactWithEmojiPost}
				{canSharePost}
				{onSharePost}
				onLoadOlder={onLoadOlderTimeline}
				onLoadOlderFromRelays={onLoadOlderTimelineFromRelays}
				onLoadNewer={onLoadNewerTimeline}
				{onOpenProfile}
				{onOpenThread}
				{onOpenHashtag}
			/>
		{/if}
	</div>
</section>
