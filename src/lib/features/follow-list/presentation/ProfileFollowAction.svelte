<script lang="ts">
	import { Button } from '$lib/components/ui/button';
	import type { FontSizeTextClasses } from '$lib/font-size';
	import { m } from '$lib/paraglide/messages.js';
	import type { FollowListController } from '../application/follow-list-controller.svelte';

	const {
		controller,
		pubkey,
		textClass
	}: {
		controller: FollowListController;
		pubkey: string;
		textClass: FontSizeTextClasses;
	} = $props();

	const isFollowing = $derived(controller.isFollowing(pubkey));
</script>

<div class="flex min-w-0 flex-col items-start gap-2">
	{#if controller.status === 'failed'}
		<p role="alert" class={['text-rose-600 dark:text-rose-400', textClass.control]}>
			{m.profile_follow_load_error()}
		</p>
		<Button
			variant="outline"
			class={[
				'h-auto min-h-9 max-w-full py-2 text-center break-words whitespace-normal',
				textClass.control
			]}
			onclick={() => void controller.reload()}
		>
			{m.profile_follow_reload()}
		</Button>
	{:else}
		<Button
			variant={isFollowing ? 'outline' : 'default'}
			class={[
				'h-auto min-h-9 max-w-full py-2 text-center break-words whitespace-normal',
				textClass.control
			]}
			disabled={controller.status === 'loading'}
			title={isFollowing ? m.profile_unfollow() : undefined}
			onclick={() => (isFollowing ? controller.unfollow(pubkey) : controller.follow(pubkey))}
		>
			{controller.status === 'loading'
				? m.profile_follow_loading()
				: isFollowing
					? m.profile_following()
					: m.profile_follow()}
		</Button>

		{#if controller.publishError}
			<p role="alert" class={['text-rose-600 dark:text-rose-400', textClass.control]}>
				{m.profile_follow_publish_error()}
			</p>
		{/if}
	{/if}
</div>
