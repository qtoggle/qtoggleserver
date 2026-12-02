import {createRouter, createWebHistory} from 'vue-router'

import {config, uiBase} from '@/config'
import ComingSoonPage from '@/pages/ComingSoonPage.vue'
import HomePage from '@/pages/HomePage.vue'
import LoginPage from '@/pages/LoginPage.vue'
import NotFoundPage from '@/pages/NotFoundPage.vue'
import {SECTIONS} from '@/sections'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'

import {checkAccess} from './access'

export const router = createRouter({
    history: createWebHistory(uiBase),
    routes: [
        ...SECTIONS.map(section => ({
            path: section.path,
            name: section.name,
            component: section.name === 'home' ? HomePage : ComingSoonPage,
            meta: {title: section.title, minLevel: section.minLevel}
        })),
        {path: '/login', name: 'login', component: LoginPage, meta: {public: true, title: strings.login.title}},
        {path: '/:path(.*)*', name: 'not-found', component: NotFoundPage}
    ]
})

router.beforeEach(async (to) => {
    const session = useSessionStore()
    await session.whenReady

    return checkAccess(to, session.accessLevel)
})

router.afterEach((to) => {
    document.title = to.meta.title ? `${config.display_name} - ${to.meta.title}` : config.display_name
})
