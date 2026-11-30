<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Dialog from '$lib/components/ui/dialog';
	import type { FontSizeTextClasses } from '$lib/font-size';
	import { m } from '$lib/paraglide/messages.js';
	import { checkDesktopUpdate } from '$lib/platform/desktop-updates';

	const { textClass }: { textClass: FontSizeTextClasses } = $props();
	let update = $state.raw<Awaited<ReturnType<typeof checkDesktopUpdate>>>(null);
	let status = $state<'ready' | 'installing' | 'failed'>('ready');

	onMount(() => {
		void checkDesktopUpdate().then((availableUpdate) => {
			update = availableUpdate;
		});
	});

	function postpone() {
		const pending = update;
		update = null;
		void pending?.close().catch(() => {});
	}

	async function install() {
		if (!update || status === 'installing') {
			return;
		}
		status = 'installing';
		try {
			await update.install();
		} catch {
			status = 'failed';
		}
	}
</script>

{#if update}
	<Dialog.Root open onOpenChange={(open) => !open && status !== 'installing' && postpone()}>
		<Dialog.Content
			showCloseButton={false}
			escapeKeydownBehavior={status === 'installing' ? 'ignore' : 'close'}
			interactOutsideBehavior={status === 'installing' ? 'ignore' : 'close'}
		>
			<Dialog.Title class={['font-bold', textClass.title]}>{m.desktop_update_title()}</Dialog.Title>
			<Dialog.Description class={textClass.control}>
				{m.desktop_update_description({ version: update.version })}
			</Dialog.Description>
			{#if status === 'failed'}
				<p role="alert" class={['text-rose-600 dark:text-rose-400', textClass.control]}>
					{m.desktop_update_error()}
				</p>
			{/if}
			<div class="flex flex-wrap justify-end gap-2">
				<Button
					variant="outline"
					class={textClass.control}
					disabled={status === 'installing'}
					onclick={postpone}
				>
					{m.desktop_update_later()}
				</Button>
				<Button
					class={textClass.control}
					disabled={status === 'installing'}
					aria-busy={status === 'installing'}
					onclick={install}
				>
					{status === 'installing' ? m.desktop_update_installing() : m.desktop_update_install()}
				</Button>
			</div>
		</Dialog.Content>
	</Dialog.Root>
{/if}
