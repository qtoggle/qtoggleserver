import {createRouter, createWebHistory} from 'vue-router'

import {uiBase} from '@/config'
import HomePage from '@/pages/HomePage.vue'
import LoginPage from '@/pages/LoginPage.vue'
import {useSessionStore} from '@/stores/session'

import {checkAccess} from './access'

export const router = createRouter({
    history: createWebHistory(uiBase),
    routes: [
        {path: '/', name: 'home', component: HomePage},
        {path: '/login', name: 'login', component: LoginPage, meta: {public: true}}
    ]
})

router.beforeEach(async (to) => {
    const session = useSessionStore()
    await session.whenReady

    return checkAccess(to, session.accessLevel)
})
