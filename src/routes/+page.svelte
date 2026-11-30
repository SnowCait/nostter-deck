<script lang="ts">
	import { providePostTimestampFormatter } from '$lib/features/posts/presentation/post-timestamp-context.svelte';
	import { onDestroy, onMount, tick } from 'svelte';
	import AddColumnDialog from '$lib/components/deck/AddColumnDialog.svelte';
	import ComposePanel from '$lib/features/composer/presentation/ComposePanel.svelte';
	import DesktopUpdateDialog from '$lib/features/desktop-updates/presentation/DesktopUpdateDialog.svelte';
	import DeckWorkspace from '$lib/components/deck/DeckWorkspace.svelte';
	import KeyboardShortcutsDialog from '$lib/components/deck/KeyboardShortcutsDialog.svelte';
	import Sidebar from '$lib/components/deck/Sidebar.svelte';
	import { createColumnTitleController } from '$lib/deck/column-title-controller.svelte';
	import { createColumnDeckController } from '$lib/deck/column-deck-controller.svelte';
	import { createDeckLayoutController } from '$lib/deck/deck-layout-controller.svelte';
	import { createDisplaySettingsController } from '$lib/deck/display-settings-controller.svelte';
	import { createMutedUsersController } from '$lib/features/muted-users/application/muted-users-controller.svelte';
	import { resetSessionTimelineCache } from '$lib/deck/timeline-cache';
	import { createDetailColumnController } from '$lib/deck/detail-column-controller.svelte';
	import { createComposerController } from '$lib/features/composer/application/composer-controller.svelte';
	import { createMentionCandidateController } from '$lib/features/composer/application/mention-candidate-controller.svelte';
	import { createEmojiReactionController } from '$lib/features/emoji-reactions/application/emoji-reaction-controller.svelte';
	import { createPostActionController } from '$lib/features/posts/application/post-action-controller.svelte';
	import {
		createFollowListControllers,
		type FollowListController
	} from '$lib/features/follow-list/application/follow-list-controller.svelte';
	import { createPostShareController } from '$lib/features/posts/application/post-share-controller.svelte';
	import { createRelaySelectionController } from '$lib/deck/relay-selection-controller.svelte';
	import { createKeyboardNavigation } from '$lib/deck/keyboard-navigation';
	import { createUniqueColumnId } from '$lib/deck/column-actions';
	import { createTimelineController } from '$lib/deck/timeline-controller.svelte';
	import { textClassByFontSize } from '$lib/font-size';
	import { getProfile, getProfileDisplayName, requestProfiles } from '$lib/nostr/profiles';
	import {
		clearDefaultRelays,
		configureCachedNip65Relays,
		configureDefaultRelays,
		refreshNip65Relays
	} from '$lib/nostr/nip65';
	import { profileRelays } from '$lib/nostr/relays';
	import {
		getAccountStore,
		getNip46AuthChallengeObservedAt,
		getAuthState,
		getAuthSigner,
		connectAccountStorage,
		initializeAuth,
		loginWithNip07,
		removeAccount as removeAuthAccount,
		selectAccount
	} from '$lib/nostr/auth.svelte';
	import { m } from '$lib/paraglide/messages.js';
	import { getLocale } from '$lib/paraglide/runtime.js';
	import { readLikeReaction } from '$lib/account-settings';

	const defaultProfileRelays = [...profileRelays];
	const displaySettingsController = createDisplaySettingsController();
	const mutedUsersController = createMutedUsersController();

	let isColumnDialogOpen = $state(false);
	let isKeyboardShortcutsDialogOpen = $state(false);
	let composeTextarea = $state<HTMLTextAreaElement>();
	let isTimelineCacheReady = $state(false);

	const authState = $derived(getAuthState());
	const accountStore = $derived(getAccountStore());
	const accounts = $derived(accountStore.accounts);
	const activeAccountId = $derived(accountStore.activeAccountId);
	const isLoggedIn = $derived(authState.status === 'loggedIn');
	const accountPubkey = $derived(authState.pubkey);
	const accountProfile = $derived(accountPubkey ? getProfile(accountPubkey) : undefined);
	const accountName = $derived(
		accountPubkey ? getProfileDisplayName(accountProfile, accountPubkey) : ''
	);
	const appLocale = $derived(getLocale());
	providePostTimestampFormatter(
		() => displaySettingsController.postTimestampMode,
		() => appLocale
	);
	const textClass = $derived(textClassByFontSize[displaySettingsController.fontSize]);
	const likeReaction = $derived(readLikeReaction(accountPubkey));

	let keyboardNavigation = $state<ReturnType<typeof createKeyboardNavigation> | null>(null);

	function focusColumn(columnId: string, preferPost = false) {
		deckLayoutController.showColumn(columnId);
		void tick().then(() => keyboardNavigation?.focusColumn(columnId, preferPost));
	}

	const columnDeckController = createColumnDeckController({
		beforeActivateDeck: async () => {
			await detailController.close({ restoreFocus: false });
			composer.reset();
		},
		resetFocusMemory: () => keyboardNavigation?.resetFocusMemory(),
		resetSelectedColumn: (columnId) => deckLayoutController.resetSelectedColumn(columnId),
		focusColumn,
		onColumnDeleted: (columnId) => {
			if (detailController.detailColumn?.sourceColumnId === columnId) {
				void detailController.close({ restoreFocus: false });
			}
		}
	});

	const relaySelectionController = createRelaySelectionController({
		getAccounts: () => accounts,
		getColumnConfigs: () => columnDeckController.columns
	});
	const columnTitleController = createColumnTitleController({
		getColumns: () => columnDeckController.columns,
		getLocale: () => appLocale,
		resolveRelaySelection: relaySelectionController.resolveRelaySelection
	});
	const mentionCandidateController = createMentionCandidateController();
	const composer = createComposerController({
		getAccountPubkey: () => accountPubkey,
		getSigner: getAuthSigner,
		getIncludeClientTag: () => displaySettingsController.includeClientTag,
		focusTextarea: () => composeTextarea?.focus(),
		resolveRelaySelection: relaySelectionController.resolveRelaySelection,
		getAccountDiagnosticContext: () => {
			const activeAccount = accounts.find(({ id }) => id === activeAccountId);
			return {
				method: activeAccount?.method ?? 'nip07',
				nip46RelayUrls: activeAccount?.method === 'nip46' ? activeAccount.bunker.relays : [],
				nip46AuthChallengeObservedAt: getNip46AuthChallengeObservedAt()
			};
		}
	});
	const postActionController = createPostActionController({
		getAccountPubkey: () => accountPubkey,
		getSigner: getAuthSigner,
		getIncludeClientTag: () => displaySettingsController.includeClientTag,
		getLikeReaction: () => readLikeReaction(accountPubkey)
	});
	const followListControllers = createFollowListControllers({
		getAccountPubkey: () => accountPubkey,
		getSigner: getAuthSigner
	});
	let activeFollowListController = $state.raw<FollowListController>();
	const postShareController = createPostShareController();
	const emojiReactionController = createEmojiReactionController({
		getAccountPubkey: () => accountPubkey
	});
	const timelineController = createTimelineController({
		getColumnConfigs: () => columnDeckController.columns,
		isReady: () => isTimelineCacheReady,
		resolveRelaySelection: relaySelectionController.resolveRelaySelection
	});
	const deckLayoutController = createDeckLayoutController({
		getColumns: () => columnDeckController.columns,
		initialColumnId: columnDeckController.activeColumnId
	});
	const isDesktopSingleColumn = $derived(
		deckLayoutController.isSingleColumn && !deckLayoutController.isCompactViewport
	);

	const detailController = createDetailColumnController({
		getColumnConfigs: () => columnDeckController.columns,
		getProfile,
		isMutedUser: mutedUsersController.isMutedUser,
		requestProfiles,
		focusColumn,
		resolveRelaySelection: relaySelectionController.resolveRelaySelection
	});
	keyboardNavigation = createKeyboardNavigation({
		getColumns: () => columnDeckController.columns,
		getActiveColumnId: () => columnDeckController.activeColumnId,
		setActiveColumnId: (columnId) => (columnDeckController.activeColumnId = columnId),
		isLoggedIn: () => isLoggedIn,
		isComposeOpen: () => composer.isOpen,
		closeCompose: composer.close,
		openCompose: composer.open,
		hasDetailColumn: () => detailController.detailColumn !== null,
		closeDetail: () => detailController.close(),
		openKeyboardShortcuts: () => (isKeyboardShortcutsDialogOpen = true)
	});

	onMount(() => {
		const disconnectViewport = deckLayoutController.connectViewport();
		const disconnectColumnStorage = columnDeckController.connectStorage();
		const disconnectAccountStorage = connectAccountStorage();
		void resetSessionTimelineCache().then(() => {
			isTimelineCacheReady = true;
		});
		void initializeAuth();
		return () => {
			disconnectViewport();
			disconnectColumnStorage();
			disconnectAccountStorage();
		};
	});

	$effect(() => {
		void mentionCandidateController.setAccount(accountPubkey);
		if (!accountPubkey) {
			composer.close();
			activeFollowListController = undefined;
			clearDefaultRelays();
			return;
		}

		requestProfiles([accountPubkey], defaultProfileRelays);
		configureCachedNip65Relays(accountPubkey);
		activeFollowListController = followListControllers.getOrCreateActiveController();
		void refreshNip65Relays(accountPubkey).then((relayTags) => {
			if (relayTags && getAuthState().pubkey === accountPubkey) {
				configureDefaultRelays(relayTags);
			}
		});
	});

	onDestroy(() => {
		timelineController.stop();
		detailController.stop();
		mentionCandidateController.stop();
	});

	function openAddColumnDialog() {
		isColumnDialogOpen = true;
	}

	async function toggleComposePanel() {
		if (!isLoggedIn) {
			return;
		}

		if (composer.isOpen) {
			composer.close();
			return;
		}

		await composer.open();
	}

	async function login() {
		return loginWithNip07();
	}

	async function selectSavedAccount(accountId: string) {
		composer.close();
		return selectAccount(accountId);
	}

	async function removeSavedAccount(accountId: string) {
		composer.close();
		return removeAuthAccount(accountId);
	}
