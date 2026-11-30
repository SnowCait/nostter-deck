<script lang="ts">
	import { EyeOff } from '@lucide/svelte';
	import { m } from '$lib/paraglide/messages.js';
	import type { FontSizeTextClasses } from '$lib/font-size';

	type Props = {
		reason?: string;
		textClass: FontSizeTextClasses;
		testId: string;
		onReveal: () => void;
		class?: string;
	};

	const { reason, textClass, testId, onReveal, class: className = '' }: Props = $props();
</script>

<div
	data-testid={testId}
	class={[
		'flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50/70 p-2 text-slate-500 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-400',
		className
	]}
>
	<EyeOff class="size-4 shrink-0" aria-hidden="true" />
	<div class="min-w-0 flex-1">
		<p class={['font-medium', textClass.body]}>{m.sensitive_content()}</p>
		{#if reason}
			<p class={['mt-1 break-words', textClass.meta]}>
				{m.content_warning_reason({ reason })}
			</p>
		{/if}
		<button
			type="button"
			class={[
				'mt-1 rounded-sm text-sky-600 hover:underline focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:outline-none dark:text-sky-300',
				textClass.meta
			]}
			onclick={onReveal}
		>
			{m.show_sensitive_content()}
		</button>
	</div>
</div>
