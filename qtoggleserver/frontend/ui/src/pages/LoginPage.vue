<script setup lang="ts">
import {reactive, ref} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import {APIError} from '@/api/errors'
import {safeNextPath} from '@/router/access'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'

const session = useSessionStore()
const route = useRoute()
const router = useRouter()

const state = reactive({username: '', password: '', remember: false})
const error = ref<string | null>(null)
const busy = ref(false)

function validate(data: typeof state): {name: string, message: string}[] {
    return data.username.trim() ? [] : [{name: 'username', message: strings.login.usernameRequired}]
}

async function submit(): Promise<void> {
    busy.value = true
    error.value = null
    try {
        if (await session.login(state.username.trim(), state.password, state.remember)) {
            await router.replace(safeNextPath(route.query.next) ?? {name: 'home'})
        }
        else {
            error.value = strings.login.failed
        }
    }
    catch (e) {
        error.value = e instanceof APIError ? e.pretty : String(e)
    }
    finally {
        busy.value = false
    }
}
</script>

<template>
    <div class="flex min-h-screen items-center justify-center p-4">
        <UCard class="w-full max-w-sm">
            <template #header>
                <h1 class="flex items-center gap-2 text-lg font-semibold">
                    <UIcon name="i-lucide-key-round" />
                    {{ strings.login.title }}
                </h1>
            </template>

            <UForm
                :state="state"
                :validate="validate"
                class="space-y-4"
                @submit="submit"
            >
                <UFormField :label="strings.login.username" name="username">
                    <UInput
                        v-model="state.username"
                        autocomplete="username"
                        autofocus
                        class="w-full"
                    />
                </UFormField>
                <UFormField :label="strings.login.password" name="password">
                    <UInput
                        v-model="state.password"
                        type="password"
                        autocomplete="current-password"
                        class="w-full"
                    />
                </UFormField>
                <UCheckbox v-model="state.remember" :label="strings.login.rememberMe" />
                <UAlert
                    v-if="error"
                    color="error"
                    variant="subtle"
                    :title="error"
                    data-testid="login-error"
                />
                <UButton
                    type="submit"
                    block
                    :loading="busy"
                    :label="strings.login.submit"
                />
            </UForm>
        </UCard>
    </div>
</template>