</script>

<svelte:window
	onkeydown={(event) => void keyboardNavigation?.handleKeyboardNavigation(event)}
	onfocusin={(event) => keyboardNavigation?.handleFocusIn(event)}
/>

<svelte:head>
	<title>{m.app_title()}</title>
</svelte:head>

<main
	class={[
		'app-shell flex min-h-0 overflow-hidden bg-[#eef3f7] text-slate-950 dark:bg-slate-950 dark:text-slate-50',
		isDesktopSingleColumn ? 'justify-center' : ''
	]}
>
	<Sidebar
		getColumnTitle={columnTitleController.getTitle}
		columns={columnDeckController.columns}
		decks={columnDeckController.store.decks}
		activeDeckId={columnDeckController.store.activeDeckId}
		activeColumnId={columnDeckController.activeColumnId}
		{isLoggedIn}
		{authState}
		{accountPubkey}
		{accountProfile}
		{accounts}
		{activeAccountId}
		onLogin={login}
		onSelectAccount={selectSavedAccount}
		onRemoveAccount={removeSavedAccount}
		onAddColumn={openAddColumnDialog}
		onSelectDeck={columnDeckController.selectDeck}
		onCreateDeck={columnDeckController.createDeck}
		onRenameDeck={columnDeckController.renameDeck}
		onDuplicateDeck={columnDeckController.duplicateDeck}
		onDeleteDeck={columnDeckController.deleteDeck}
		onCompose={toggleComposePanel}
		themePreference={displaySettingsController.theme}
		fontSize={displaySettingsController.fontSize}
		avatarShape={displaySettingsController.avatarShape}
		postActionVisibility={displaySettingsController.postActionVisibility}
		postTimestampMode={displaySettingsController.postTimestampMode}
		includeClientTag={displaySettingsController.includeClientTag}
		{likeReaction}
		{appLocale}
		emojiReactionCandidates={emojiReactionController.candidates}
		{textClass}
		onThemeChange={displaySettingsController.updateTheme}
		onFontSizeChange={displaySettingsController.updateFontSize}
		onAvatarShapeChange={displaySettingsController.updateAvatarShape}
		onPostTimestampModeChange={displaySettingsController.updatePostTimestampMode}
		onPostActionVisibilityChange={displaySettingsController.updatePostActionVisibility}
		onIncludeClientTagChange={displaySettingsController.updateIncludeClientTag}
		onSelectColumn={focusColumn}
		onReorderColumn={columnDeckController.reorderColumn}
		mutedPubkeys={mutedUsersController.pubkeys}
		{getProfile}
		{requestProfiles}
		profileRelays={defaultProfileRelays}
		onUnmuteUser={mutedUsersController.unmuteUser}
		isSingleColumnLayout={deckLayoutController.isSingleColumn}
		isCompactViewport={deckLayoutController.isCompactViewport}
		isCollapsed={deckLayoutController.sidebarCollapsed}
		onToggleSidebar={deckLayoutController.toggleSidebar}
		onToggleLayoutMode={deckLayoutController.toggleLayoutMode}
	/>

	{#if isLoggedIn && composer.isOpen}
		<ComposePanel
			{composer}
			{accountName}
			{accountProfile}
			avatarShape={displaySettingsController.avatarShape}
			{textClass}
			mentionCandidates={mentionCandidateController.candidates}
			{appLocale}
			emojiReactionCandidates={emojiReactionController.candidates}
			bind:textarea={composeTextarea}
		/>
	{/if}

	<DeckWorkspace
		getColumnTitle={columnTitleController.getTitle}
		{columnDeckController}
		{deckLayoutController}
		{timelineController}
		{detailController}
		{composer}
		{postActionController}
		{postShareController}
		{emojiReactionController}
		{isDesktopSingleColumn}
		{isLoggedIn}
		followListController={activeFollowListController?.pubkey === accountPubkey
			? activeFollowListController
			: undefined}
		{textClass}
		avatarShape={displaySettingsController.avatarShape}
		postActionVisibility={displaySettingsController.postActionVisibility}
		{likeReaction}
		{appLocale}
		{getProfile}
		{requestProfiles}
		profileRelays={defaultProfileRelays}
		accountRelayOptions={relaySelectionController.accountRelayOptions}
		mentionCandidates={mentionCandidateController.candidates}
		isMutedUser={mutedUsersController.isMutedUser}
		onMuteUser={mutedUsersController.muteUser}
		onAddColumn={openAddColumnDialog}
	/>
</main>

<AddColumnDialog
	bind:isOpen={isColumnDialogOpen}
	activeAccountPubkey={isLoggedIn ? accountPubkey : null}
	{textClass}
	accountRelayOptions={relaySelectionController.accountRelayOptions}
	{getProfile}
	{requestProfiles}
	profileRelays={defaultProfileRelays}
	createColumnId={() => createUniqueColumnId(columnDeckController.columns)}
	onSave={(column) => void columnDeckController.saveColumn(column)}
/>

<KeyboardShortcutsDialog bind:isOpen={isKeyboardShortcutsDialogOpen} {textClass} />

<DesktopUpdateDialog {textClass} />
