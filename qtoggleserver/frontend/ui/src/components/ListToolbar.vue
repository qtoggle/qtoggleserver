<template>
    <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div class="min-w-48 flex-1 sm:max-w-sm">
            <slot name="search" />
        </div>
        <div v-if="$slots.default" class="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2">
            <slot />
        </div>
    </div>
</template>
