<script setup lang="ts">
import {onMounted} from 'vue'
import {useRouter} from 'vue-router'

import {strings} from '@/strings'

const router = useRouter()
const toast = useToast()

// As in the old UI: tell the user, then go home.
onMounted(() => {
    toast.add({title: strings.pageNotFound, color: 'error'})
    void router.replace({name: 'home'})
})
</script>

<template>
    <div />
</template>
